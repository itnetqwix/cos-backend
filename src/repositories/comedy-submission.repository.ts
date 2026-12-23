import { randomUUID } from 'node:crypto';
import { ComedyContentStatus, Prisma, Role } from '@prisma/client';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/response.js';

const SUBMISSION_NOT_FOUND = 'Submission not found';
const HIGHLIGHT_NOT_FOUND = 'Comedy highlight not found';
const DUPLICATE_URL = 'A highlight with this source URL already exists';

export type ComedySubmissionRow = {
  id: string;
  title: string;
  description: string;
  status: ComedyContentStatus;
  rejectionReason: string | null;
  sourceUrl: string;
  normalizedUrl: string;
  platform: string;
  externalId: string;
  sourceCreatorName: string | null;
  sourceCreatorUrl: string | null;
  thumbnailObjectKey: string | null;
  likeCount: number;
  isFeatured: boolean;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  submittedByRole: Role;
  category: { id: string; name: string; slug: string };
};

export interface ComedyWriteData {
  title: string;
  description: string;
  categoryId: string;
  sourceUrl: string;
  normalizedUrl: string;
  platform: ComedySubmissionRow['platform'];
  externalId: string;
  embedPath: string | null;
  sourceCreatorName: string | null;
  sourceCreatorUrl: string | null;
  thumbnailObjectKey: string | null;
}

async function requireCategory(categoryId: string): Promise<void> {
  const category = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('comedy_categories')
    .findOne({ _id: categoryId });
  if (!category) throw new NotFoundError('Category not found');
  if (!category.isActive) throw new ValidationError('Category is not available');
}

async function toRow(doc: MongoDoc): Promise<ComedySubmissionRow> {
  const category = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('comedy_categories')
    .findOne({ _id: doc.categoryId });
  return {
    id: String(doc._id),
    title: String(doc.title),
    description: String(doc.description),
    status: doc.status as ComedyContentStatus,
    rejectionReason: (doc.rejectionReason as string | null) ?? null,
    sourceUrl: String(doc.sourceUrl),
    normalizedUrl: String(doc.normalizedUrl),
    platform: String(doc.platform),
    externalId: String(doc.externalId),
    sourceCreatorName: (doc.sourceCreatorName as string | null) ?? null,
    sourceCreatorUrl: (doc.sourceCreatorUrl as string | null) ?? null,
    thumbnailObjectKey: (doc.thumbnailObjectKey as string | null) ?? null,
    likeCount: Number(doc.likeCount ?? 0),
    isFeatured: Boolean(doc.isFeatured),
    publishedAt: (doc.publishedAt as Date | null) ?? null,
    createdAt: doc.createdAt as Date,
    updatedAt: doc.updatedAt as Date,
    submittedByRole: doc.submittedByRole as Role,
    category: {
      id: String(category?._id ?? doc.categoryId),
      name: String(category?.name ?? ''),
      slug: String(category?.slug ?? ''),
    },
  };
}

function defined(data: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  );
}

export class ComedySubmissionRepository {
  static assertCategory(categoryId: string): Promise<void> {
    return requireCategory(categoryId);
  }

