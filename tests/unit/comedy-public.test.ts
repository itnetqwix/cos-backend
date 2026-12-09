import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ComedyContentStatus, ComedySourcePlatform } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import {
  featuredComedyHighlightsQuerySchema,
  listComedyHighlightsQuerySchema,
} from '../../src/schemas/comedy-public.schema.js';
import { publicComedySelect, publicComedyWhere } from '../../src/repositories/comedy-public.repository.js';
import {
  ComedyPublicService,
  comedyTrendingSince,
  rankTrending,
} from '../../src/services/comedy-public.service.js';
import { NotFoundError } from '../../src/utils/response.js';

const NOW = new Date('2026-12-09T00:00:00.000Z');
const CAT = { id: '11111111-1111-4111-8111-111111111111', name: 'Sketches', slug: 'sketches' };

function row(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Title ${id.slice(0, 4)}`,
    description: 'A public highlight',
    normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    platform: ComedySourcePlatform.YOUTUBE,
    externalId: 'dQw4w9WgXcQ',
    sourceCreatorName: 'Original Creator',
    sourceCreatorUrl: 'https://www.youtube.com/@original',
    likeCount: 1,
    isFeatured: false,
    featuredAt: NOW,
    publishedAt: NOW,
    category: CAT,
    ...overrides,
  };
}

const originals = {
  contentFindMany: prisma.comedyContent.findMany,
  contentCount: prisma.comedyContent.count,
  contentFindFirst: prisma.comedyContent.findFirst,
  likeGroupBy: prisma.comedyLike.groupBy,
  likeFindMany: prisma.comedyLike.findMany,
  categoryFindMany: prisma.comedyCategory.findMany,
};

afterEach(() => {
  prisma.comedyContent.findMany = originals.contentFindMany;
  prisma.comedyContent.count = originals.contentCount;
  prisma.comedyContent.findFirst = originals.contentFindFirst;
  prisma.comedyLike.groupBy = originals.likeGroupBy;
  prisma.comedyLike.findMany = originals.likeFindMany;
  prisma.comedyCategory.findMany = originals.categoryFindMany;
});

describe('Comedy public read API', () => {
  it('keeps the public select free of private fields', () => {
    const keys = Object.keys(publicComedySelect);
    for (const hidden of [
      'thumbnailObjectKey',
      'sourceUrl',
      'rejectionReason',
      'removalReason',
      'submitterId',
      'reviewedById',
      'deletedById',
      'embedPath',
    ]) {
      assert.equal(keys.includes(hidden), false);
    }
    assert.equal(publicComedyWhere.status, ComedyContentStatus.PUBLISHED);
    assert.equal(publicComedyWhere.deletedAt, null);
    assert.equal(publicComedyWhere.category.isActive, true);
  });

  it('rejects invalid pagination, sort, and category query values', () => {
    assert.equal(listComedyHighlightsQuerySchema.safeParse({ sort: 'communityScore' }).success, false);
    assert.equal(listComedyHighlightsQuerySchema.safeParse({ limit: '101' }).success, false);
    assert.equal(listComedyHighlightsQuerySchema.safeParse({ limit: '0' }).success, false);
    assert.equal(listComedyHighlightsQuerySchema.safeParse({ page: '0' }).success, false);
    assert.equal(listComedyHighlightsQuerySchema.safeParse({ category: '../admin' }).success, false);
    assert.equal(listComedyHighlightsQuerySchema.safeParse({ extra: '1' }).success, false);
    assert.equal(featuredComedyHighlightsQuerySchema.safeParse({ limit: '25' }).success, false);
    const parsed = listComedyHighlightsQuerySchema.parse({ page: '2', limit: '100', sort: 'most_liked' });
    assert.equal(parsed.page, 2);
    assert.equal(parsed.limit, 100);
    assert.equal(parsed.sort, 'most_liked');
    assert.equal(listComedyHighlightsQuerySchema.parse({}).limit, 20);
  });

  it('lists only the public filter, with latest and most-liked order and pagination', async () => {
    const calls: Array<Record<string, unknown>> = [];
    prisma.comedyContent.findMany = (async (args: Record<string, unknown>) => {
      calls.push(args);
      return [row('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')];
    }) as typeof prisma.comedyContent.findMany;
    prisma.comedyContent.count = (async () => 45) as typeof prisma.comedyContent.count;
    prisma.comedyLike.findMany = (async () => []) as typeof prisma.comedyLike.findMany;

    const latest = await ComedyPublicService.list(
      { page: 3, limit: 20, sort: 'latest', category: 'sketches', q: 'dog' },
      null,
      NOW,
    );
    assert.equal(latest.totalCount, 45);
    assert.equal(latest.items.length, 1);
    assert.equal(latest.items[0].likedByMe, false);
    assert.equal(
      latest.items[0].thumbnailUrl,
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );
    const latestArgs = calls[0] as {
      where: { status: string; deletedAt: null; category: { slug: string; isActive: boolean }; title: { contains: string } };
      orderBy: unknown;
      skip: number;
      take: number;
      select: object;
    };
    assert.equal(latestArgs.where.status, ComedyContentStatus.PUBLISHED);
    assert.equal(latestArgs.where.deletedAt, null);
    assert.equal(latestArgs.where.category.isActive, true);
    assert.equal(latestArgs.where.category.slug, 'sketches');
    assert.equal(latestArgs.where.title.contains, 'dog');
    assert.deepEqual(latestArgs.orderBy, [{ publishedAt: 'desc' }, { id: 'asc' }]);
    assert.equal(latestArgs.skip, 40);
    assert.equal(latestArgs.take, 20);
    assert.equal('thumbnailObjectKey' in latestArgs.select, false);

    await ComedyPublicService.list({ page: 1, limit: 20, sort: 'most_liked' }, null, NOW);
    const likedArgs = calls[1] as { orderBy: unknown };
    assert.deepEqual(likedArgs.orderBy, [
      { likeCount: 'desc' },
      { publishedAt: 'desc' },
      { id: 'asc' },
    ]);
  });

  it('returns an empty page when nothing is public', async () => {
    prisma.comedyContent.findMany = (async () => []) as typeof prisma.comedyContent.findMany;
    prisma.comedyContent.count = (async () => 0) as typeof prisma.comedyContent.count;
    const result = await ComedyPublicService.list({ page: 1, limit: 20, sort: 'latest' }, null, NOW);
    assert.deepEqual(result.items, []);
    assert.equal(result.totalCount, 0);
  });

  it('orders featured published rows by featuredAt and hides other states in the same filter', async () => {
    let where: { isFeatured?: boolean; status?: string; deletedAt?: null } = {};
    prisma.comedyContent.findMany = (async (args: { where: typeof where; orderBy: unknown; take: number }) => {
      where = args.where;
      assert.deepEqual(args.orderBy, [{ featuredAt: 'desc' }, { id: 'asc' }]);
      assert.equal(args.take, 8);
      return [];
    }) as typeof prisma.comedyContent.findMany;
    const result = await ComedyPublicService.featured(8, null);
    assert.deepEqual(result.items, []);
    assert.equal(where.isFeatured, true);
    assert.equal(where.status, ComedyContentStatus.PUBLISHED);
    assert.equal(where.deletedAt, null);
  });

  it('counts a 7-day UTC trending window and breaks ties deterministically', async () => {
    assert.equal(comedyTrendingSince(NOW).toISOString(), '2026-12-02T00:00:00.000Z');
    const older = row('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', {
      likeCount: 50,
      publishedAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    const newer = row('cccccccc-cccc-4ccc-8ccc-cccccccccccc', {
      likeCount: 1,
      publishedAt: new Date('2026-12-08T00:00:00.000Z'),
    });
    const tiedLow = row('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
      likeCount: 3,
      publishedAt: new Date('2026-12-08T00:00:00.000Z'),
    });
    const tiedHigh = row('dddddddd-dddd-4ddd-8ddd-dddddddddddd', {
      likeCount: 9,
      publishedAt: new Date('2026-12-07T00:00:00.000Z'),
    });
    const ranked = rankTrending([older, newer, tiedLow, tiedHigh], new Map([
      [older.id, 2],
      [newer.id, 4],
      [tiedLow.id, 2],
      [tiedHigh.id, 2],
    ]));
    assert.deepEqual(ranked.map((item) => item.id), [newer.id, older.id, tiedHigh.id, tiedLow.id]);
    assert.deepEqual(rankTrending([older], new Map()), []);

    let likeWhere: { createdAt?: { gte?: Date }; content?: { status?: string; deletedAt?: null } } = {};
    prisma.comedyLike.groupBy = (async (args: { where: typeof likeWhere }) => {
      likeWhere = args.where;
      return [{ contentId: newer.id, _count: { _all: 4 } }];
    }) as typeof prisma.comedyLike.groupBy;
    prisma.comedyContent.findMany = (async () => [newer]) as typeof prisma.comedyContent.findMany;
    prisma.comedyLike.findMany = (async () => []) as typeof prisma.comedyLike.findMany;
    const result = await ComedyPublicService.list(
      { page: 1, limit: 20, sort: 'trending' },
      null,
      NOW,
    );
    assert.equal(likeWhere.createdAt?.gte?.toISOString(), '2026-12-02T00:00:00.000Z');
    assert.equal(likeWhere.content?.status, ComedyContentStatus.PUBLISHED);
    assert.equal(likeWhere.content?.deletedAt, null);
    assert.equal(result.totalCount, 1);
    assert.equal(result.items[0].id, newer.id);
    assert.equal(result.items[0].embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });

  it('lists active categories with public content counts', async () => {
    prisma.comedyCategory.findMany = (async (args: { where: { isActive: boolean } }) => {
      assert.equal(args.where.isActive, true);
      return [
        {
          id: CAT.id,
          name: CAT.name,
          slug: CAT.slug,
          description: null,
          sortOrder: 1,
          _count: { content: 3 },
        },
      ];
    }) as typeof prisma.comedyCategory.findMany;
    const result = await ComedyPublicService.categories();
    assert.deepEqual(result.items, [
      { id: CAT.id, name: CAT.name, slug: CAT.slug, description: null, sortOrder: 1, publishedCount: 3 },
    ]);
  });

  it('returns a public detail and hides unpublished rows', async () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    prisma.comedyContent.findFirst = (async (args: { where: { id: string; status: string; deletedAt: null } }) => {
      assert.equal(args.where.id, id);
      assert.equal(args.where.status, ComedyContentStatus.PUBLISHED);
      assert.equal(args.where.deletedAt, null);
      return row(id, { platform: ComedySourcePlatform.TIKTOK, externalId: '1234567890123456789' });
    }) as typeof prisma.comedyContent.findFirst;
    prisma.comedyLike.findMany = (async () => [{ contentId: id }]) as typeof prisma.comedyLike.findMany;
    const item = await ComedyPublicService.detail(id, 'user-1');
    assert.equal(item.likedByMe, true);
    assert.equal(item.embedUrl, null);
    assert.equal(item.embedPath, null);
    assert.equal(item.thumbnailUrl, null);
    const json = JSON.stringify(item);
    for (const hidden of ['thumbnailObjectKey', 'rejectionReason', 'submitterId', 'sourceUrl', 'removalReason']) {
      assert.equal(json.includes(hidden), false);
    }

    prisma.comedyContent.findFirst = (async () => null) as typeof prisma.comedyContent.findFirst;
    await assert.rejects(() => ComedyPublicService.detail(id, null), NotFoundError);
  });

  it('serves the public list to an anonymous caller and rejects a bad token', async () => {
    prisma.comedyContent.findMany = (async () => []) as typeof prisma.comedyContent.findMany;
    prisma.comedyContent.count = (async () => 0) as typeof prisma.comedyContent.count;
    const app = await buildApp();
    const ok = await app.inject({ method: 'GET', url: '/api/v1/comedy/highlights' });
    assert.equal(ok.statusCode, 200);
    const body = ok.json() as { success: boolean; data: { items: unknown[]; pagination: { limit: number } }; errors: null };
    assert.equal(body.success, true);
    assert.deepEqual(body.data.items, []);
    assert.equal(body.data.pagination.limit, 20);
    assert.equal(body.errors, null);

    const invalid = await app.inject({
      method: 'GET',
      url: '/api/v1/comedy/highlights?sort=title',
    });
    assert.equal(invalid.statusCode, 400);
    const badToken = await app.inject({
      method: 'GET',
      url: '/api/v1/comedy/highlights',
      headers: { authorization: 'Bearer not-a-jwt' },
    });
    assert.equal(badToken.statusCode, 401);
    await app.close();
  });
});
