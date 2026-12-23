import { randomUUID } from 'node:crypto';
import { ComedyContentStatus } from '@prisma/client';
import { CASE_INSENSITIVE_COLLATION, getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { ConflictError, NotFoundError } from '../utils/response.js';
import {
  CreateComedyCategoryBody,
  UpdateComedyCategoryBody,
} from '../schemas/comedy-category-admin.schema.js';

const DUPLICATE_SLUG = 'A category with this slug already exists';
const DUPLICATE_NAME = 'A category with this name already exists';

export interface AdminComedyCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  contentCount: number;
  publishedCount: number;
}

async function assertUniqueName(name: string, exceptId?: string): Promise<void> {
  const existing = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('comedy_categories')
    .findOne(
      { name, ...(exceptId ? { _id: { $ne: exceptId } } : {}) },
      { collation: CASE_INSENSITIVE_COLLATION },
    );
  if (existing) throw new ConflictError(DUPLICATE_NAME);
}

function view(row: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  contentCount: number;
  publishedCount: number;
}): AdminComedyCategory {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function counts(categoryId: string) {
  const db = await getMongoDb();
  const [contentCount, publishedCount] = await Promise.all([
    db
      .collection<MongoDoc>('comedy_contents')
      .countDocuments({ categoryId, deletedAt: null }),
    db.collection<MongoDoc>('comedy_contents').countDocuments({
      categoryId,
      status: ComedyContentStatus.PUBLISHED,
      deletedAt: null,
    }),
  ]);
  return { contentCount, publishedCount };
}

export class ComedyCategoryAdminRepository {
  static async list(
    skip: number,
    take: number,
  ): Promise<{ items: AdminComedyCategory[]; totalCount: number }> {
    const collection = (await getMongoDb()).collection<MongoDoc>('comedy_categories');
    const [rows, totalCount] = await Promise.all([
      collection
        .find({})
        .sort({ sortOrder: 1, name: 1 })
        .skip(skip)
        .limit(take)
        .toArray(),
      collection.countDocuments({}),
    ]);
    const items = await Promise.all(
      rows.map(async (row) =>
        view({
          id: String(row._id),
          name: String(row.name),
          slug: String(row.slug),
          description: (row.description as string | null) ?? null,
          sortOrder: Number(row.sortOrder ?? 0),
          isActive: Boolean(row.isActive),
          createdAt: row.createdAt as Date,
          updatedAt: row.updatedAt as Date,
          ...(await counts(String(row._id))),
        }),
      ),
    );
    return { totalCount, items };
  }

  static async create(input: CreateComedyCategoryBody): Promise<AdminComedyCategory> {
    await assertUniqueName(input.name);
    const now = new Date();
    const doc = {
      _id: randomUUID(),
      name: input.name,
      slug: input.slug,
      description: input.description ?? null,
      sortOrder: input.sortOrder ?? 0,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await (await getMongoDb()).collection<MongoDoc>('comedy_categories').insertOne(doc);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new ConflictError(DUPLICATE_SLUG);
      throw error;
    }
    return view({ ...doc, id: doc._id, contentCount: 0, publishedCount: 0 });
  }

  static async update(
    id: string,
    input: UpdateComedyCategoryBody,
  ): Promise<AdminComedyCategory> {
    const current = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_categories')
      .findOne({ _id: id });
    if (!current) throw new NotFoundError('Category not found');
    if (input.name) await assertUniqueName(input.name, id);
    try {
      const row = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_categories')
        .findOneAndUpdate(
          { _id: id },
          {
            $set: {
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.slug !== undefined ? { slug: input.slug } : {}),
              ...(input.description !== undefined
                ? { description: input.description }
                : {}),
              ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
              updatedAt: new Date(),
            },
          },
          { returnDocument: 'after' },
        );
      return view({
        id,
        name: String(row!.name),
        slug: String(row!.slug),
        description: (row!.description as string | null) ?? null,
        sortOrder: Number(row!.sortOrder ?? 0),
        isActive: Boolean(row!.isActive),
        createdAt: row!.createdAt as Date,
        updatedAt: row!.updatedAt as Date,
        contentCount: 0,
        publishedCount: 0,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new ConflictError(DUPLICATE_SLUG);
      throw error;
    }
  }

  static async setStatus(id: string, isActive: boolean): Promise<AdminComedyCategory> {
    const current = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_categories')
      .findOne({ _id: id });
    if (!current) throw new NotFoundError('Category not found');
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_categories')
      .findOneAndUpdate(
        { _id: id },
        { $set: { isActive, updatedAt: new Date() } },
        { returnDocument: 'after' },
      );
    const tally = await counts(id);
    return view({
      id,
      name: String(row!.name),
      slug: String(row!.slug),
      description: (row!.description as string | null) ?? null,
      sortOrder: Number(row!.sortOrder ?? 0),
      isActive: Boolean(row!.isActive),
      createdAt: row!.createdAt as Date,
      updatedAt: row!.updatedAt as Date,
      contentCount: tally.contentCount,
      publishedCount: 0,
    });
  }
}
