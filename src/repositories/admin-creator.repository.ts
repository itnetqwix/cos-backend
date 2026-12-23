import { AccountStatus, Role, SubmissionStatus } from '@prisma/client';
import type { Filter } from 'mongodb';
import { getMongoDb } from '../config/mongodb.js';
import { escapeRegex, type MongoDoc } from '../utils/mongo-doc.js';

export interface CreatorSearchParams {
  skip: number;
  limit: number;
  search?: string;
  status?: AccountStatus;
  contestId?: string;
}

const creatorSelect = {
  name: 1,
  email: 1,
  role: 1,
  accountStatus: 1,
  createdAt: 1,
} as const;

function creatorFilter(
  params: CreatorSearchParams,
  creatorIds?: string[],
): Filter<MongoDoc> {
  const where: Filter<MongoDoc> = { role: Role.CREATOR };
  if (params.status) where.accountStatus = params.status;
  if (params.search) {
    const regex = { $regex: escapeRegex(params.search), $options: 'i' };
    where.$or = [{ name: regex }, { email: regex }];
  }
  if (creatorIds) where._id = { $in: creatorIds };
  return where;
}

function mapCreator(doc: Record<string, unknown>) {
  return {
    id: String(doc._id),
    name: String(doc.name),
    email: String(doc.email),
    role: doc.role,
    accountStatus: doc.accountStatus,
    createdAt: doc.createdAt as Date,
  };
}

export class AdminCreatorRepository {
  static async summary() {
    const db = await getMongoDb();
    const creatorWhere = { role: Role.CREATOR };
    const [totalCreators, activeCreators, blockedCreators, statusGroups] =
      await Promise.all([
        db.collection<MongoDoc>('users').countDocuments(creatorWhere),
        db
          .collection<MongoDoc>('users')
          .countDocuments({ ...creatorWhere, accountStatus: AccountStatus.ACTIVE }),
        db
          .collection<MongoDoc>('users')
          .countDocuments({ ...creatorWhere, accountStatus: AccountStatus.BLOCKED }),
        db
          .collection<MongoDoc>('submissions')
          .aggregate<{ _id: SubmissionStatus; count: number }>([
            { $group: { _id: '$status', count: { $sum: 1 } } },
          ])
          .toArray(),
      ]);
    const byStatus = new Map(statusGroups.map((row) => [row._id, row.count]));
    const approvedVideos = byStatus.get(SubmissionStatus.APPROVED) ?? 0;
    const pendingVideos = byStatus.get(SubmissionStatus.PENDING_REVIEW) ?? 0;
    const rejectedVideos = byStatus.get(SubmissionStatus.REJECTED) ?? 0;
    const flaggedVideos = byStatus.get(SubmissionStatus.FLAGGED) ?? 0;
    return {
      totalCreators,
      activeCreators,
      blockedCreators,
      totalVideos: approvedVideos + pendingVideos + rejectedVideos + flaggedVideos,
      approvedVideos,
      pendingVideos,
      rejectedVideos,
      flaggedVideos,
      underModerationVideos: pendingVideos + flaggedVideos,
    };
  }

  static async searchCreators(params: CreatorSearchParams) {
    const db = await getMongoDb();
    let creatorIds: string[] | undefined;
    if (params.contestId) {
      creatorIds = await db.collection<MongoDoc>('submissions').distinct('creatorId', {
        contestId: params.contestId,
      });
    }
    const where = creatorFilter(params, creatorIds);
    const [users, totalCount] = await Promise.all([
      db
        .collection<MongoDoc>('users')
        .find(where, { projection: creatorSelect })
        .sort({ createdAt: -1, _id: -1 })
        .skip(params.skip)
        .limit(params.limit)
        .toArray(),
      db.collection<MongoDoc>('users').countDocuments(where),
    ]);
    return {
      users: users.map((doc) => mapCreator(doc as Record<string, unknown>)),
      totalCount,
    };
  }

