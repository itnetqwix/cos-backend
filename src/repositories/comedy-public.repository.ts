import { ComedyContentStatus, ComedySourcePlatform, Prisma } from '@prisma/client';
import type { Filter } from 'mongodb';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';

export const publicComedyWhere = {
  status: ComedyContentStatus.PUBLISHED,
  deletedAt: null,
  category: { isActive: true },
} satisfies Prisma.ComedyContentWhereInput;

export type PublicComedyRow = {
  id: string;
  title: string;
  description: string;
  normalizedUrl: string;
  platform: ComedySourcePlatform;
  externalId: string;
  sourceCreatorName: string | null;
  sourceCreatorUrl: string | null;
  likeCount: number;
  isFeatured: boolean;
  featuredAt: Date | null;
  publishedAt: Date | null;
  category: { id: string; name: string; slug: string };
};

export interface PublicComedyListQuery {
  skip: number;
  take: number;
  where: Prisma.ComedyContentWhereInput;
  orderBy: Prisma.ComedyContentOrderByWithRelationInput[];
}

export async function publicComedyMongoWhere(
  extra?: Prisma.ComedyContentWhereInput,
): Promise<Filter<MongoDoc>> {
  const db = await getMongoDb();
  const categoryWhere: Record<string, unknown> = { isActive: true };
  const category = extra?.category as { slug?: string; isActive?: boolean } | undefined;
  if (category?.slug) categoryWhere.slug = category.slug;
  const categories = await db
    .collection<MongoDoc>('comedy_categories')
    .find(categoryWhere, { projection: { _id: 1 } })
    .toArray();
  const where: Filter<MongoDoc> = {
    status: ComedyContentStatus.PUBLISHED,
    deletedAt: null,
    categoryId: { $in: categories.map((row) => String(row._id)) },
  };
  const title = extra?.title as { contains?: string } | undefined;
  if (title?.contains)
    where.title = { $regex: escapeRegex(title.contains), $options: 'i' };
  if (extra?.isFeatured === true) where.isFeatured = true;
  return where;
}

async function toPublic(doc: MongoDoc): Promise<PublicComedyRow> {
  const category = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('comedy_categories')
    .findOne({ _id: doc.categoryId });
  return {
    id: String(doc._id),
    title: String(doc.title),
    description: String(doc.description ?? ''),
    normalizedUrl: String(doc.normalizedUrl),
    platform: doc.platform as ComedySourcePlatform,
    externalId: String(doc.externalId),
    sourceCreatorName: (doc.sourceCreatorName as string | null) ?? null,
    sourceCreatorUrl: (doc.sourceCreatorUrl as string | null) ?? null,
    likeCount: Number(doc.likeCount ?? 0),
    isFeatured: Boolean(doc.isFeatured),
    featuredAt: (doc.featuredAt as Date | null) ?? null,
    publishedAt: (doc.publishedAt as Date | null) ?? null,
    category: {
      id: String(category?._id ?? doc.categoryId),
      name: String(category?.name ?? ''),
      slug: String(category?.slug ?? ''),
    },
  };
}

function sortFrom(
  orderBy: Prisma.ComedyContentOrderByWithRelationInput[],
): Record<string, 1 | -1> {
  const sort: Record<string, 1 | -1> = {};
  for (const item of orderBy) {
    if (item.likeCount) sort.likeCount = item.likeCount === 'asc' ? 1 : -1;
    if (item.publishedAt) sort.publishedAt = item.publishedAt === 'asc' ? 1 : -1;
    if (item.featuredAt) sort.featuredAt = item.featuredAt === 'asc' ? 1 : -1;
    if (item.id) sort._id = item.id === 'asc' ? 1 : -1;
  }
  return Object.keys(sort).length > 0 ? sort : { publishedAt: -1, _id: 1 };
}

