import { PotcastsBroadcastStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';

const broadcastInclude = {
  session: { select: { status: true, livekitRoomName: true } },
  episode: { select: { status: true } },
} satisfies Prisma.PotcastsBroadcastInclude;

export type BroadcastRow = Prisma.PotcastsBroadcastGetPayload<{
  include: typeof broadcastInclude;
}>;

function isUnique(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: string }).code === 'P2002'
  );
}

export class PotcastsBroadcastRepository {
  static findBySession(sessionId: string) {
    return prisma.potcastsBroadcast.findUnique({
      where: { sessionId },
      include: broadcastInclude,
    });
  }

  static findByEpisode(episodeId: string) {
    return prisma.potcastsBroadcast.findUnique({
      where: { episodeId },
      include: broadcastInclude,
    });
  }

  static findByEgressId(egressId: string) {
    return prisma.potcastsBroadcast.findUnique({
      where: { egressId },
      include: broadcastInclude,
    });
  }

  static createPending(input: { sessionId: string; episodeId: string }) {
    return prisma.potcastsBroadcast.upsert({
      where: { sessionId: input.sessionId },
      create: {
        sessionId: input.sessionId,
        episodeId: input.episodeId,
        status: PotcastsBroadcastStatus.PENDING,
      },
      update: {},
      include: broadcastInclude,
    });
  }

  static claimFirstAttempt(id: string, playlistKey: string) {
    return prisma.potcastsBroadcast.updateMany({
      where: {
        id,
        egressId: null,
        attemptCount: 0,
        status: PotcastsBroadcastStatus.PENDING,
      },
      data: {
        attemptCount: 1,
        playlistKey,
        status: PotcastsBroadcastStatus.STARTING,
        failureReason: null,
      },
    });
  }

  static claimFrom(
    id: string,
    from: PotcastsBroadcastStatus,
    playlistKey: string,
    attempt: number,
  ) {
    return prisma.potcastsBroadcast.updateMany({
      where: { id, status: from },
      data: {
        attemptCount: attempt,
        playlistKey,
        egressId: null,
        status: PotcastsBroadcastStatus.STARTING,
        failureReason: null,
        endedAt: null,
      },
    });
  }

  static saveEgress(id: string, egressId: string, status: PotcastsBroadcastStatus) {
    return prisma.potcastsBroadcast.update({
      where: { id },
      data: {
        egressId,
        status,
        startedAt: new Date(),
        failureReason: null,
      },
      include: broadcastInclude,
    });
  }

  static markFailed(id: string, failureReason: string) {
    return prisma.potcastsBroadcast.updateMany({
      where: {
        id,
        status: {
          notIn: [PotcastsBroadcastStatus.ENDED, PotcastsBroadcastStatus.INTERRUPTED],
        },
      },
      data: { status: PotcastsBroadcastStatus.FAILED, failureReason },
    });
  }

  static markStopping(id: string) {
    return prisma.potcastsBroadcast.updateMany({
      where: {
        id,
        status: {
          in: [
            PotcastsBroadcastStatus.PENDING,
            PotcastsBroadcastStatus.STARTING,
            PotcastsBroadcastStatus.LIVE,
          ],
        },
      },
      data: { status: PotcastsBroadcastStatus.STOPPING },
    });
  }

  static markInterrupted(id: string) {
    return prisma.potcastsBroadcast.update({
      where: { id },
      data: {
        status: PotcastsBroadcastStatus.INTERRUPTED,
        endedAt: new Date(),
      },
      include: broadcastInclude,
    });
  }

  static async commitEvent(input: {
    broadcastId: string;
    eventId: string;
    kind: string;
    next: {
      status: PotcastsBroadcastStatus;
      failureReason: string | null;
      endedAt: Date | null;
    } | null;
  }): Promise<'duplicate' | 'applied'> {
    try {
      return await prisma.$transaction(async (tx): Promise<'duplicate' | 'applied'> => {
        await tx.potcastsBroadcastEvent.create({
          data: {
            broadcastId: input.broadcastId,
            eventId: input.eventId,
            kind: input.kind,
          },
        });
        if (!input.next) return 'applied';
        await tx.potcastsBroadcast.updateMany({
          where: {
            id: input.broadcastId,
            status: {
              notIn: [PotcastsBroadcastStatus.ENDED, PotcastsBroadcastStatus.INTERRUPTED],
            },
          },
          data: {
            status: input.next.status,
            failureReason: input.next.failureReason,
            ...(input.next.endedAt ? { endedAt: input.next.endedAt } : {}),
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
