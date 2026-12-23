import { randomUUID } from 'node:crypto';
import type { Filter } from 'mongodb';
import { CASE_INSENSITIVE_COLLATION, getMongoDb } from '../config/mongodb.js';
import { ConflictError } from '../utils/response.js';
import { escapeRegex } from '../utils/mongo-doc.js';
import { isDuplicateKeyError, withApiId } from '../utils/mongo-id.js';

type CategoryDoc = {
  _id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type CategoryRecord = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export interface CreateCategoryData {
  name: string;
  slug: string;
  description?: string | null;
  isActive?: boolean;
}

export interface UpdateCategoryData {
  name?: string;
  slug?: string;
  description?: string | null;
  isActive?: boolean;
}

export interface CategoryListFilters {
  search?: string;
  isActive?: boolean;
  skip: number;
  take: number;
}

export type CategoryAdminRecord = CategoryRecord & {
  submissionCount: number;
  contestCount: number;
};

async function categories() {
  return (await getMongoDb()).collection<CategoryDoc>('categories');
}

function toRecord(doc: CategoryDoc): CategoryRecord {
  return withApiId(doc);
}

export class CategoryRepository {
  static async create(data: CreateCategoryData): Promise<CategoryRecord> {
    const now = new Date();
    const doc: CategoryDoc = {
      _id: randomUUID(),
      name: data.name,
      slug: data.slug,
      description: data.description ?? null,
      isActive: data.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await (await categories()).insertOne(doc);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('A category with this name already exists');
      }
      throw error;
    }
    return toRecord(doc);
  }

  static async update(id: string, data: UpdateCategoryData): Promise<CategoryRecord> {
    try {
      const doc = await (
        await categories()
      ).findOneAndUpdate(
        { _id: id },
        { $set: { ...data, updatedAt: new Date() } },
        { returnDocument: 'after' },
      );
      if (!doc) throw new Error('Category not found');
      return toRecord(doc);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('A category with this name already exists');
      }
      throw error;
    }
  }

  static async deleteById(id: string): Promise<void> {
    await (await categories()).deleteOne({ _id: id });
  }

  static async list(): Promise<CategoryRecord[]> {
    const docs = await (await categories()).find({}).sort({ name: 1 }).toArray();
    return docs.map(toRecord);
  }

  static async findById(id: string): Promise<CategoryRecord | null> {
    const doc = await (await categories()).findOne({ _id: id });
    return doc ? toRecord(doc) : null;
  }

  static async findBySlug(slug: string): Promise<CategoryRecord | null> {
    const doc = await (await categories()).findOne({ slug });
    return doc ? toRecord(doc) : null;
  }

  static async findByNameInsensitive(name: string): Promise<CategoryRecord | null> {
    const doc = await (
      await categories()
    ).findOne({ name }, { collation: CASE_INSENSITIVE_COLLATION });
    return doc ? toRecord(doc) : null;
  }

  static async listActive(): Promise<CategoryRecord[]> {
    const docs = await (
      await categories()
    )
      .find({ isActive: true })
      .sort({ name: 1 })
      .toArray();
    return docs.map(toRecord);
  }

  static async countReferences(
    id: string,
  ): Promise<{ submissions: number; contests: number }> {
    const db = await getMongoDb();
    const [submissions, contests] = await Promise.all([
      db.collection('submissions').countDocuments({ categoryId: id }),
      db.collection('contests').countDocuments({ categoryId: id }),
    ]);
    return { submissions, contests };
  }

  static async listAdmin(
    filters: CategoryListFilters,
  ): Promise<{ items: CategoryAdminRecord[]; totalCount: number }> {
    const search = filters.search?.trim();
    const where: Filter<CategoryDoc> = {
      ...(filters.isActive === undefined ? {} : { isActive: filters.isActive }),
    };
    if (search) {
      const regex = { $regex: escapeRegex(search), $options: 'i' };
      where.$or = [{ name: regex }, { description: regex }];
    }
    const collection = await categories();
    const [rows, totalCount] = await Promise.all([
      collection
        .find(where)
        .sort({ name: 1, _id: 1 })
        .skip(filters.skip)
        .limit(filters.take)
        .toArray(),
      collection.countDocuments(where),
    ]);
    const db = await getMongoDb();
    const items = await Promise.all(
      rows.map(async (row) => ({
        ...toRecord(row),
        submissionCount: await db
          .collection('submissions')
          .countDocuments({ categoryId: row._id }),
        contestCount: await db
          .collection('contests')
          .countDocuments({ categoryId: row._id }),
      })),
    );
    return { totalCount, items };
  }
}