  static async submissionStatsForCreators(creatorIds: string[]) {
    if (creatorIds.length === 0) {
      return { byStatus: [], byContest: [], ratings: [] };
    }
    const db = await getMongoDb();
    const match = { creatorId: { $in: creatorIds } };
    const [byStatus, byContest, ratings] = await Promise.all([
      db
        .collection<MongoDoc>('submissions')
        .aggregate([
          { $match: match },
          {
            $group: {
              _id: { creatorId: '$creatorId', status: '$status' },
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),
      db
        .collection<MongoDoc>('submissions')
        .aggregate([
          { $match: match },
          { $group: { _id: { creatorId: '$creatorId', contestId: '$contestId' } } },
        ])
        .toArray(),
      db
        .collection<MongoDoc>('submissions')
        .aggregate([
          { $match: match },
          { $group: { _id: '$creatorId', totalVotes: { $sum: '$totalVotes' } } },
        ])
        .toArray(),
    ]);
    return {
      byStatus: byStatus.map((row) => ({
        creatorId: row._id.creatorId,
        status: row._id.status,
        _count: { _all: row.count },
      })),
      byContest: byContest.map((row) => ({
        creatorId: row._id.creatorId,
        contestId: row._id.contestId,
      })),
      ratings: ratings.map((row) => ({
        creatorId: row._id,
        _sum: { totalVotes: row.totalVotes },
      })),
    };
  }

  static async creatorStats(creatorId: string) {
    const db = await getMongoDb();
    const [byStatus, contests, ratings, submissionIds] = await Promise.all([
      db
        .collection<MongoDoc>('submissions')
        .aggregate([
          { $match: { creatorId } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ])
        .toArray(),
      db.collection<MongoDoc>('submissions').distinct('contestId', { creatorId }),
      db
        .collection<MongoDoc>('submissions')
        .aggregate([
          { $match: { creatorId } },
          { $group: { _id: null, totalVotes: { $sum: '$totalVotes' } } },
        ])
        .toArray(),
      db.collection<MongoDoc>('submissions').distinct('_id', { creatorId }),
    ]);
    const comments = await db.collection<MongoDoc>('comments').countDocuments({
      submissionId: { $in: submissionIds },
    });
    return {
      byStatus: byStatus.map((row) => ({ status: row._id, _count: { _all: row.count } })),
      contestCount: contests.length,
      ratings: { _sum: { totalVotes: ratings[0]?.totalVotes ?? 0 } },
      comments,
    };
  }

  static async countContestParticipants(contestId: string): Promise<number> {
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('submissions')
      .aggregate<{ count: number }>([
        { $match: { contestId } },
        { $group: { _id: '$creatorId' } },
        { $count: 'count' },
      ])
      .toArray();
    return rows[0]?.count ?? 0;
  }

  static async pageContestParticipants(contestId: string, skip: number, take: number) {
    const db = await getMongoDb();
    const groups = await db
      .collection<MongoDoc>('submissions')
      .aggregate([
        { $match: { contestId } },
        {
          $group: {
            _id: '$creatorId',
            count: { $sum: 1 },
            minCreatedAt: { $min: '$createdAt' },
            maxCreatedAt: { $max: '$createdAt' },
          },
        },
        { $sort: { maxCreatedAt: -1 } },
        { $skip: skip },
        { $limit: take },
      ])
      .toArray();
    const mapped = groups.map((group) => ({
      creatorId: group._id as string,
      _count: { _all: group.count as number },
      _min: { createdAt: group.minCreatedAt as Date },
      _max: { createdAt: group.maxCreatedAt as Date },
    }));
    const creatorIds = mapped.map((group) => group.creatorId);
    if (creatorIds.length === 0) {
      return { groups: mapped, creators: [], submissions: [] };
    }
    const [creators, submissions] = await Promise.all([
      db
        .collection<MongoDoc>('users')
        .find({ _id: { $in: creatorIds } }, { projection: creatorSelect })
        .toArray(),
      db
        .collection<MongoDoc>('submissions')
        .find({ contestId, creatorId: { $in: creatorIds } })
        .sort({ createdAt: -1, _id: -1 })
        .toArray(),
    ]);
    const submissionRows = await Promise.all(
      submissions.map(async (doc) => {
        const deletedBy = doc.deletedById
          ? await db
              .collection<MongoDoc>('users')
              .findOne({ _id: doc.deletedById }, { projection: { name: 1 } })
          : null;
        return {
          id: String(doc._id),
          creatorId: doc.creatorId,
          title: doc.title,
          status: doc.status,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
          communityScore: doc.communityScore,
          totalVotes: doc.totalVotes,
          deletedAt: doc.deletedAt ?? null,
          deletedBy: deletedBy
            ? { id: String(deletedBy._id), name: String(deletedBy.name) }
            : null,
        };
      }),
    );
    return {
      groups: mapped,
      creators: creators.map((doc) => mapCreator(doc as Record<string, unknown>)),
      submissions: submissionRows,
    };
  }
}
