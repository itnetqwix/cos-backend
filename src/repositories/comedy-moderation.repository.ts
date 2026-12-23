import { randomUUID } from 'node:crypto';
import { ComedyContentStatus, ComedySourcePlatform, Prisma } from '@prisma/client';
import type { ClientSession } from 'mongodb';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/response.js';
import { youtubeEmbed } from './comedy-public.repository.js';

const NOT_FOUND = 'Comedy highlight not found';
const REMOVED = 'This highlight has been removed';
const ILLEGAL = 'This highlight cannot make that transition';

export interface ModerationDecision {
  id: string;
  status: ComedyContentStatus;
  rejectionReason: string | null;
  publishedAt: string | null;
  unpublishedAt: string | null;
  isFeatured: boolean;
  featuredAt: string | null;
  reviewedAt: string | null;
  hasThumbnail: boolean;
}

export interface QueueItem {
  id: string;
  title: string;
  description: string;
  status: ComedyContentStatus;
  platform: string;
  normalizedUrl: string;
  embedUrl: string | null;
  createdAt: string;
  hasThumbnail: boolean;
  category: { id: string; name: string; slug: string };
  submitter: { id: string; name: string; role: string };
}

export interface CatalogItem {
  id: string;
  title: string;
  platform: string;
  status: ComedyContentStatus;
  isFeatured: boolean;
  publishedAt: string | null;
  createdAt: string;
  category: { id: string; name: string; slug: string };
  submitter: { id: string; name: string; role: string };
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

async function hydratePeople(doc: MongoDoc) {
  const db = await getMongoDb();
  const [category, submitter] = await Promise.all([
    db.collection<MongoDoc>('comedy_categories').findOne({ _id: doc.categoryId }),
    db.collection<MongoDoc>('users').findOne({ _id: doc.submitterId }),
  ]);
  return {
    category: {
      id: String(category?._id ?? doc.categoryId),
      name: String(category?.name ?? ''),
      slug: String(category?.slug ?? ''),
      isActive: Boolean(category?.isActive),
    },
    submitter: {
      id: String(submitter?._id ?? doc.submitterId),
      name: String(submitter?.name ?? ''),
      role: String(submitter?.role ?? ''),
    },
  };
}

async function toQueueItem(doc: MongoDoc): Promise<QueueItem> {
  const people = await hydratePeople(doc);
  const embed = youtubeEmbed(
    doc.platform as ComedySourcePlatform,
    String(doc.externalId),
  );
  return {
    id: String(doc._id),
    title: String(doc.title),
    description: String(doc.description),
    status: doc.status as ComedyContentStatus,
    platform: String(doc.platform),
    normalizedUrl: String(doc.normalizedUrl),
    embedUrl: embed.embedUrl,
    createdAt: (doc.createdAt as Date).toISOString(),
    hasThumbnail: Boolean(doc.thumbnailObjectKey),
    category: {
      id: people.category.id,
      name: people.category.name,
      slug: people.category.slug,
    },
    submitter: people.submitter,
  };
}

function toDecision(doc: MongoDoc): ModerationDecision {
  return {
    id: String(doc._id),
    status: doc.status as ComedyContentStatus,
    rejectionReason: (doc.rejectionReason as string | null) ?? null,
    publishedAt: iso(doc.publishedAt as Date | null),
    unpublishedAt: iso(doc.unpublishedAt as Date | null),
    isFeatured: Boolean(doc.isFeatured),
    featuredAt: iso(doc.featuredAt as Date | null),
    reviewedAt: iso(doc.reviewedAt as Date | null),
    hasThumbnail: Boolean(doc.thumbnailObjectKey),
  };
}

async function lock(id: string, session: ClientSession): Promise<MongoDoc> {
  const row = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('comedy_contents')
    .findOneAndUpdate(
      { _id: id },
      { $set: { updatedAt: new Date() } },
      { returnDocument: 'after', session },
    );
  if (!row) throw new NotFoundError(NOT_FOUND);
  if (row.deletedAt) throw new ValidationError(REMOVED);
  return row;
}

export class ComedyModerationRepository {
  static async queue(
    skip: number,
    take: number,
  ): Promise<{ items: QueueItem[]; totalCount: number }> {
    const where = { status: ComedyContentStatus.PENDING_REVIEW, deletedAt: null };
    const collection = (await getMongoDb()).collection<MongoDoc>('comedy_contents');
    const [docs, totalCount] = await Promise.all([
      collection
        .find(where)
        .sort({ createdAt: 1, _id: 1 })
        .skip(skip)
        .limit(take)
        .toArray(),
      collection.countDocuments(where),
    ]);
    return { totalCount, items: await Promise.all(docs.map(toQueueItem)) };
  }

