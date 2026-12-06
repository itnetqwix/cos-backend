import {
  PotcastsRecordingProcessingStatus,
  PotcastsReplayPublication,
  Prisma,
} from '@prisma/client';
import { prisma } from '../config/database.js';

const recordingInclude = {
  session: { select: { status: true, livekitRoomName: true } },
  episode: { select: { title: true } },
} satisfies Prisma.PotcastsRecordingInclude;

export type RecordingRow = Prisma.PotcastsRecordingGetPayload<{
  include: typeof recordingInclude;
}>;

function isUnique(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: string }).code === 'P2002'
  );
}

export class PotcastsRecordingRepository {
  static findBySession(sessionId: string) {
    return prisma.potcastsRecording.findUnique({
      where: { sessionId },
      include: recordingInclude,
    });
  }

  static findByEpisode(episodeId: string) {
    return prisma.potcastsRecording.findUnique({
      where: { episodeId },
      include: recordingInclude,
    });
  }

  static findByEgressId(egressId: string) {
    return prisma.potcastsRecording.findUnique({
      where: { egressId },
      include: recordingInclude,
    });
  }

  static createPending(input: { sessionId: string; episodeId: string }) {
    return prisma.potcastsRecording.upsert({
      where: { sessionId: input.sessionId },
      create: {
        sessionId: input.sessionId,
        episodeId: input.episodeId,
        processingStatus: PotcastsRecordingProcessingStatus.PENDING,
        publication: PotcastsReplayPublication.UNPUBLISHED,
      },
      update: {},
      include: recordingInclude,
    });
  }

  static claimFirstAttempt(id: string, objectKey: string) {
    return prisma.potcastsRecording.updateMany({
      where: {
        id,
        egressId: null,
        attemptCount: 0,
        interrupted: false,
        processingStatus: PotcastsRecordingProcessingStatus.PENDING,
      },
      data: {
        attemptCount: 1,
        objectKey,
        processingStatus: PotcastsRecordingProcessingStatus.STARTING,
        failureReason: null,
      },
    });
  }

  static claimRetry(id: string) {
    return prisma.potcastsRecording.updateMany({
      where: {
        id,
        interrupted: false,
        processingStatus: PotcastsRecordingProcessingStatus.FAILED,
      },
      data: {
        attemptCount: { increment: 1 },
        processingStatus: PotcastsRecordingProcessingStatus.STARTING,
        failureReason: null,
        egressId: null,
        completedAt: null,
      },
    });
  }

  static setObjectKey(id: string, objectKey: string) {
    return prisma.potcastsRecording.update({
      where: { id },
      data: { objectKey },
      include: recordingInclude,
    });
  }

  static saveEgress(
    id: string,
    egressId: string,
    processingStatus: PotcastsRecordingProcessingStatus,
  ) {
    return prisma.potcastsRecording.update({
      where: { id },
      data: {
        egressId,
        processingStatus,
        startedAt: new Date(),
        failureReason: null,
      },
      include: recordingInclude,
    });
  }

  static markFailed(id: string, failureReason: string) {
    return prisma.potcastsRecording.updateMany({
      where: {
        id,
        processingStatus: { not: PotcastsRecordingProcessingStatus.COMPLETE },
      },
      data: {
        processingStatus: PotcastsRecordingProcessingStatus.FAILED,
        failureReason,
      },
    });
  }

  static markStopping(id: string) {
    return prisma.potcastsRecording.updateMany({
      where: {
        id,
        processingStatus: {
          in: [
            PotcastsRecordingProcessingStatus.PENDING,
            PotcastsRecordingProcessingStatus.STARTING,
            PotcastsRecordingProcessingStatus.RECORDING,
          ],
        },
      },
      data: { processingStatus: PotcastsRecordingProcessingStatus.STOPPING },
    });
  }

  static markInterrupted(id: string) {
    return prisma.potcastsRecording.update({
      where: { id },
      data: {
        interrupted: true,
        publication: PotcastsReplayPublication.UNPUBLISHED,
        publishedAt: null,
      },
      include: recordingInclude,
    });
  }

  static setPublication(input: {
    id: string;
    publication: PotcastsReplayPublication;
    publishedById: string | null;
    publishedAt: Date | null;
  }) {
    return prisma.potcastsRecording.update({
      where: { id: input.id },
      data: {
        publication: input.publication,
        publishedById: input.publishedById,
        publishedAt: input.publishedAt,
      },
      include: recordingInclude,
    });
  }

  static async commitEvent(input: {
    recordingId: string;
    eventId: string;
    kind: string;
    next: {
      processingStatus: PotcastsRecordingProcessingStatus;
      failureReason: string | null;
      completedAt: Date | null;
    } | null;
  }): Promise<'duplicate' | 'applied'> {
    try {
      return await prisma.$transaction(async (tx): Promise<'duplicate' | 'applied'> => {
        await tx.potcastsRecordingEvent.create({
          data: {
            recordingId: input.recordingId,
            eventId: input.eventId,
            kind: input.kind,
          },
        });
        if (!input.next) return 'applied';
        await tx.potcastsRecording.updateMany({
          where: {
            id: input.recordingId,
            processingStatus: { not: PotcastsRecordingProcessingStatus.COMPLETE },
          },
          data: {
            processingStatus: input.next.processingStatus,
            failureReason: input.next.failureReason,
            completedAt: input.next.completedAt,
          },
        });
        return 'applied';
      });
    } catch (error) {
      if (isUnique(error)) return 'duplicate';
      throw error;
    }
  }
}