export class ComedyPublicRepository {
  static async list(
    query: PublicComedyListQuery,
  ): Promise<{ rows: PublicComedyRow[]; totalCount: number }> {
    const where = await publicComedyMongoWhere(query.where);
    const collection = (await getMongoDb()).collection<MongoDoc>('comedy_contents');
    const [docs, totalCount] = await Promise.all([
      collection
        .find(where)
        .sort(sortFrom(query.orderBy))
        .skip(query.skip)
        .limit(query.take)
        .toArray(),
      collection.countDocuments(where),
    ]);
    return { rows: await Promise.all(docs.map(toPublic)), totalCount };
  }

  static async featured(limit: number): Promise<PublicComedyRow[]> {
    const where = await publicComedyMongoWhere({
      ...publicComedyWhere,
      isFeatured: true,
    });
    const docs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_contents')
      .find(where)
      .sort({ featuredAt: -1, _id: 1 })
      .limit(limit)
      .toArray();
    return Promise.all(docs.map(toPublic));
  }

  static async trendingCounts(
    since: Date,
    where: Prisma.ComedyContentWhereInput,
  ): Promise<Array<{ contentId: string; count: number }>> {
    const contentWhere = await publicComedyMongoWhere(where);
    const contents = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_contents')
      .find(contentWhere, { projection: { _id: 1 } })
      .toArray();
    const ids = contents.map((row) => String(row._id));
    if (ids.length === 0) return [];
    const grouped = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_likes')
      .aggregate<{ _id: string; count: number }>([
        { $match: { createdAt: { $gte: since }, contentId: { $in: ids } } },
        { $group: { _id: '$contentId', count: { $sum: 1 } } },
      ])
      .toArray();
    return grouped.map((row) => ({ contentId: row._id, count: row.count }));
  }

  static async findPublicByIds(
    ids: string[],
    where: Prisma.ComedyContentWhereInput,
  ): Promise<PublicComedyRow[]> {
    if (ids.length === 0) return [];
    const filter = await publicComedyMongoWhere(where);
    const docs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_contents')
      .find({ ...filter, _id: { $in: ids } })
      .toArray();
    return Promise.all(docs.map(toPublic));
  }

  static async findPublicById(id: string): Promise<PublicComedyRow | null> {
    const where = await publicComedyMongoWhere();
    const doc = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_contents')
      .findOne({ ...where, _id: id });
    return doc ? toPublic(doc) : null;
  }

  static async listActiveCategories(): Promise<
    Array<{
      id: string;
      name: string;
      slug: string;
      description: string | null;
      sortOrder: number;
      publishedCount: number;
    }>
  > {
    const db = await getMongoDb();
    const rows = await db
      .collection<MongoDoc>('comedy_categories')
      .find({ isActive: true })
      .sort({ sortOrder: 1, name: 1 })
      .toArray();
    return Promise.all(
      rows.map(async (row) => ({
        id: String(row._id),
        name: String(row.name),
        slug: String(row.slug),
        description: (row.description as string | null) ?? null,
        sortOrder: Number(row.sortOrder ?? 0),
        publishedCount: await db.collection<MongoDoc>('comedy_contents').countDocuments({
          categoryId: row._id,
          status: ComedyContentStatus.PUBLISHED,
          deletedAt: null,
        }),
      })),
    );
  }

  static async likedContentIds(
    userId: string,
    contentIds: string[],
  ): Promise<Set<string>> {
    if (contentIds.length === 0) return new Set();
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comedy_likes')
      .find({ userId, contentId: { $in: contentIds } })
      .toArray();
    return new Set(rows.map((row) => String(row.contentId)));
  }
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export function youtubeEmbed(
  platform: ComedySourcePlatform,
  externalId: string,
): {
  embedPath: string | null;
  embedUrl: string | null;
} {
  if (platform === ComedySourcePlatform.YOUTUBE && YOUTUBE_ID.test(externalId)) {
    return {
      embedPath: `/embed/${externalId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${externalId}`,
    };
  }
  return { embedPath: null, embedUrl: null };
}

export function youtubePosterUrl(
  platform: ComedySourcePlatform,
  externalId: string,
): string | null {
  if (platform === ComedySourcePlatform.YOUTUBE && YOUTUBE_ID.test(externalId)) {
    return `https://i.ytimg.com/vi/${externalId}/hqdefault.jpg`;
  }
  return null;
}
