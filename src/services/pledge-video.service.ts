import { Role, SubmissionStatus, VideoDomain } from '@prisma/client';
import type { Filter } from 'mongodb';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';
import { ForbiddenError, NotFoundError } from '../utils/response.js';
import { resolveSubmissionMedia } from './storage.service.js';
import { ModerationActor, ModerationService } from './moderation.service.js';
import {
  ListPledgeVideosQuery,
  ListPublicPledgeVideosQuery,
} from '../schemas/pledge-video.schema.js';

async function contestIdsForMonth(cycleMonth?: string): Promise<string[] | undefined> {
  if (!cycleMonth) return undefined;
  const rows = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('contests')
    .find({ cycleMonth }, { projection: { _id: 1 } })
    .toArray();
  return rows.map((row) => String(row._id));
}

async function hydratePledge(doc: MongoDoc): Promise<PledgeSubmissionViewInput> {
  const db = await getMongoDb();
  const [contest, creator, videoCategory] = await Promise.all([
    db.collection<MongoDoc>('contests').findOne({ _id: doc.contestId }),
    db
      .collection<MongoDoc>('users')
      .findOne({ _id: doc.creatorId }, { projection: { name: 1, email: 1 } }),
    doc.categoryId
      ? db.collection<MongoDoc>('categories').findOne({ _id: doc.categoryId })
      : Promise.resolve(null),
  ]);
  const category = contest?.categoryId
    ? await db.collection<MongoDoc>('categories').findOne({ _id: contest.categoryId })
    : null;
  return {
    id: String(doc._id),
    domain: doc.domain as VideoDomain,
    contestId: String(doc.contestId),
    creatorId: String(doc.creatorId),
    title: String(doc.title),
    description: (doc.description as string | null) ?? null,
    videoUrl: String(doc.videoUrl),
    objectKey: String(doc.objectKey),
    thumbnailUrl: (doc.thumbnailUrl as string | null) ?? null,
    durationSeconds: Number(doc.durationSeconds),
    status: doc.status as SubmissionStatus,
    rejectionReason: (doc.rejectionReason as string | null) ?? null,
    moderatedById: (doc.moderatedById as string | null) ?? null,
    moderatedAt: (doc.moderatedAt as Date | null) ?? null,
    tags: Array.isArray(doc.tags) ? (doc.tags as string[]) : [],
    communityScore: Number(doc.communityScore),
    totalVotes: Number(doc.totalVotes),
    createdAt: doc.createdAt as Date,
    updatedAt: doc.updatedAt as Date,
    deletedAt: (doc.deletedAt as Date | null) ?? null,
    otherCategoryLabel: (doc.otherCategoryLabel as string | null) ?? null,
    contest: contest
      ? {
          id: String(contest._id),
          title: String(contest.title),
          status: String(contest.status),
          seriesSlug: (contest.seriesSlug as string | null) ?? null,
          cycleMonth: (contest.cycleMonth as string | null) ?? null,
          category: category
            ? {
                id: String(category._id),
                name: String(category.name),
                slug: String(category.slug),
              }
            : null,
        }
      : null,
    creator: creator
      ? {
          id: String(creator._id),
          name: String(creator.name),
          email: String(creator.email),
        }
      : null,
    videoCategory: videoCategory
      ? {
          id: String(videoCategory._id),
          name: String(videoCategory.name),
          slug: String(videoCategory.slug),
          isActive: Boolean(videoCategory.isActive),
        }
      : null,
  };
}

