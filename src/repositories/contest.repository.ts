import { randomUUID } from 'node:crypto';
import { ContestStatus, Prisma } from '@prisma/client';
import type { ClientSession, Filter } from 'mongodb';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { ConflictError } from '../utils/response.js';
import { isDuplicateKeyError, withApiId } from '../utils/mongo-id.js';

type ContestDoc = {
  _id: string;
  categoryId: string | null;
  title: string;
  description: string;
  tagline: string | null;
  bannerUrl: string | null;
  bannerObjectKey: string | null;
  thumbnailUrl: string | null;
  status: ContestStatus;
  timezone: string;
  startDate: Date;
  endDate: Date;
  votingClosesAt: Date | null;
  seriesSlug: string | null;
  cycleMonth: string | null;
  isRecurringMonthly: boolean;
  minOverallVoters: number;
  minCategoryVoters: number;
  configFrozenAt: Date | null;
  isWinnersFinalized: boolean;
  winnersFinalizedAt: Date | null;
  winnersData: Prisma.JsonValue | null;
  scoringCategories: Prisma.JsonValue | null;
  combinedScoreEnabled: boolean;
  winnerCount: number | null;
  maxVideoSizeMb: number | null;
  maxVideoDurationSeconds: number | null;
  allowedVideoFormats: Prisma.JsonValue | null;
  rankingNeedsReview: boolean;
  prizeSummary: string | null;
  rules: Prisma.JsonValue | null;
  autoAdvanceDelayMs: number;
  createdAt: Date;
  updatedAt: Date;
};

export type ContestRecord = Omit<ContestDoc, '_id'> & {
  id: string;
  category: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
  } | null;
};

export interface ContestListFilters {
  status?: ContestStatus;
  statuses?: ContestStatus[];
  categorySlug?: string;
  excludeSeriesSlug?: string;
  seriesSlug?: string | null;
}

export interface CreateContestData {
  categoryId: string | null;
  title: string;
  description: string;
  tagline: string | null;
  bannerUrl: string | null;
  bannerObjectKey: string | null;
  thumbnailUrl: string | null;
  timezone: string;
  startDate: Date;
  endDate: Date;
  votingClosesAt: Date | null;
  prizeSummary: string | null;
  rules: Prisma.InputJsonValue | null;
  autoAdvanceDelayMs: number;
}

export type UpdateContestData = {
  categoryId?: string | null;
  title?: string;
  description?: string;
  tagline?: string | null;
  bannerUrl?: string | null;
  bannerObjectKey?: string | null;
  thumbnailUrl?: string | null;
  status?: ContestStatus;
  timezone?: string;
  startDate?: Date;
  endDate?: Date;
  votingClosesAt?: Date | null;
  prizeSummary?: string | null;
  rules?: Prisma.InputJsonValue | null;
  autoAdvanceDelayMs?: number;
};

async function contests() {
  return (await getMongoDb()).collection<ContestDoc>('contests');
}

async function hydrate(doc: ContestDoc | null): Promise<ContestRecord | null> {
  if (!doc) return null;
  let category: ContestRecord['category'] = null;
  if (doc.categoryId) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('categories')
      .findOne(
        { _id: doc.categoryId },
        { projection: { name: 1, slug: 1, description: 1 } },
      );
    if (row) {
      category = {
        id: String(row._id),
        name: String(row.name),
        slug: String(row.slug),
        description: (row.description as string | null) ?? null,
      };
    }
  }
  return { ...withApiId(doc), category };
}

function definedEntries(data: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  );
}

export class ContestRepository {
  static async create(data: CreateContestData): Promise<ContestRecord> {
    const now = new Date();
    const doc: ContestDoc = {
      _id: randomUUID(),
      categoryId: data.categoryId,
      title: data.title,
      description: data.description,
      tagline: data.tagline,
      bannerUrl: data.bannerUrl,
      bannerObjectKey: data.bannerObjectKey,
      thumbnailUrl: data.thumbnailUrl,
      status: ContestStatus.DRAFT,
      timezone: data.timezone || 'Asia/Kolkata',
      startDate: data.startDate,
      endDate: data.endDate,
      votingClosesAt: data.votingClosesAt,
      seriesSlug: null,
      cycleMonth: null,
      isRecurringMonthly: false,
      minOverallVoters: 10,
      minCategoryVoters: 5,
      configFrozenAt: null,
      isWinnersFinalized: false,
      winnersFinalizedAt: null,
      winnersData: null,
      scoringCategories: null,
      combinedScoreEnabled: false,
      winnerCount: null,
      maxVideoSizeMb: null,
      maxVideoDurationSeconds: null,
      allowedVideoFormats: null,
      rankingNeedsReview: false,
      prizeSummary: data.prizeSummary,
      rules: (data.rules as Prisma.JsonValue | null) ?? null,
      autoAdvanceDelayMs: data.autoAdvanceDelayMs,
      createdAt: now,
      updatedAt: now,
    };
    await (await contests()).insertOne(doc);
    return (await hydrate(doc))!;
  }

  static async findById(id: string): Promise<ContestRecord | null> {
    return hydrate(await (await contests()).findOne({ _id: id }));
  }