  static async create(input: {
    actorId: string;
    role: Role;
    status: ComedyContentStatus;
    publishedAt: Date | null;
    data: ComedyWriteData;
  }): Promise<ComedySubmissionRow> {
    await requireCategory(input.data.categoryId);
    try {
      return await withMongoTransaction(async (session) => {
        const now = new Date();
        const doc = {
          _id: randomUUID(),
          ...input.data,
          submitterId: input.actorId,
          submittedByRole: input.role,
          status: input.status,
          publishedAt: input.publishedAt,
          isFeatured: false,
          likeCount: 0,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        const db = await getMongoDb();
        await db.collection<MongoDoc>('comedy_contents').insertOne(doc, { session });
        await db.collection<MongoDoc>('comedy_moderation_events').insertOne(
          {
            _id: randomUUID(),
            contentId: doc._id,
            actorId: input.actorId,
            action: 'SUBMIT',
            newStatus: doc.status,
            createdAt: now,
          },
          { session },
        );
        return toRow(doc);
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new ConflictError(DUPLICATE_URL);
      throw error;
    }
  }

  static async updateOwned(input: {
    id: string;
    ownerId: string;
    data: Prisma.ComedyContentUncheckedUpdateInput;
    nextStatus: ComedyContentStatus;
  }): Promise<ComedySubmissionRow> {
    try {
      return await withMongoTransaction(async (session) => {
        const db = await getMongoDb();
        const current = await db
          .collection<MongoDoc>('comedy_contents')
          .findOne(
            { _id: input.id, submitterId: input.ownerId, deletedAt: null },
            { session },
          );
        if (!current) throw new NotFoundError(SUBMISSION_NOT_FOUND);
        if (
          current.status !== ComedyContentStatus.PENDING_REVIEW &&
          current.status !== ComedyContentStatus.REJECTED
        ) {
          throw new ForbiddenError('This submission can no longer be edited');
        }
        const patch = {
          ...defined(input.data as Record<string, unknown>),
          status: input.nextStatus,
          updatedAt: new Date(),
          ...(input.nextStatus === ComedyContentStatus.PENDING_REVIEW &&
          current.status === ComedyContentStatus.REJECTED
            ? { rejectionReason: null }
            : {}),
        };
        const row = await db
          .collection<MongoDoc>('comedy_contents')
          .findOneAndUpdate(
            { _id: current._id },
            { $set: patch },
            { returnDocument: 'after', session },
          );
        await db.collection<MongoDoc>('comedy_moderation_events').insertOne(
          {
            _id: randomUUID(),
            contentId: input.id,
            actorId: input.ownerId,
            action: 'EDIT',
            previousStatus: current.status,
            newStatus: input.nextStatus,
            createdAt: new Date(),
          },
          { session },
        );
        return toRow(row!);
      });
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ForbiddenError) throw error;
      if (isDuplicateKeyError(error)) throw new ConflictError(DUPLICATE_URL);
      throw error;
    }
  }

  static async updateAsAdmin(input: {
    id: string;
    actorId: string;
    data: Prisma.ComedyContentUncheckedUpdateInput;
  }): Promise<ComedySubmissionRow> {
    try {
      return await withMongoTransaction(async (session) => {
        const db = await getMongoDb();
        const current = await db
          .collection<MongoDoc>('comedy_contents')
          .findOne({ _id: input.id }, { session });
        if (!current) throw new NotFoundError(HIGHLIGHT_NOT_FOUND);
        if (current.deletedAt)
          throw new ValidationError('This highlight has been removed');
        const row = await db.collection<MongoDoc>('comedy_contents').findOneAndUpdate(
          { _id: current._id },
          {
            $set: {
              ...defined(input.data as Record<string, unknown>),
              updatedAt: new Date(),
            },
          },
          { returnDocument: 'after', session },
        );
        await db.collection<MongoDoc>('comedy_moderation_events').insertOne(
          {
            _id: randomUUID(),
            contentId: input.id,
            actorId: input.actorId,
            action: 'EDIT',
            previousStatus: current.status,
            newStatus: row?.status,
            createdAt: new Date(),
          },
          { session },
        );
        return toRow(row!);
      });
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ValidationError) throw error;
      if (isDuplicateKeyError(error)) throw new ConflictError(DUPLICATE_URL);
      throw error;
    }
  }

  static async listOwned(input: {
    ownerId: string;
    status?: ComedyContentStatus;
    skip: number;
    take: number;
  }): Promise<{ rows: ComedySubmissionRow[]; totalCount: number }> {
    const where = {
      submitterId: input.ownerId,
      deletedAt: null,
      ...(input.status ? { status: input.status } : {}),
    };
    const collection = (await getMongoDb()).collection<MongoDoc>('comedy_contents');
    const [docs, totalCount] = await Promise.all([
      collection
        .find(where)
        .sort({ createdAt: -1, _id: 1 })
        .skip(input.skip)
        .limit(input.take)
        .toArray(),
      collection.countDocuments(where),
    ]);
    return { rows: await Promise.all(docs.map(toRow)), totalCount };
  }

  static async findOwned(id: string, ownerId: string): Promise<ComedySubmissionRow> {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_contents')
      .findOne({ _id: id, submitterId: ownerId, deletedAt: null });
    if (!row) throw new NotFoundError(SUBMISSION_NOT_FOUND);
    return toRow(row);
  }
}