async function pledgeFilter(input: {
  status?: string;
  contestId?: string;
  cycleMonth?: string;
  categoryId?: string;
  search?: string;
  approvedOnly?: boolean;
}): Promise<Filter<MongoDoc>> {
  const where: Filter<MongoDoc> = {
    domain: VideoDomain.PLEDGE,
    deletedAt: null,
  };
  if (input.approvedOnly) where.status = SubmissionStatus.APPROVED;
  else if (input.status && input.status !== 'ALL') where.status = input.status;
  if (input.contestId) where.contestId = input.contestId;
  if (input.categoryId && input.categoryId !== 'ALL') where.categoryId = input.categoryId;
  const monthIds = await contestIdsForMonth(input.cycleMonth);
  if (monthIds) where.contestId = input.contestId ?? { $in: monthIds };
  if (input.search?.trim()) {
    const regex = { $regex: escapeRegex(input.search.trim()), $options: 'i' };
    const creators = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('users')
      .find({ $or: [{ name: regex }, { email: regex }] }, { projection: { _id: 1 } })
      .toArray();
    where.$or = [
      { title: regex },
      { creatorId: { $in: creators.map((row) => String(row._id)) } },
    ];
  }
  return where;
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export interface PledgeSubmissionViewInput {
  id: string;
  domain: VideoDomain;
  contestId: string;
  creatorId: string;
  title: string;
  description: string | null;
  videoUrl: string;
  objectKey: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  status: SubmissionStatus;
  rejectionReason: string | null;
  moderatedById: string | null;
  moderatedAt: Date | string | null;
  tags: string[];
  communityScore: number;
  totalVotes: number;
  createdAt: Date | string;
  updatedAt: Date | string;
  deletedAt: Date | string | null;
  otherCategoryLabel?: string | null;
  contest?: {
    id: string;
    title: string;
    status: string;
    seriesSlug?: string | null;
    cycleMonth?: string | null;
    category?: { id: string; name: string; slug: string } | null;
  } | null;
  creator?: {
    id: string;
    name: string;
    email?: string | null;
  } | null;
  videoCategory?: {
    id?: string;
    name: string;
    slug?: string;
    isActive?: boolean;
  } | null;
}

export async function toPledgeVideoView(submission: PledgeSubmissionViewInput) {
  const media = await resolveSubmissionMedia(
    submission.objectKey,
    submission.videoUrl,
    submission.thumbnailUrl,
    { audience: 'restricted', expiresInSeconds: 3600 },
  );

  return {
    id: submission.id,
    domain: submission.domain,
    contestId: submission.contestId,
    creatorId: submission.creatorId,
    title: submission.title,
    description: submission.description,
    videoUrl: media.videoUrl,
    objectKey: submission.objectKey,
    thumbnailUrl: media.thumbnailUrl,
    durationSeconds: submission.durationSeconds,
    status: submission.status,
    rejectionReason: submission.rejectionReason,
    moderatedById: submission.moderatedById,
    moderatedAt: iso(submission.moderatedAt),
    tags: submission.tags,
    communityScore: submission.communityScore,
    totalVotes: submission.totalVotes,
    createdAt: iso(submission.createdAt),
    updatedAt: iso(submission.updatedAt),
    deletedAt: iso(submission.deletedAt),
    contest: submission.contest,
    creator: submission.creator
      ? {
          id: submission.creator.id,
          name: submission.creator.name,
          email: submission.creator.email,
        }
      : undefined,
    videoCategory: submission.videoCategory,
    otherCategoryLabel: submission.otherCategoryLabel,
  };
}

export class PledgeVideoService {
  private static assertAdmin(actor: ModerationActor) {
    if (actor.role !== Role.ADMIN) {
      throw new ForbiddenError(
        `Forbidden: User role '${actor.role}' does not have permission to manage Pledge videos`,
      );
    }
  }

  static async listVideos(actor: ModerationActor, query: ListPledgeVideosQuery) {
    this.assertAdmin(actor);

    const where = await pledgeFilter(query);
    const sort: Record<string, 1 | -1> =
      query.sortBy === 'urgency' || query.sortBy === 'oldest'
        ? { createdAt: 1 }
        : query.sortBy === 'score'
          ? { communityScore: -1 }
          : { createdAt: -1 };

    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;
    const db = await getMongoDb();
    const countWhere = await pledgeFilter({
      contestId: query.contestId,
      cycleMonth: query.cycleMonth,
    });

    const [docs, totalFiltered, countsByStatus, totalPledge] = await Promise.all([
      db
        .collection<MongoDoc>('submissions')
        .find(where)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .toArray(),
      db.collection<MongoDoc>('submissions').countDocuments(where),
      db
        .collection<MongoDoc>('submissions')
        .aggregate<{ _id: SubmissionStatus; count: number }>([
          { $match: countWhere },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ])
        .toArray(),
      db.collection<MongoDoc>('submissions').countDocuments(countWhere),
    ]);
    const rows = await Promise.all(docs.map(hydratePledge));

    const countsMap = new Map(countsByStatus.map((c) => [c._id, c.count]));
    const pendingCount = countsMap.get(SubmissionStatus.PENDING_REVIEW) ?? 0;
    const approvedCount = countsMap.get(SubmissionStatus.APPROVED) ?? 0;
    const rejectedCount = countsMap.get(SubmissionStatus.REJECTED) ?? 0;
    const flaggedCount = countsMap.get(SubmissionStatus.FLAGGED) ?? 0;

    const statusCounts = {
      ALL: totalPledge,
      PENDING_REVIEW: pendingCount,
      APPROVED: approvedCount,
      REJECTED: rejectedCount,
      FLAGGED: flaggedCount,
    };

    const metrics = {
      pending: pendingCount,
      approvedToday: approvedCount,
      rejectedToday: rejectedCount,
      flagged: flaggedCount,
      total: totalPledge,
    };

    const items = await Promise.all(rows.map((row) => toPledgeVideoView(row)));

    return {
      items,
      metrics,
      statusCounts,
      pagination: {
        page,
        limit,
        total: totalFiltered,
        totalPages: Math.ceil(totalFiltered / limit) || 1,
      },
    };
  }

  static async getMetrics(actor: ModerationActor, contestId?: string) {
    this.assertAdmin(actor);

    const countsByStatus = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('submissions')
      .aggregate<{ _id: SubmissionStatus; count: number }>([
        {
          $match: {
            domain: VideoDomain.PLEDGE,
            deletedAt: null,
            ...(contestId ? { contestId } : {}),
          },
        },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ])
      .toArray();

    const countsMap = new Map(countsByStatus.map((c) => [c._id, c.count]));
    const pending = countsMap.get(SubmissionStatus.PENDING_REVIEW) ?? 0;
    const approved = countsMap.get(SubmissionStatus.APPROVED) ?? 0;
    const rejected = countsMap.get(SubmissionStatus.REJECTED) ?? 0;
    const flagged = countsMap.get(SubmissionStatus.FLAGGED) ?? 0;
    const total = pending + approved + rejected + flagged;

    return {
      pending,
      approvedToday: approved,
      rejectedToday: rejected,
      flagged,
      total,
      statusCounts: {
        ALL: total,
        PENDING_REVIEW: pending,
        APPROVED: approved,
        REJECTED: rejected,
        FLAGGED: flagged,
      },
    };
  }

  static async getVideoById(actor: ModerationActor, id: string) {
    this.assertAdmin(actor);

    const doc = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('submissions')
      .findOne({ _id: id });
    if (!doc || doc.domain !== VideoDomain.PLEDGE) {
      throw new NotFoundError('Pledge video not found');
    }

    return toPledgeVideoView(await hydratePledge(doc));
  }

  static async getPlaybackUrl(actor: ModerationActor, id: string) {
    this.assertAdmin(actor);

    const submission = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('submissions')
      .findOne({ _id: id });

    if (!submission || submission.domain !== VideoDomain.PLEDGE) {
      throw new NotFoundError('Pledge video not found');
    }

    const media = await resolveSubmissionMedia(
      String(submission.objectKey),
      String(submission.videoUrl),
      (submission.thumbnailUrl as string | null) ?? null,
      { audience: 'restricted', expiresInSeconds: 3600 },
    );

    return {
      id: String(submission._id),
      videoUrl: media.videoUrl,
      thumbnailUrl: media.thumbnailUrl,
      playbackUrl: media.videoUrl,
    };
  }

  static async approveVideo(actor: ModerationActor, id: string, note?: string) {
    this.assertAdmin(actor);
    const { submission } = await ModerationService.approve(
      actor,
      id,
      note,
      VideoDomain.PLEDGE,
    );
    return toPledgeVideoView(submission);
  }

  static async rejectVideo(
    actor: ModerationActor,
    id: string,
    reason: string,
    reasonCode?: string,
  ) {
    this.assertAdmin(actor);
    const { submission } = await ModerationService.reject(
      actor,
      id,
      reason,
      reasonCode,
      VideoDomain.PLEDGE,
    );
    return toPledgeVideoView(submission);
  }

  static async listAuditLogs(actor: ModerationActor, contestId?: string) {
    this.assertAdmin(actor);
    return ModerationService.listAuditLogs(actor, {
      contestId,
      domain: VideoDomain.PLEDGE,
    });
  }

  /**
   * Public list of approved Pledge videos for guests and creators.
   */
  static async listPublicVideos(query: ListPublicPledgeVideosQuery) {
    const where = await pledgeFilter({ ...query, approvedOnly: true });
    const sort: Record<string, 1 | -1> =
      query.sortBy === 'score'
        ? { communityScore: -1 }
        : query.sortBy === 'votes'
          ? { totalVotes: -1 }
          : { createdAt: -1 };

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const db = await getMongoDb();

    const [docs, totalFiltered] = await Promise.all([
      db
        .collection<MongoDoc>('submissions')
        .find(where)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .toArray(),
      db.collection<MongoDoc>('submissions').countDocuments(where),
    ]);
    const rows = await Promise.all(docs.map(hydratePledge));

    const items = await Promise.all(
      rows.map(async (row) => {
        const media = await resolveSubmissionMedia(
          row.objectKey,
          row.videoUrl,
          row.thumbnailUrl,
          { audience: 'public', expiresInSeconds: 7200 },
        );
        return {
          id: row.id,
          domain: row.domain,
          contestId: row.contestId,
          creatorId: row.creatorId,
          title: row.title,
          description: row.description,
          videoUrl: media.videoUrl,
          thumbnailUrl: media.thumbnailUrl,
          durationSeconds: row.durationSeconds,
          status: row.status,
          tags: row.tags,
          communityScore: row.communityScore,
          totalVotes: row.totalVotes,
          createdAt:
            row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
          contest: row.contest
            ? {
                id: row.contest.id,
                title: row.contest.title,
                seriesSlug: row.contest.seriesSlug,
                cycleMonth: row.contest.cycleMonth,
                category: row.contest.category,
              }
            : null,
          creator: row.creator
            ? {
                id: row.creator.id,
                name: row.creator.name,
              }
            : null,
          videoCategory: row.videoCategory,
        };
      }),
    );

    return {
      items,
      pagination: {
        page,
        limit,
        total: totalFiltered,
        totalPages: Math.ceil(totalFiltered / limit) || 1,
      },
    };
  }

  /**
   * Public detail and playback for a single approved Pledge video.
   */
  static async getPublicVideoById(id: string) {
    const doc = await (await getMongoDb()).collection<MongoDoc>('submissions').findOne({
      _id: id,
      domain: VideoDomain.PLEDGE,
      status: SubmissionStatus.APPROVED,
      deletedAt: null,
    });

    if (!doc) {
      throw new NotFoundError('Pledge video not found or not approved');
    }
    const submission = await hydratePledge(doc);

    const media = await resolveSubmissionMedia(
      submission.objectKey,
      submission.videoUrl,
      submission.thumbnailUrl,
      { audience: 'public', expiresInSeconds: 7200 },
    );

    return {
      id: submission.id,
      domain: submission.domain,
      contestId: submission.contestId,
      creatorId: submission.creatorId,
      title: submission.title,
      description: submission.description,
      videoUrl: media.videoUrl,
      thumbnailUrl: media.thumbnailUrl,
      durationSeconds: submission.durationSeconds,
      status: submission.status,
      tags: submission.tags,
      communityScore: submission.communityScore,
      totalVotes: submission.totalVotes,
      createdAt:
        submission.createdAt instanceof Date
          ? submission.createdAt.toISOString()
          : submission.createdAt,
      contest: submission.contest,
      creator: submission.creator
        ? {
            id: submission.creator.id,
            name: submission.creator.name,
          }
        : null,
      videoCategory: submission.videoCategory,
    };
  }
}
