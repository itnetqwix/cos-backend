import { ComedyContentStatus, ComedySourcePlatform, Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';

/**
 * Public rows only. Pending, rejected, approved-but-unpublished, unpublished,
 * soft-deleted, and inactive-category rows fail this filter.
 */
export const publicComedyWhere = {
  status: ComedyContentStatus.PUBLISHED,
  deletedAt: null,
  category: { isActive: true },
} satisfies Prisma.ComedyContentWhereInput;

export const publicComedySelect = {
  id: true,
  title: true,
  description: true,
  normalizedUrl: true,
  platform: true,
  externalId: true,
  sourceCreatorName: true,
  sourceCreatorUrl: true,
  likeCount: true,
  isFeatured: true,
  featuredAt: true,
  publishedAt: true,
  category: {
    select: { id: true, name: true, slug: true },
  },
} satisfies Prisma.ComedyContentSelect;

export type PublicComedyRow = Prisma.ComedyContentGetPayload<{ select: typeof publicComedySelect }>;

export interface PublicComedyListQuery {
  skip: number;
  take: number;
  where: Prisma.ComedyContentWhereInput;
  orderBy: Prisma.ComedyContentOrderByWithRelationInput[];
}

export class ComedyPublicRepository {
  static async list(query: PublicComedyListQuery): Promise<{ rows: PublicComedyRow[]; totalCount: number }> {
    const [rows, totalCount] = await Promise.all([
      prisma.comedyContent.findMany({
        where: query.where,
        orderBy: query.orderBy,
        skip: query.skip,
        take: query.take,
        select: publicComedySelect,
      }),
      prisma.comedyContent.count({ where: query.where }),
    ]);
    return { rows, totalCount };
  }

  static async featured(limit: number): Promise<PublicComedyRow[]> {
    return prisma.comedyContent.findMany({
      where: { ...publicComedyWhere, isFeatured: true },
      orderBy: [{ featuredAt: 'desc' }, { id: 'asc' }],
      take: limit,
      select: publicComedySelect,
    });
  }

  static async trendingCounts(
    since: Date,
    where: Prisma.ComedyContentWhereInput,
  ): Promise<Array<{ contentId: string; count: number }>> {
    const grouped = await prisma.comedyLike.groupBy({
      by: ['contentId'],
      where: {
        createdAt: { gte: since },
        content: where,
      },
      _count: { _all: true },
    });
    return grouped.map((row) => ({ contentId: row.contentId, count: row._count._all }));
  }

  static async findPublicByIds(
    ids: string[],
    where: Prisma.ComedyContentWhereInput,
  ): Promise<PublicComedyRow[]> {
    if (ids.length === 0) return [];
    return prisma.comedyContent.findMany({
      where: { ...where, id: { in: ids } },
      select: publicComedySelect,
    });
  }

  static async findPublicById(id: string): Promise<PublicComedyRow | null> {
    return prisma.comedyContent.findFirst({
      where: { ...publicComedyWhere, id },
      select: publicComedySelect,
    });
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
    const rows = await prisma.comedyCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        sortOrder: true,
        _count: {
          select: {
            content: { where: publicComedyWhere },
          },
        },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      sortOrder: row.sortOrder,
      publishedCount: row._count.content,
    }));
  }

  static async likedContentIds(userId: string, contentIds: string[]): Promise<Set<string>> {
    if (contentIds.length === 0) return new Set();
    const rows = await prisma.comedyLike.findMany({
      where: { userId, contentId: { in: contentIds } },
      select: { contentId: true },
    });
    return new Set(rows.map((row) => row.contentId));
  }
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export function youtubeEmbed(platform: ComedySourcePlatform, externalId: string): {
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

/** Public YouTube poster. Used when the highlight has no uploaded thumbnail. */
export function youtubePosterUrl(platform: ComedySourcePlatform, externalId: string): string | null {
  if (platform === ComedySourcePlatform.YOUTUBE && YOUTUBE_ID.test(externalId)) {
    return `https://i.ytimg.com/vi/${externalId}/hqdefault.jpg`;
  }
  return null;
}
