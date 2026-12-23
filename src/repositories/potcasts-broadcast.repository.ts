import { randomUUID } from 'node:crypto';
import { PotcastsBroadcastStatus } from '@prisma/client';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { potCol, potId } from './potcasts-mongo.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BroadcastRow = any;

async function hydrate(filter: Record<string, unknown>): Promise<BroadcastRow | null> {
  const row = await (await potCol('potcasts_broadcasts')).findOne(filter);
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
    episode: episode ? { status: episode.status } : null,
  };
}

export class PotcastsBroadcastRepository {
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
      await potCol('potcasts_broadcasts')
    ).insertOne({
      _id: randomUUID(),
      sessionId: input.sessionId,
      episodeId: input.episodeId,
      status: PotcastsBroadcastStatus.PENDING,
      attemptCount: 0,
      egressId: null,
      createdAt: new Date(),
    });
    return hydrate({ sessionId: input.sessionId });
  }

  static async claimFirstAttempt(id: string, playlistKey: string) {
    const result = await (
      await potCol('potcasts_broadcasts')
    ).updateMany(
      {
        _id: id,
        egressId: null,
        attemptCount: 0,
        status: PotcastsBroadcastStatus.PENDING,
      },
      {
        $set: {
          attemptCount: 1,
          playlistKey,
          status: PotcastsBroadcastStatus.STARTING,
          failureReason: null,
        },
      },
    );
    return { count: result.modifiedCount };
  }

  static async claimFrom(
    id: string,
    from: PotcastsBroadcastStatus,
    playlistKey: string,
    attempt: number,
  ) {
    const result = await (
      await potCol('potcasts_broadcasts')
    ).updateMany(
      { _id: id, status: from },
      {
        $set: {
          attemptCount: attempt,
          playlistKey,
          egressId: null,
          status: PotcastsBroadcastStatus.STARTING,
          failureReason: null,
          endedAt: null,
        },
      },
    );
    return { count: result.modifiedCount };
  }

  static async saveEgress(id: string, egressId: string, status: PotcastsBroadcastStatus) {
    await (
      await potCol('potcasts_broadcasts')
    ).updateOne(
      { _id: id },
      { $set: { egressId, status, startedAt: new Date(), failureReason: null } },
    );
    return hydrate({ _id: id });
  }

  static async markFailed(id: string, failureReason: string) {
    const result = await (
      await potCol('potcasts_broadcasts')
    ).updateMany(
      {
        _id: id,
        status: {
          $nin: [PotcastsBroadcastStatus.ENDED, PotcastsBroadcastStatus.INTERRUPTED],
        },
      },
      { $set: { status: PotcastsBroadcastStatus.FAILED, failureReason } },
    );
    return { count: result.modifiedCount };
  }

  static async markStopping(id: string) {
    const result = await (
      await potCol('potcasts_broadcasts')
    ).updateMany(
      {
        _id: id,
        status: {
          $in: [
            PotcastsBroadcastStatus.PENDING,
            PotcastsBroadcastStatus.STARTING,
            PotcastsBroadcastStatus.LIVE,
          ],
        },
      },
      { $set: { status: PotcastsBroadcastStatus.STOPPING } },
    );
    return { count: result.modifiedCount };
  }

  static async markInterrupted(id: string) {
    await (
      await potCol('potcasts_broadcasts')
    ).updateOne(
      { _id: id },
      { $set: { status: PotcastsBroadcastStatus.INTERRUPTED, endedAt: new Date() } },
    );
    return hydrate({ _id: id });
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
      return await withMongoTransaction(async (session) => {
        await (
          await potCol('potcasts_broadcast_events')
        ).insertOne(
          {
            _id: randomUUID(),
            broadcastId: input.broadcastId,
            eventId: input.eventId,
            kind: input.kind,
            createdAt: new Date(),
          },
          { session },
        );
        if (!input.next) return 'applied';
        await (
          await potCol('potcasts_broadcasts')
        ).updateMany(
          {
            _id: input.broadcastId,
            status: {
              $nin: [PotcastsBroadcastStatus.ENDED, PotcastsBroadcastStatus.INTERRUPTED],
            },
          },
          {
            $set: {
              status: input.next.status,
              failureReason: input.next.failureReason,
              ...(input.next.endedAt ? { endedAt: input.next.endedAt } : {}),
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
