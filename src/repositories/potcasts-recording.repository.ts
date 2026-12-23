import { randomUUID } from 'node:crypto';
import {
  PotcastsRecordingProcessingStatus,
  PotcastsReplayPublication,
} from '@prisma/client';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { potCol, potId } from './potcasts-mongo.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RecordingRow = any;

async function hydrate(filter: Record<string, unknown>): Promise<RecordingRow | null> {
  const row = await (await potCol('potcasts_recordings')).findOne(filter);
  if (!row) return null;
  const [session, episode] = await Promise.all([
    (await potCol('potcasts_live_sessions')).findOne({ _id: row.sessionId }),
    (await potCol('potcasts_episodes')).findOne({ _id: row.episodeId }),
  ]);
  return {
    ...potId(row),
    session: session
      ? { status: session.status, livekitRoomName: session.livekitRoomName ?? null }
      : null,
    episode: episode ? { title: episode.title } : null,
  };
}

export class PotcastsRecordingRepository {
  static findBySession(sessionId: string) {
    return hydrate({ sessionId });
  }
  static findByEpisode(episodeId: string) {
    return hydrate({ episodeId });
  }
  static findByEgressId(egressId: string) {
    return hydrate({ egressId });
  }

  static async createPending(input: { sessionId: string; episodeId: string }) {
    const existing = await hydrate({ sessionId: input.sessionId });
    if (existing) return existing;
    await (
      await potCol('potcasts_recordings')
    ).insertOne({
      _id: randomUUID(),
      sessionId: input.sessionId,
      episodeId: input.episodeId,
      processingStatus: PotcastsRecordingProcessingStatus.PENDING,
      publication: PotcastsReplayPublication.UNPUBLISHED,
      attemptCount: 0,
      interrupted: false,
      egressId: null,
      createdAt: new Date(),
    });
    return hydrate({ sessionId: input.sessionId });
  }

  static async claimFirstAttempt(id: string, objectKey: string) {
    const result = await (
      await potCol('potcasts_recordings')
    ).updateMany(
      {
        _id: id,
        egressId: null,
        attemptCount: 0,
        interrupted: false,
        processingStatus: PotcastsRecordingProcessingStatus.PENDING,
      },
      {
        $set: {
          attemptCount: 1,
          objectKey,
          processingStatus: PotcastsRecordingProcessingStatus.STARTING,
          failureReason: null,
        },
      },
    );
    return { count: result.modifiedCount };
  }

  static async claimRetry(id: string) {
    const result = await (
      await potCol('potcasts_recordings')
    ).updateMany(
      {
        _id: id,
        interrupted: false,
        processingStatus: PotcastsRecordingProcessingStatus.FAILED,
      },
      {
        $inc: { attemptCount: 1 },
        $set: {
          processingStatus: PotcastsRecordingProcessingStatus.STARTING,
          failureReason: null,
          egressId: null,
          completedAt: null,
        },
      },
    );
    return { count: result.modifiedCount };
  }

  static async setObjectKey(id: string, objectKey: string) {
    await (
      await potCol('potcasts_recordings')
    ).updateOne({ _id: id }, { $set: { objectKey } });
    return hydrate({ _id: id });
  }

  static async saveEgress(
    id: string,
    egressId: string,
    processingStatus: PotcastsRecordingProcessingStatus,
  ) {
    await (
      await potCol('potcasts_recordings')
    ).updateOne(
      { _id: id },
      {
        $set: {
          egressId,
          processingStatus,
          startedAt: new Date(),
          failureReason: null,
        },
      },
    );
    return hydrate({ _id: id });
  }

  static async markFailed(id: string, failureReason: string) {
    const result = await (
      await potCol('potcasts_recordings')
    ).updateMany(
      { _id: id, processingStatus: { $ne: PotcastsRecordingProcessingStatus.COMPLETE } },
      {
        $set: {
          processingStatus: PotcastsRecordingProcessingStatus.FAILED,
          failureReason,
        },
      },
    );
    return { count: result.modifiedCount };
  }

  static async markStopping(id: string) {
    const result = await (
      await potCol('potcasts_recordings')
    ).updateMany(
      {
        _id: id,
        processingStatus: {
          $in: [
            PotcastsRecordingProcessingStatus.PENDING,
            PotcastsRecordingProcessingStatus.STARTING,
            PotcastsRecordingProcessingStatus.RECORDING,
          ],
        },
      },
      { $set: { processingStatus: PotcastsRecordingProcessingStatus.STOPPING } },
    );
    return { count: result.modifiedCount };
  }

  static async markInterrupted(id: string) {
    await (
      await potCol('potcasts_recordings')
    ).updateOne(
      { _id: id },
      {
        $set: {
          interrupted: true,
          publication: PotcastsReplayPublication.UNPUBLISHED,
          publishedAt: null,
        },
      },
    );
    return hydrate({ _id: id });
  }

  static async setPublication(input: {
    id: string;
    publication: PotcastsReplayPublication;
    publishedById: string | null;
    publishedAt: Date | null;
  }) {
    await (
      await potCol('potcasts_recordings')
    ).updateOne(
      { _id: input.id },
      {
        $set: {
          publication: input.publication,
          publishedById: input.publishedById,
          publishedAt: input.publishedAt,
        },
      },
    );
    return hydrate({ _id: input.id });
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
      return await withMongoTransaction(async (session) => {
        await (
          await potCol('potcasts_recording_events')
        ).insertOne(
          {
            _id: randomUUID(),
            recordingId: input.recordingId,
            eventId: input.eventId,
            kind: input.kind,
            createdAt: new Date(),
          },
          { session },
        );
        if (!input.next) return 'applied';
        await (
          await potCol('potcasts_recordings')
        ).updateMany(
          {
            _id: input.recordingId,
            processingStatus: { $ne: PotcastsRecordingProcessingStatus.COMPLETE },
          },
          {
            $set: {
              processingStatus: input.next.processingStatus,
              failureReason: input.next.failureReason,
              completedAt: input.next.completedAt,
            },
          },
          { session },
        );
        return 'applied' as const;
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) return 'duplicate';
      throw error;
    }
  }
}
