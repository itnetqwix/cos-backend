import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AccountStatus, ComedyContentStatus, Role } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import { connectMongo, getMongoDb, closeMongo } from '../../src/config/mongodb.js';
import { rejectComedyHighlightSchema } from '../../src/schemas/comedy-moderation.schema.js';
import { ComedyModerationService } from '../../src/services/comedy-moderation.service.js';
import type { MongoDoc } from '../../src/utils/mongo-doc.js';

const marker = `comedy-mod-${Date.now()}`;

describe('Comedy moderation', { concurrency: false }, () => {
  const categoryId = randomUUID();
  const contentId = randomUUID();
  const adminId = randomUUID();
  const creatorId = randomUUID();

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
    await db.collection<MongoDoc>('users').insertMany([
      {
        _id: adminId,
        email: `${marker}-admin@example.com`,
        name: marker,
        role: Role.ADMIN,
        accountStatus: AccountStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        _id: creatorId,
        email: `${marker}-creator@example.com`,
        name: marker,
        role: Role.CREATOR,
        accountStatus: AccountStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    await db.collection<MongoDoc>('comedy_contents').insertOne({
      _id: contentId,
      title: marker,
      description: 'clip',
      categoryId,
      submitterId: creatorId,
      submittedByRole: Role.CREATOR,
      status: ComedyContentStatus.PENDING_REVIEW,
      deletedAt: null,
      likeCount: 0,
      platform: 'YOUTUBE',
      externalId: 'dQw4w9WgXcQ',
      normalizedUrl: `https://youtube.com/watch?v=${marker}`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  after(async () => {
    const db = await getMongoDb();
    await db.collection('comedy_moderation_events').deleteMany({ contentId });
    await db.collection('comedy_contents').deleteMany({ _id: contentId });
    await db.collection('comedy_categories').deleteMany({ _id: categoryId });
    await db.collection('users').deleteMany({ name: marker });
    await closeMongo();
  });

  it('requires a rejection reason and rejects a status field on approve', () => {
    assert.equal(rejectComedyHighlightSchema.safeParse({}).success, false);
    assert.equal(rejectComedyHighlightSchema.safeParse({ reason: 'No', status: 'REJECTED' }).success, false);
  });

  it('approves without publishing, then publishes and unpublishes', async () => {
    const approved = await ComedyModerationService.approve(contentId, adminId);
    assert.equal(approved.status, ComedyContentStatus.APPROVED);
    const published = await ComedyModerationService.publish(contentId, adminId);
    assert.equal(published.status, ComedyContentStatus.PUBLISHED);
    const unpublished = await ComedyModerationService.unpublish(contentId, adminId);
    assert.equal(unpublished.status, ComedyContentStatus.UNPUBLISHED);
  });

  it('allows only an admin token to open the queue', async () => {
    const app = await buildApp();
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/admin/comedy/highlights/queue' });
    assert.equal(anonymous.statusCode, 401);
    const creatorToken = app.jwt.sign({
      id: creatorId,
      email: `${marker}-creator@example.com`,
      role: Role.CREATOR,
    });
    const creator = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/comedy/highlights/queue',
      headers: { authorization: `Bearer ${creatorToken}` },
    });
    assert.equal(creator.statusCode, 403);
    await app.close();
  });
});