  static async list(filters: ContestListFilters): Promise<ContestRecord[]> {
    const andConditions: Filter<ContestDoc>[] = [
      { $or: [{ seriesSlug: null }, { cycleMonth: { $ne: null } }] },
    ];
    if (filters.excludeSeriesSlug) {
      andConditions.push({
        $or: [{ seriesSlug: null }, { seriesSlug: { $ne: filters.excludeSeriesSlug } }],
      });
    }
    if (filters.seriesSlug !== undefined) {
      andConditions.push({ seriesSlug: filters.seriesSlug });
    }
    const where: Filter<ContestDoc> = { $and: andConditions };
    if (filters.statuses) where.status = { $in: filters.statuses };
    else if (filters.status) where.status = filters.status;
    if (filters.categorySlug) {
      const category = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('categories')
        .findOne({ slug: filters.categorySlug }, { projection: { _id: 1 } });
      where.categoryId = category ? String(category._id) : '__missing__';
    }
    const docs = await (await contests()).find(where).sort({ createdAt: -1 }).toArray();
    return Promise.all(docs.map(async (doc) => (await hydrate(doc))!));
  }

  static async update(id: string, data: UpdateContestData): Promise<ContestRecord> {
    const doc = await (
      await contests()
    ).findOneAndUpdate(
      { _id: id },
      {
        $set: {
          ...definedEntries(data as Record<string, unknown>),
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );
    if (!doc) throw new Error('Contest not found');
    return (await hydrate(doc))!;
  }

  static async deleteById(id: string): Promise<void> {
    const db = await getMongoDb();
    const session = db.client.startSession();
    try {
      await session.withTransaction(async () => {
        const submissions = await db
          .collection<MongoDoc>('submissions')
          .find({ contestId: id }, { projection: { _id: 1 }, session })
          .toArray();
        const submissionIds = submissions.map((row) => String(row._id));
        if (submissionIds.length > 0) {
          await db
            .collection<MongoDoc>('ratings')
            .deleteMany({ submissionId: { $in: submissionIds } }, { session });
          await db
            .collection<MongoDoc>('comments')
            .deleteMany({ submissionId: { $in: submissionIds } }, { session });
          await db
            .collection<MongoDoc>('audit_logs')
            .updateMany(
              { submissionId: { $in: submissionIds } },
              { $set: { submissionId: null } },
              { session },
            );
          await db
            .collection<MongoDoc>('submissions')
            .deleteMany({ contestId: id }, { session });
        }
        await db.collection<MongoDoc>('contests').deleteOne({ _id: id }, { session });
      });
    } finally {
      await session.endSession();
    }
  }

  static async findTitlesByIds(ids: string[]) {
    if (ids.length === 0) return [];
    const docs = await (
      await contests()
    )
      .find({ _id: { $in: ids } }, { projection: { title: 1 } })
      .toArray();
    return docs.map((doc) => ({ id: doc._id, title: doc.title }));
  }

  static async certifyWinners(
    id: string,
    winnersData: Prisma.InputJsonValue,
    closeJudging: boolean,
  ): Promise<ContestRecord> {
    const doc = await (
      await contests()
    ).findOneAndUpdate(
      { _id: id },
      {
        $set: {
          winnersData: winnersData as Prisma.JsonValue,
          isWinnersFinalized: true,
          winnersFinalizedAt: new Date(),
          rankingNeedsReview: false,
          ...(closeJudging ? { status: ContestStatus.COMPLETED } : {}),
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );
    if (!doc) throw new Error('Contest not found');
    return (await hydrate(doc))!;
  }

  static async replaceWinnerSnapshot(
    id: string,
    winnersData: Prisma.InputJsonValue,
    _tx?: unknown,
  ): Promise<ContestRecord> {
    void _tx;
    const doc = await (
      await contests()
    ).findOneAndUpdate(
      { _id: id },
      { $set: { winnersData: winnersData as Prisma.JsonValue, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!doc) throw new Error('Contest not found');
    return (await hydrate(doc))!;
  }

  static async lockById(id: string, _tx?: unknown): Promise<ContestRecord | null> {
    void _tx;
    const db = await getMongoDb();
    const session: ClientSession = db.client.startSession();
    try {
      let locked: ContestRecord | null = null;
      await session.withTransaction(async () => {
        const doc = await db
          .collection<ContestDoc>('contests')
          .findOneAndUpdate(
            { _id: id },
            { $set: { updatedAt: new Date() } },
            { returnDocument: 'after', session },
          );
        locked = await hydrate(doc);
      });
      return locked;
    } finally {
      await session.endSession();
    }
  }

  static async listCertifiedPledge(): Promise<ContestRecord[]> {
    const docs = await (
      await contests()
    )
      .find({
        seriesSlug: 'pledge',
        status: ContestStatus.COMPLETED,
        isWinnersFinalized: true,
        winnersData: { $ne: null },
      })
      .sort({ winnersFinalizedAt: -1, cycleMonth: -1 })
      .toArray();
    return Promise.all(docs.map(async (doc) => (await hydrate(doc))!));
  }

  static async insertRaw(doc: ContestDoc | Record<string, unknown>): Promise<void> {
    try {
      await (await contests()).insertOne(doc as ContestDoc);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('Series slug already exists');
      }
      throw error;
    }
  }
}
