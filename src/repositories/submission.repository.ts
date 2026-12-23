import { randomUUID } from 'node:crypto';
import { ContestStatus, SubmissionStatus, VideoDomain } from '@prisma/client';
import type { ClientSession, Filter } from 'mongodb';
import { CASE_INSENSITIVE_COLLATION, getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { ConflictError, NotFoundError } from '../utils/response.js';
import { isDuplicateKeyError, withApiId } from '../utils/mongo-id.js';
import { asMongoSession } from '../utils/mongo-tx.js';

type SubmissionDoc = {
  _id: string;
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
  moderatedAt: Date | null;
  tags: string[];
  communityScore: number;
  totalVotes: number;
  deletedAt: Date | null;
  deletedById: string | null;
  createdAt: Date;
  updatedAt: Date;
  categoryId: string | null;
  otherCategoryLabel: string | null;
};

export type SubmissionRecord = Omit<SubmissionDoc, '_id'> & {
  id: string;
  contest: {
    id: string;
    title: string;
    status: ContestStatus;
    seriesSlug: string | null;
    cycleMonth: string | null;
    category: { id: string; name: string; slug: string } | null;
  };
  deletedBy: { id: string; name: string } | null;
  videoCategory: { id: string; name: string; slug: string; isActive: boolean } | null;
};

export type ModerationQueueRecord = SubmissionRecord & {
  creator: { id: string; name: string };
};

export type JudgingQueueRecord = Omit<SubmissionDoc, '_id'> & {
  id: string;
  creator: { id: string; name: string; avatarObjectKey: string | null };
  contest: {
    id: string;
    status: ContestStatus;
    category: { id: string; name: string; slug: string } | null;
  };
};

export type LeaderboardRecord = Omit<SubmissionDoc, '_id'> & {
  id: string;
  creator: { id: string; name: string; avatarObjectKey: string | null };
  contest: {
    id: string;
    title: string;
    status: ContestStatus;
    category: { id: string; name: string; slug: string } | null;
  };
};

export interface CreateSubmissionData {
  contestId: string;
  creatorId: string;
  title: string;
  description: string | null;
  videoUrl: string;
  objectKey: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  tags: string[];
  categoryId?: string | null;
  otherCategoryLabel?: string | null;
  domain?: VideoDomain;
}

/** Rows a creator or the public can still see. Admins pass includeDeleted. */
const notDeleted = { deletedAt: null };

async function submissions() {
  return (await getMongoDb()).collection<SubmissionDoc>('submissions');
}

async function categorySummary(id: string | null) {
  if (!id) return null;
  const row = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('categories')
    .findOne({ _id: id });
  if (!row) return null;
  return {
    id: String(row._id),
    name: String(row.name),
    slug: String(row.slug),
    isActive: Boolean(row.isActive),
  };
}

async function contestSummary(contestId: string) {
  const contest = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('contests')
    .findOne({ _id: contestId });
  if (!contest) {
    return {
      id: contestId,
      title: '',
      status: ContestStatus.DRAFT,
      seriesSlug: null,
      cycleMonth: null,
      category: null,
    };
  }
  const category = await categorySummary((contest.categoryId as string | null) ?? null);
  return {
    id: String(contest._id),
    title: String(contest.title),
    status: contest.status as ContestStatus,
    seriesSlug: (contest.seriesSlug as string | null) ?? null,
    cycleMonth: (contest.cycleMonth as string | null) ?? null,
    category: category
      ? { id: category.id, name: category.name, slug: category.slug }
      : null,
  };
}

async function userSummary(id: string | null) {
  if (!id) return null;
  const row = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('users')
    .findOne({ _id: id }, { projection: { name: 1, avatarObjectKey: 1 } });
  if (!row) return null;
  return {
    id: String(row._id),
    name: String(row.name),
    avatarObjectKey: (row.avatarObjectKey as string | null) ?? null,
  };
}

async function toRecord(doc: SubmissionDoc): Promise<SubmissionRecord> {
  const [contest, deletedBy, videoCategory] = await Promise.all([
    contestSummary(doc.contestId),
    userSummary(doc.deletedById),
    categorySummary(doc.categoryId),
  ]);
  return {
    ...withApiId(doc),
    contest,
    deletedBy: deletedBy ? { id: deletedBy.id, name: deletedBy.name } : null,
    videoCategory,
  };
}

function newDoc(
  data: CreateSubmissionData,
  extras?: Partial<SubmissionDoc>,
): SubmissionDoc {
  const now = new Date();
  return {
    _id: randomUUID(),
    domain: data.domain ?? VideoDomain.REGULAR,
    contestId: data.contestId,
    creatorId: data.creatorId,
    title: data.title,
    description: data.description,
    videoUrl: data.videoUrl,
    objectKey: data.objectKey,
    thumbnailUrl: data.thumbnailUrl,
    durationSeconds: data.durationSeconds,
    status: SubmissionStatus.PENDING_REVIEW,
    rejectionReason: null,
    moderatedById: null,
    moderatedAt: null,
    tags: data.tags,
    communityScore: 0,
    totalVotes: 0,
    deletedAt: null,
    deletedById: null,
    createdAt: now,
    updatedAt: now,
    categoryId: data.categoryId ?? null,
    otherCategoryLabel: data.otherCategoryLabel ?? null,
    ...extras,
  };
}

async function withCreatorLock<T>(
  contestId: string,
  creatorId: string,
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const db = await getMongoDb();
  const session = db.client.startSession();
  const lockId = `${contestId}:${creatorId}`;
  try {
    let result!: T;
    await session.withTransaction(async () => {
      await db
        .collection<{ _id: string; updatedAt: Date }>('submission_locks')
        .findOneAndUpdate(
          { _id: lockId },
          { $set: { updatedAt: new Date() } },
          { upsert: true, session },
        );
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export class SubmissionRepository {
  static async create(
    data: CreateSubmissionData,
    options?: { onePledgeEntry?: boolean; replacesSubmissionId?: string },
  ): Promise<SubmissionRecord> {
    const submissionDomain =
      data.domain ?? (options?.onePledgeEntry ? VideoDomain.PLEDGE : VideoDomain.REGULAR);

    if (options?.replacesSubmissionId) {
      return withCreatorLock(data.contestId, data.creatorId, async (session) => {
        const oldSubmission = await (
          await submissions()
        ).findOne(
          {
            _id: options.replacesSubmissionId,
            contestId: data.contestId,
            creatorId: data.creatorId,
            deletedAt: null,
          },
          { session },
        );
        if (!oldSubmission) throw new NotFoundError('Submission to replace not found');
        const created = newDoc(data, {
          domain: data.domain ?? oldSubmission.domain,
          tags: [...data.tags, 'replacement', `replaces:${oldSubmission._id}`],
        });
        try {
          await (await submissions()).insertOne(created, { session });
        } catch (error) {
          if (isDuplicateKeyError(error))
            throw new ConflictError('Submission already exists');
          throw error;
        }
        const oldTags = Array.isArray(oldSubmission.tags) ? oldSubmission.tags : [];
        await (
          await submissions()
        ).updateOne(
          { _id: oldSubmission._id },
          {
            $set: {
              deletedAt: new Date(),
              deletedById: data.creatorId,
              rejectionReason: `REPLACED_BY:${created._id}`,
              tags: Array.from(
                new Set([...oldTags, 'replaced', `replaced_by:${created._id}`]),
              ),
              updatedAt: new Date(),
            },
          },
          { session },
        );
        return toRecord(created);
      });
    }

    if (options?.onePledgeEntry) {
      return withCreatorLock(data.contestId, data.creatorId, async (session) => {
        const existing = await (
          await submissions()
        ).findOne(
          {
            contestId: data.contestId,
            creatorId: data.creatorId,
            deletedAt: null,
          },
          { session },
        );
        if (existing) {
          throw new ConflictError('You already submitted a Pledge entry for this month');
        }
        const created = newDoc(data, { domain: VideoDomain.PLEDGE });
        await (await submissions()).insertOne(created, { session });
        return toRecord(created);
      });
    }

    const created = newDoc(data, { domain: submissionDomain });
    try {
      await (await submissions()).insertOne(created);
    } catch (error) {
      if (isDuplicateKeyError(error))
        throw new ConflictError('Submission already exists');
      throw error;
    }
    return toRecord(created);
  }

  static async deleteById(id: string): Promise<void> {
    const db = await getMongoDb();
    const session = db.client.startSession();
    try {
      await session.withTransaction(async () => {
        await db
          .collection<MongoDoc>('ratings')
          .deleteMany({ submissionId: id }, { session });
        await db
          .collection<MongoDoc>('comments')
          .deleteMany({ submissionId: id }, { session });
        await db
          .collection<MongoDoc>('audit_logs')
          .updateMany(
            { submissionId: id },
            { $set: { submissionId: null } },
            { session },
          );
        await db.collection<MongoDoc>('submissions').deleteOne({ _id: id }, { session });
      });
    } finally {
      await session.endSession();
    }
  }

  static async softDeleteOwned(
    id: string,
    creatorId: string,
  ): Promise<SubmissionRecord | null> {
    const updated = await (
      await submissions()
    ).updateMany(
      { _id: id, creatorId, ...notDeleted },
      { $set: { deletedAt: new Date(), deletedById: creatorId, updatedAt: new Date() } },
    );
    if (updated.matchedCount === 0) return null;
    return this.findById(id);
  }

  static async findTitlesByIds(ids: string[]) {
    if (ids.length === 0) return [];
    const docs = await (
      await submissions()
    )
      .find({ _id: { $in: ids } }, { projection: { title: 1 } })
      .toArray();
    return docs.map((doc) => ({ id: doc._id, title: doc.title }));
  }

  static async findById(id: string, tx?: unknown): Promise<SubmissionRecord | null> {
    const doc = await (
      await submissions()
    ).findOne({ _id: id }, { session: asMongoSession(tx) });
    return doc ? toRecord(doc) : null;
  }

  static async findActiveByCreatorContest(
    creatorId: string,
    contestId: string,
  ): Promise<SubmissionRecord | null> {
    const doc = await (
      await submissions()
    ).findOne(
      { creatorId, contestId, ...notDeleted },
      { sort: { createdAt: -1, _id: -1 } },
    );
    return doc ? toRecord(doc) : null;
  }

  static async findByObjectKey(objectKey: string): Promise<SubmissionRecord | null> {
    const doc = await (await submissions()).findOne({ objectKey });
    return doc ? toRecord(doc) : null;
  }

  static async listByCreatorId(
    creatorId: string,
    options?: { includeDeleted?: boolean; domain?: VideoDomain },
  ): Promise<SubmissionRecord[]> {
    const where: Filter<SubmissionDoc> = { creatorId };
    if (options?.domain) where.domain = options.domain;
    if (!options?.includeDeleted) Object.assign(where, notDeleted);
    const docs = await (
      await submissions()
    )
      .find(where)
      .sort({ createdAt: -1, _id: -1 })
      .toArray();
    return Promise.all(docs.map(toRecord));
  }

  static async listApprovedByCreatorId(
    creatorId: string,
    options?: { domain?: VideoDomain },
  ): Promise<SubmissionRecord[]> {
    const where: Filter<SubmissionDoc> = {
      creatorId,
      status: SubmissionStatus.APPROVED,
      ...notDeleted,
    };
    if (options?.domain) where.domain = options.domain;
    const docs = await (
      await submissions()
    )
      .find(where)
      .sort({ createdAt: -1, _id: -1 })
      .toArray();
    return Promise.all(docs.map(toRecord));
  }

  static async pageByCreator(creatorId: string, skip: number, take: number) {
    const where = { creatorId };
    const collection = await submissions();
    const [docs, totalCount] = await Promise.all([
      collection
        .find(where)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(take)
        .toArray(),
      collection.countDocuments(where),
    ]);
    return { rows: await Promise.all(docs.map(toRecord)), totalCount };
  }

  static async listCreatorParticipation(creatorId: string) {
    const docs = await (
      await submissions()
    )
      .find({ creatorId })
      .sort({ createdAt: -1, _id: -1 })
      .toArray();
    return Promise.all(
      docs.map(async (doc) => {
        const contest = await contestSummary(doc.contestId);
        const deletedBy = await userSummary(doc.deletedById);
        return {
          id: doc._id,
          title: doc.title,
          status: doc.status,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
          contestId: doc.contestId,
          communityScore: doc.communityScore,
          totalVotes: doc.totalVotes,
          deletedAt: doc.deletedAt,
          deletedBy: deletedBy ? { id: deletedBy.id, name: deletedBy.name } : null,
          contest: { id: contest.id, title: contest.title, status: contest.status },
        };
      }),
    );
  }

  static async listPendingReview(filter?: {
    contestId?: string;
    seriesSlug?: string;
    domain?: VideoDomain;
  }): Promise<ModerationQueueRecord[]> {
    const where: Filter<SubmissionDoc> = {
      status: SubmissionStatus.PENDING_REVIEW,
      ...notDeleted,
    };
    if (filter?.contestId) where.contestId = filter.contestId;
    if (filter?.domain) where.domain = filter.domain;
    if (filter?.seriesSlug) {
      const contests = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('contests')
        .find({ seriesSlug: filter.seriesSlug }, { projection: { _id: 1 } })
        .toArray();
      where.contestId = { $in: contests.map((row) => String(row._id)) };
    }
    const docs = await (await submissions()).find(where).sort({ createdAt: 1 }).toArray();
    return Promise.all(
      docs.map(async (doc) => {
        const record = await toRecord(doc);
        const creator = await userSummary(doc.creatorId);
        return {
          ...record,
          creator: { id: creator?.id ?? doc.creatorId, name: creator?.name ?? '' },
        };
      }),
    );
  }

  static async applyDecision(
    id: string,
    data: {
      status: SubmissionStatus;
      rejectionReason: string | null;
      moderatedById: string;
      moderatedAt: Date;
    },
    _tx?: unknown,
  ): Promise<SubmissionRecord> {
    void _tx;
    const current = await this.findById(id, _tx);
    if (!current) throw new NotFoundError('Submission not found');
    if (
      current.contest.status === ContestStatus.COMPLETED ||
      current.contest.status === ContestStatus.ARCHIVED
    ) {
      throw new ConflictError('Closed contests are read-only historical records');
    }
    if (current.deletedAt)
      throw new ConflictError('Deleted submissions cannot be moderated');
    if (current.status !== SubmissionStatus.PENDING_REVIEW) {
      throw new ConflictError(
        `Invalid submission status transition from ${current.status}`,
      );
    }
    const doc = await (
      await submissions()
    ).findOneAndUpdate(
      { _id: id },
      {
        $set: {
          status: data.status,
          rejectionReason: data.rejectionReason,
          moderatedById: data.moderatedById,
          moderatedAt: data.moderatedAt,
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after', session: asMongoSession(_tx) },
    );
    if (!doc) throw new NotFoundError('Submission not found');
    return toRecord(doc);
  }

  static async listApprovedForContest(contestId: string): Promise<JudgingQueueRecord[]> {
    const docs = await (
      await submissions()
    )
      .find({ contestId, status: SubmissionStatus.APPROVED, ...notDeleted })
      .sort({ createdAt: -1, _id: -1 })
      .toArray();
    return Promise.all(
      docs.map(async (doc) => {
        const creator = await userSummary(doc.creatorId);
        const contest = await contestSummary(doc.contestId);
        return {
          ...withApiId(doc),
          creator: {
            id: creator?.id ?? doc.creatorId,
            name: creator?.name ?? '',
            avatarObjectKey: creator?.avatarObjectKey ?? null,
          },
          contest: { id: contest.id, status: contest.status, category: contest.category },
        };
      }),
    );
  }

  static async listLeaderboardForContest(
    contestId: string,
    category?: string,
  ): Promise<LeaderboardRecord[]> {
    const docs = await (
      await submissions()
    )
      .find({ contestId, status: SubmissionStatus.APPROVED, ...notDeleted })
      .sort({ communityScore: -1, totalVotes: -1, _id: 1 })
      .toArray();
    const contest = await contestSummary(contestId);
    let filtered = docs;
    if (category && category !== 'ALL') {
      const categoryDoc = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('categories')
        .findOne({ name: category }, { collation: CASE_INSENSITIVE_COLLATION });
      filtered = docs.filter((doc) => {
        if (doc.tags.includes(category)) return true;
        if (contest.category?.slug === category) return true;
        if (categoryDoc && contest.category?.id === String(categoryDoc._id)) return true;
        return false;
      });
    }
    return Promise.all(
      filtered.map(async (doc) => {
        const creator = await userSummary(doc.creatorId);
        return {
          ...withApiId(doc),
          creator: {
            id: creator?.id ?? doc.creatorId,
            name: creator?.name ?? '',
            avatarObjectKey: creator?.avatarObjectKey ?? null,
          },
          contest: {
            id: contest.id,
            title: contest.title,
            status: contest.status,
            category: contest.category,
          },
        };
      }),
    );
  }
}
