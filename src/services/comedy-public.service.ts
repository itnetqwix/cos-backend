import { Prisma } from '@prisma/client';
import { ListComedyHighlightsQuery } from '../schemas/comedy-public.schema.js';
import {
  ComedyPublicRepository,
  PublicComedyRow,
  publicComedyWhere,
  youtubeEmbed,
  youtubePosterUrl,
} from '../repositories/comedy-public.repository.js';
import { NotFoundError } from '../utils/response.js';

export const COMEDY_TRENDING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface PublicComedyHighlight {
  id: string;
  title: string;
  description: string;
  category: { id: string; name: string; slug: string };
  platform: PublicComedyRow['platform'];
  normalizedUrl: string;
  embedPath: string | null;
  embedUrl: string | null;
  sourceCreatorName: string | null;
  sourceCreatorUrl: string | null;
  thumbnailUrl: string | null;
  likeCount: number;
  isFeatured: boolean;
  publishedAt: string | null;
  likedByMe: boolean;
}

interface Rankable {
  id: string;
  likeCount: number;
  publishedAt: Date | null;
}

export function comedyTrendingSince(now: Date): Date {
  return new Date(now.getTime() - COMEDY_TRENDING_WINDOW_MS);
}

export function rankTrending<T extends Rankable>(
  rows: T[],
  counts: ReadonlyMap<string, number>,
): T[] {
  return rows
    .flatMap((row) => {
      const recentLikes = counts.get(row.id) ?? 0;
      return recentLikes > 0 ? [{ row, recentLikes }] : [];
    })
    .sort((a, b) => {
      if (b.recentLikes !== a.recentLikes) return b.recentLikes - a.recentLikes;
      if (b.row.likeCount !== a.row.likeCount) return b.row.likeCount - a.row.likeCount;
      const publishedDelta =
        (b.row.publishedAt?.getTime() ?? 0) - (a.row.publishedAt?.getTime() ?? 0);
      if (publishedDelta !== 0) return publishedDelta;
      return a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0;
    })
    .map((entry) => entry.row);
}

function listWhere(query: ListComedyHighlightsQuery): Prisma.ComedyContentWhereInput {
  return {
    ...publicComedyWhere,
    ...(query.category ? { category: { isActive: true, slug: query.category } } : {}),
    ...(query.q ? { title: { contains: query.q, mode: 'insensitive' } } : {}),
  };
}

function listOrder(
  sort: ListComedyHighlightsQuery['sort'],
): Prisma.ComedyContentOrderByWithRelationInput[] {
  if (sort === 'most_liked') {
    return [{ likeCount: 'desc' }, { publishedAt: 'desc' }, { id: 'asc' }];
  }
  return [{ publishedAt: 'desc' }, { id: 'asc' }];
}

export class ComedyPublicService {
  static async list(query: ListComedyHighlightsQuery, viewerId: string | null, now = new Date()) {
    const where = listWhere(query);
    if (query.sort === 'trending') {
      return this.trending(where, query.page, query.limit, viewerId, now);
    }
    const { rows, totalCount } = await ComedyPublicRepository.list({
      where,
      orderBy: listOrder(query.sort),
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    const items = await this.toHighlights(rows, viewerId);
    return { items, totalCount, page: query.page, limit: query.limit };
  }

  static async featured(limit: number, viewerId: string | null) {
    const rows = await ComedyPublicRepository.featured(limit);
    return { items: await this.toHighlights(rows, viewerId) };
  }

  static async categories() {
    const items = await ComedyPublicRepository.listActiveCategories();
    return { items };
  }

  static async detail(id: string, viewerId: string | null): Promise<PublicComedyHighlight> {
    const row = await ComedyPublicRepository.findPublicById(id);
    if (!row) throw new NotFoundError('Comedy highlight not found');
    const [item] = await this.toHighlights([row], viewerId);
    return item;
  }

  private static async trending(
    where: Prisma.ComedyContentWhereInput,
    page: number,
    limit: number,
    viewerId: string | null,
    now: Date,
  ) {
    const counts = await ComedyPublicRepository.trendingCounts(comedyTrendingSince(now), where);
    const countById = new Map(counts.map((row) => [row.contentId, row.count]));
    const rows = await ComedyPublicRepository.findPublicByIds(
      counts.map((row) => row.contentId),
      where,
    );
    const ranked = rankTrending(rows, countById);
    const start = (page - 1) * limit;
    const items = await this.toHighlights(ranked.slice(start, start + limit), viewerId);
    return { items, totalCount: ranked.length, page, limit };
  }

  private static async toHighlights(
    rows: PublicComedyRow[],
    viewerId: string | null,
  ): Promise<PublicComedyHighlight[]> {
    const liked = viewerId
      ? await ComedyPublicRepository.likedContentIds(
          viewerId,
          rows.map((row) => row.id),
        )
      : new Set<string>();
    return rows.map((row) => {
      const embed = youtubeEmbed(row.platform, row.externalId);
      return {
        id: row.id,
        title: row.title,
        description: row.description,
        category: row.category,
        platform: row.platform,
        normalizedUrl: row.normalizedUrl,
        embedPath: embed.embedPath,
        embedUrl: embed.embedUrl,
        sourceCreatorName: row.sourceCreatorName,
        sourceCreatorUrl: row.sourceCreatorUrl,
        thumbnailUrl: youtubePosterUrl(row.platform, row.externalId),
        likeCount: row.likeCount,
        isFeatured: row.isFeatured,
        publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
        likedByMe: liked.has(row.id),
      };
    });
  }
}
