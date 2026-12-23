import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AccountStatus, ComedyContentStatus, Role } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import { connectMongo, getMongoDb, closeMongo } from '../../src/config/mongodb.js';
import { releaseComedyLikesForDeletedUser } from '../../src/repositories/comedy-like.repository.js';
import { ComedyLikeService } from '../../src/services/comedy-like.service.js';
import { CREATOR_BLOCKED_MESSAGE } from '../../src/services/creator-account.service.js';
import { NotFoundError } from '../../src/utils/response.js';
import type { MongoDoc } from '../../src/utils/mongo-doc.js';

const marker = `comedy-like-${Date.now()}`;

describe('Comedy like and unlike', { concurrency: false }, () => {
  const categoryId = randomUUID();
  const contentId = randomUUID();
  const userId = randomUUID();
  const otherId = randomUUID();
  const blockedId = randomUUID();

  before(async () => {
    process.env.NODE_ENV = 'test';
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
    await db.collection<MongoDoc>('comedy_contents').insertOne({
      _id: contentId,
      title: marker,
      description: 'clip',
      categoryId,
      status: ComedyContentStatus.PUBLISHED,
      deletedAt: null,
      likeCount: 0,
      normalizedUrl: `https://youtube.com/watch?v=${marker}`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    for (const [id, status] of [
      [userId, AccountStatus.ACTIVE],
      [otherId, AccountStatus.ACTIVE],
      [blockedId, AccountStatus.BLOCKED],
    ] as const) {
      await db.collection<MongoDoc>('users').insertOne({
        _id: id,
        email: `${marker}-${id.slice(0, 8)}@example.com`,
        name: marker,
        role: Role.CREATOR,
        accountStatus: status,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
  });

  after(async () => {
    const db = await getMongoDb();
    await db.collection('comedy_likes').deleteMany({ contentId });
    await db.collection('comedy_contents').deleteMany({ _id: contentId });
    await db.collection('comedy_categories').deleteMany({ _id: categoryId });
    await db.collection('users').deleteMany({ name: marker });
    await closeMongo();
  });

  it('likes once, ignores a duplicate, and keeps the count equal to stored likes', async () => {
    const first = await ComedyLikeService.like(contentId, userId);
    const second = await ComedyLikeService.like(contentId, userId);
    const other = await ComedyLikeService.like(contentId, otherId);
    assert.deepEqual(first, { liked: true, likeCount: 1 });
    assert.deepEqual(second, { liked: true, likeCount: 1 });
    assert.deepEqual(other, { liked: true, likeCount: 2 });
  });

  it('unlikes once and does not decrement a repeated unlike', async () => {
    const removed = await ComedyLikeService.unlike(contentId, userId);
    const again = await ComedyLikeService.unlike(contentId, userId);
    assert.equal(removed.liked, false);
    assert.equal(again.likeCount, removed.likeCount);
  });

  it('rejects missing highlights', async () => {
    await assert.rejects(() => ComedyLikeService.like(randomUUID(), userId), NotFoundError);
  });

  it('decrements each highlight once when its liker is deleted', async () => {
    await ComedyLikeService.like(contentId, userId);
    const before = await (await getMongoDb())
      .collection<MongoDoc>('comedy_contents')
      .findOne({ _id: contentId });
    await releaseComedyLikesForDeletedUser(userId);
    await releaseComedyLikesForDeletedUser(userId);
    const afterDelete = await (await getMongoDb())
      .collection<MongoDoc>('comedy_contents')
      .findOne({ _id: contentId });
    assert.equal(Number(afterDelete?.likeCount), Number(before?.likeCount) - 1);
  });

  it('requires an active authenticated user on the HTTP routes', async () => {
    const app = await buildApp();
    const url = `/api/v1/comedy/highlights/${contentId}/like`;
    const anonymous = await app.inject({ method: 'POST', url });
    assert.equal(anonymous.statusCode, 401);
    const blockedToken = app.jwt.sign({
      id: blockedId,
      email: 'blocked@example.com',
      role: Role.CREATOR,
    });
    const blocked = await app.inject({
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${blockedToken}` },
    });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().message, CREATOR_BLOCKED_MESSAGE);
    await app.close();
  });
});