  static async catalog(input: {
    skip: number;
    take: number;
    q?: string;
    status?: ComedyContentStatus;
    category?: string;
  }): Promise<{ items: CatalogItem[]; totalCount: number }> {
    const where: Record<string, unknown> = { deletedAt: null };
    if (input.status) where.status = input.status;
    if (input.q) where.title = { $regex: escapeRegex(input.q), $options: 'i' };
    if (input.category) {
      const category = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_categories')
        .findOne({ slug: input.category });
      where.categoryId = category ? String(category._id) : '__missing__';
    }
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
    const items = await Promise.all(
      docs.map(async (row) => {
        const people = await hydratePeople(row);
        return {
          id: String(row._id),
          title: String(row.title),
          platform: String(row.platform),
          status: row.status as ComedyContentStatus,
          isFeatured: Boolean(row.isFeatured),
          publishedAt: iso(row.publishedAt as Date | null),
          createdAt: (row.createdAt as Date).toISOString(),
          category: {
            id: people.category.id,
            name: people.category.name,
            slug: people.category.slug,
          },
          submitter: people.submitter,
        };
      }),
    );
    return { totalCount, items };
  }

  static async review(id: string): Promise<QueueItem> {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_contents')
      .findOne({ _id: id });
    if (!row || row.deletedAt) throw new NotFoundError(NOT_FOUND);
    return toQueueItem(row);
  }

  static async history(
    id: string,
    skip: number,
    take: number,
  ): Promise<{ items: Array<Record<string, unknown>>; totalCount: number }> {
    const exists = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_contents')
      .findOne({ _id: id });
    if (!exists) throw new NotFoundError(NOT_FOUND);
    const collection = (await getMongoDb()).collection<MongoDoc>(
      'comedy_moderation_events',
    );
    const [rows, totalCount] = await Promise.all([
      collection
        .find({ contentId: id })
        .sort({ createdAt: 1, _id: 1 })
        .skip(skip)
        .limit(take)
        .toArray(),
      collection.countDocuments({ contentId: id }),
    ]);
    const items = await Promise.all(
      rows.map(async (row) => {
        const actor = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('users')
          .findOne({ _id: row.actorId });
        return {
          id: String(row._id),
          action: row.action,
          reason: row.reason ?? null,
          previousStatus: row.previousStatus ?? null,
          newStatus: row.newStatus ?? null,
          createdAt: (row.createdAt as Date).toISOString(),
          actor: { id: String(row.actorId), name: String(actor?.name ?? '') },
        };
      }),
    );
    return { totalCount, items };
  }

