import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ComedyContentStatus } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import { connectMongo, getMongoDb, closeMongo } from '../../src/config/mongodb.js';
import {
  featuredComedyHighlightsQuerySchema,
  listComedyHighlightsQuerySchema,
} from '../../src/schemas/comedy-public.schema.js';
import { publicComedyWhere } from '../../src/repositories/comedy-public.repository.js';
import {
  ComedyPublicService,
  comedyTrendingSince,
  rankTrending,
} from '../../src/services/comedy-public.service.js';
import { NotFoundError } from '../../src/utils/response.js';
import type { MongoDoc } from '../../src/utils/mongo-doc.js';

const marker = `comedy-public-${Date.now()}`;

describe('Comedy public read API', { concurrency: false }, () => {
  const categoryId = randomUUID();
  const publishedId = randomUUID();
  const pendingId = randomUUID();

  before(async () => {
    await connectMongo();
    const db = await getMongoDb();
    await db.collection<MongoDoc>('comedy_categories').insertOne({
      _id: categoryId,
      name: marker,
      slug: marker,
      isActive: true,
      sortOrder: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const base = {
      description: 'clip',
      categoryId,
      deletedAt: null,
      likeCount: 2,
      platform: 'YOUTUBE',
      externalId: 'dQw4w9WgXcQ',
      publishedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await db.collection<MongoDoc>('comedy_contents').insertMany([
      {
        _id: publishedId,
        ...base,
        title: `${marker}-published`,
        status: ComedyContentStatus.PUBLISHED,
        normalizedUrl: `https://youtube.com/watch?v=${marker}-pub`,
        isFeatured: true,
        featuredAt: new Date(),
      },
      {
        _id: pendingId,
        ...base,
        title: `${marker}-pending`,
        status: ComedyContentStatus.PENDING_REVIEW,
        normalizedUrl: `https://youtube.com/watch?v=${marker}-pend`,
        isFeatured: false,
      },
    ]);
  });

  after(async () => {
    const db = await getMongoDb();
    await db.collection('comedy_contents').deleteMany({ _id: { $in: [publishedId, pendingId] } });
    await db.collection('comedy_categories').deleteMany({ _id: categoryId });
    await closeMongo();
  });

  it('keeps the public filter on published active rows', () => {
    assert.equal(publicComedyWhere.status, ComedyContentStatus.PUBLISHED);
    assert.equal(publicComedyWhere.deletedAt, null);
    assert.equal(publicComedyWhere.category.isActive, true);
  });

  it('rejects invalid pagination, sort, and category query values', () => {
    assert.equal(listComedyHighlightsQuerySchema.safeParse({ sort: 'communityScore' }).success, false);
    assert.equal(featuredComedyHighlightsQuerySchema.safeParse({ limit: 0 }).success, false);
  });

  it('lists only published highlights', async () => {
    const page = await ComedyPublicService.list(
      { page: 1, limit: 20, sort: 'latest', category: marker },
      null,
    );
    assert.equal(page.items.some((item) => item.id === publishedId), true);
    assert.equal(page.items.some((item) => item.id === pendingId), false);
  });

  it('returns a public detail and hides unpublished rows', async () => {
    const detail = await ComedyPublicService.detail(publishedId, null);
    assert.equal(detail.id, publishedId);
    await assert.rejects(() => ComedyPublicService.detail(pendingId, null), NotFoundError);
  });

  it('ranks trending rows deterministically', () => {
    const since = comedyTrendingSince(new Date('2026-12-09T00:00:00.000Z'));
    assert.equal(since.toISOString(), '2026-12-02T00:00:00.000Z');
    const ranked = rankTrending(
      [
        { id: 'b', likeCount: 1, publishedAt: new Date('2026-12-01T00:00:00.000Z') },
        { id: 'a', likeCount: 1, publishedAt: new Date('2026-12-01T00:00:00.000Z') },
      ],
      new Map([
        ['a', 2],
        ['b', 2],
      ]),
    );
    assert.deepEqual(
      ranked.map((row) => row.id),
      ['a', 'b'],
    );
  });

  it('serves the public list to an anonymous caller and rejects a bad token', async () => {
    const app = await buildApp();
    const ok = await app.inject({ method: 'GET', url: '/api/v1/comedy/highlights' });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().success, true);
    const bad = await app.inject({
      method: 'GET',
      url: '/api/v1/comedy/highlights',
      headers: { authorization: 'Bearer nope' },
    });
    assert.equal(bad.statusCode, 401);
    await app.close();
  });
});
