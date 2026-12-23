import { randomUUID } from 'node:crypto';
import { PotcastsEpisodeStatus } from '@prisma/client';
import { ConflictError } from '../utils/response.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { potCol, potId, userBrief } from './potcasts-mongo.js';

async function hydrateEpisode(id: string) {
  const episode = await (await potCol('potcasts_episodes')).findOne({ _id: id });
  if (!episode) return null;
  const [host, createdBy, audits, liveSession] = await Promise.all([
    userBrief(episode.hostUserId as string | null),
    userBrief(episode.createdById as string | null),
    (await potCol('potcasts_episode_audits'))
      .find({ episodeId: id })
      .sort({ createdAt: 1 })
      .toArray(),
    (await potCol('potcasts_live_sessions')).findOne({ episodeId: id }),
  ]);
  return {
    ...potId(episode),
    host,
    createdBy,
    audits: audits.map((row) => potId(row)),
    liveSession: liveSession ? { status: liveSession.status } : null,
  };
}

export class PotcastsEpisodeRepository {
  static async list() {
    const rows = await (
      await potCol('potcasts_episodes')
    )
      .find({})
      .sort({ scheduledAt: 1 })
      .toArray();
    return Promise.all(rows.map((row) => hydrateEpisode(String(row._id))));
  }

  static findById(id: string) {
    return hydrateEpisode(id);
  }

  static async listEligibleHosts() {
    const rows = await (
      await potCol('potcasts_host_eligibilities')
    )
      .find({})
      .sort({ grantedAt: 1 })
      .toArray();
    return Promise.all(
      rows.map(async (row) => ({
        ...potId(row),
        user: await userBrief(String(row.userId)),
      })),
    );
  }

  static async findEligibility(userId: string) {
    const row = await (await potCol('potcasts_host_eligibilities')).findOne({ userId });
    return row ? potId(row) : null;
  }

  static async create(input: {
    title: string;
    description: string | null;
    scheduledAt: Date;
    durationMinutes: number;
    createdById: string;
  }) {
    const id = randomUUID();
    const now = new Date();
    await (
      await potCol('potcasts_episodes')
    ).insertOne({
      _id: id,
      title: input.title,
      description: input.description,
      scheduledAt: input.scheduledAt,
      durationMinutes: input.durationMinutes,
      createdById: input.createdById,
      hostUserId: null,
      status: PotcastsEpisodeStatus.SCHEDULED,
      createdAt: now,
      updatedAt: now,
    });
    await (
      await potCol('potcasts_episode_audits')
    ).insertOne({
      _id: randomUUID(),
      episodeId: id,
      actorUserId: input.createdById,
      action: 'CREATE',
      previousStatus: PotcastsEpisodeStatus.SCHEDULED,
      newStatus: PotcastsEpisodeStatus.SCHEDULED,
      createdAt: now,
    });
    return hydrateEpisode(id);
  }

  static async update(input: {
    episodeId: string;
    actorUserId: string;
    title: string;
    description: string | null;
    scheduledAt: Date;
    durationMinutes: number;
  }) {
    return withMongoTransaction(async (session) => {
      const changed = await (
        await potCol('potcasts_episodes')
      ).updateMany(
        { _id: input.episodeId, status: PotcastsEpisodeStatus.SCHEDULED },
        {
          $set: {
            title: input.title,
            description: input.description,
            scheduledAt: input.scheduledAt,
            durationMinutes: input.durationMinutes,
            updatedAt: new Date(),
          },
        },
        { session },
      );
      if (changed.modifiedCount !== 1 && changed.matchedCount !== 1) {
        throw new ConflictError('A cancelled episode cannot be changed');
      }
      await (
        await potCol('potcasts_episode_audits')
      ).insertOne(
        {
          _id: randomUUID(),
          episodeId: input.episodeId,
          actorUserId: input.actorUserId,
          action: 'UPDATE',
          previousStatus: PotcastsEpisodeStatus.SCHEDULED,
          newStatus: PotcastsEpisodeStatus.SCHEDULED,
          createdAt: new Date(),
        },
        { session },
      );
      return hydrateEpisode(input.episodeId);
    });
  }

  static async cancel(input: {
    episodeId: string;
    actorUserId: string;
    hostUserId: string | null;
    reason: string;
  }) {
    return withMongoTransaction(async (session) => {
      const changed = await (
        await potCol('potcasts_episodes')
      ).updateMany(
        { _id: input.episodeId, status: PotcastsEpisodeStatus.SCHEDULED },
        {
          $set: {
            status: PotcastsEpisodeStatus.CANCELLED,
            cancelledAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { session },
      );
      if (changed.matchedCount !== 1) {
        throw new ConflictError('A cancelled episode cannot be changed');
      }
      await (
        await potCol('potcasts_episode_audits')
      ).insertOne(
        {
          _id: randomUUID(),
          episodeId: input.episodeId,
          actorUserId: input.actorUserId,
          action: 'CANCEL',
          previousStatus: PotcastsEpisodeStatus.SCHEDULED,
          newStatus: PotcastsEpisodeStatus.CANCELLED,
          reason: input.reason,
          createdAt: new Date(),
        },
        { session },
      );
      if (input.hostUserId) {
        await (
          await potCol('potcasts_episode_notices')
        ).insertOne(
          {
            _id: randomUUID(),
            userId: input.hostUserId,
            episodeId: input.episodeId,
            kind: 'CANCELLED',
            message: input.reason,
            createdAt: new Date(),
          },
          { session },
        );
      }
      return hydrateEpisode(input.episodeId);
    });
  }

  static async assignHost(input: {
    episodeId: string;
    actorUserId: string;
    hostUserId: string;
    previousHostUserId: string | null;
  }) {
    return withMongoTransaction(async (session) => {
      const changed = await (
        await potCol('potcasts_episodes')
      ).updateMany(
        { _id: input.episodeId, status: PotcastsEpisodeStatus.SCHEDULED },
        { $set: { hostUserId: input.hostUserId, updatedAt: new Date() } },
        { session },
      );
      if (changed.matchedCount !== 1) {
        throw new ConflictError('A cancelled episode cannot be changed');
      }
      await (
        await potCol('potcasts_episode_audits')
      ).insertOne(
        {
          _id: randomUUID(),
          episodeId: input.episodeId,
          actorUserId: input.actorUserId,
          action: 'ASSIGN_HOST',
          previousStatus: PotcastsEpisodeStatus.SCHEDULED,
          newStatus: PotcastsEpisodeStatus.SCHEDULED,
          metadata: {
            previousHostUserId: input.previousHostUserId,
            hostUserId: input.hostUserId,
          },
          createdAt: new Date(),
        },
        { session },
      );
      await (
        await potCol('potcasts_episode_notices')
      ).insertOne(
        {
          _id: randomUUID(),
          userId: input.hostUserId,
          episodeId: input.episodeId,
          kind: 'ASSIGNED',
          message: 'You were assigned as the host of a scheduled episode.',
          createdAt: new Date(),
        },
        { session },
      );
      return hydrateEpisode(input.episodeId);
    });
  }
}