  static approve(
    id: string,
    actorId: string,
    note?: string,
  ): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (row.status !== ComedyContentStatus.PENDING_REVIEW)
        throw new ConflictError(ILLEGAL);
      const reviewedAt = new Date();
      return {
        action: 'APPROVE',
        reason: note ?? null,
        previousStatus: row.status as ComedyContentStatus,
        newStatus: ComedyContentStatus.APPROVED,
        data: { status: ComedyContentStatus.APPROVED, reviewedById: actorId, reviewedAt },
      };
    });
  }

  static reject(
    id: string,
    actorId: string,
    reason: string,
  ): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (row.status !== ComedyContentStatus.PENDING_REVIEW)
        throw new ConflictError(ILLEGAL);
      const reviewedAt = new Date();
      return {
        action: 'REJECT',
        reason,
        previousStatus: row.status as ComedyContentStatus,
        newStatus: ComedyContentStatus.REJECTED,
        data: {
          status: ComedyContentStatus.REJECTED,
          rejectionReason: reason,
          reviewedById: actorId,
          reviewedAt,
        },
      };
    });
  }

  static publish(id: string, actorId: string): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (
        row.status !== ComedyContentStatus.APPROVED &&
        row.status !== ComedyContentStatus.UNPUBLISHED
      ) {
        throw new ConflictError(ILLEGAL);
      }
      return {
        action: 'PUBLISH',
        reason: null,
        previousStatus: row.status as ComedyContentStatus,
        newStatus: ComedyContentStatus.PUBLISHED,
        data: {
          status: ComedyContentStatus.PUBLISHED,
          publishedAt: (row.publishedAt as Date | null) ?? new Date(),
        },
      };
    });
  }

  static unpublish(id: string, actorId: string): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (row.status !== ComedyContentStatus.PUBLISHED) throw new ConflictError(ILLEGAL);
      return {
        action: 'UNPUBLISH',
        reason: null,
        previousStatus: row.status as ComedyContentStatus,
        newStatus: ComedyContentStatus.UNPUBLISHED,
        data: {
          status: ComedyContentStatus.UNPUBLISHED,
          unpublishedAt: new Date(),
          isFeatured: false,
          featuredAt: null,
        },
      };
    });
  }

  static feature(id: string, actorId: string): Promise<ModerationDecision> {
    return this.transition(id, actorId, async (row) => {
      const category = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_categories')
        .findOne({ _id: row.categoryId });
      if (
        row.status !== ComedyContentStatus.PUBLISHED ||
        !category?.isActive ||
        row.isFeatured
      ) {
        throw new ConflictError(ILLEGAL);
      }
      return {
        action: 'FEATURE',
        reason: null,
        previousStatus: row.status as ComedyContentStatus,
        newStatus: row.status as ComedyContentStatus,
        data: { isFeatured: true, featuredAt: new Date() },
      };
    });
  }

  static async remove(id: string, actorId: string): Promise<ModerationDecision> {
    return withMongoTransaction(async (session) => {
      const row = await lock(id, session);
      const updated = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_contents')
        .findOneAndUpdate(
          { _id: id },
          {
            $set: { deletedAt: new Date(), deletedById: actorId, updatedAt: new Date() },
          },
          { returnDocument: 'after', session },
        );
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_moderation_events')
        .insertOne(
          {
            _id: randomUUID(),
            contentId: id,
            actorId,
            action: 'REMOVE',
            previousStatus: row.status,
            newStatus: row.status,
            reason: null,
            createdAt: new Date(),
          },
          { session },
        );
      return toDecision(updated!);
    });
  }

  static unfeature(id: string, actorId: string): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (row.status !== ComedyContentStatus.PUBLISHED || !row.isFeatured) {
        throw new ConflictError(ILLEGAL);
      }
      return {
        action: 'UNFEATURE',
        reason: null,
        previousStatus: row.status as ComedyContentStatus,
        newStatus: row.status as ComedyContentStatus,
        data: { isFeatured: false, featuredAt: null },
      };
    });
  }

  private static async transition(
    id: string,
    actorId: string,
    decide: (row: MongoDoc) =>
      | {
          action: string;
          reason: string | null;
          previousStatus: ComedyContentStatus;
          newStatus: ComedyContentStatus;
          data: Prisma.ComedyContentUncheckedUpdateInput | Record<string, unknown>;
        }
      | Promise<{
          action: string;
          reason: string | null;
          previousStatus: ComedyContentStatus;
          newStatus: ComedyContentStatus;
          data: Prisma.ComedyContentUncheckedUpdateInput | Record<string, unknown>;
        }>,
  ): Promise<ModerationDecision> {
    return withMongoTransaction(async (session) => {
      const current = await lock(id, session);
      const decision = await decide(current);
      const updated = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_contents')
        .findOneAndUpdate(
          { _id: id },
          {
            $set: {
              ...(decision.data as Record<string, unknown>),
              updatedAt: new Date(),
            },
          },
          { returnDocument: 'after', session },
        );
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_moderation_events')
        .insertOne(
          {
            _id: randomUUID(),
            contentId: id,
            actorId,
            action: decision.action,
            reason: decision.reason,
            previousStatus: decision.previousStatus,
            newStatus: decision.newStatus,
            createdAt: new Date(),
          },
          { session },
        );
      return toDecision(updated!);
    });
  }
}
