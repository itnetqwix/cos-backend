import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AccountStatus, ComedyContentStatus, Role } from '@prisma/client';
import { connectMongo, getMongoDb, closeMongo } from '../../src/config/mongodb.js';
import { comedySubmissionBodySchema } from '../../src/schemas/comedy-submission.schema.js';
import { ComedySubmissionService } from '../../src/services/comedy-submission.service.js';
import { ConflictError } from '../../src/utils/response.js';
import type { MongoDoc } from '../../src/utils/mongo-doc.js';

const marker = `comedy-sub-${Date.now()}`;

describe('Comedy submissions', { concurrency: false }, () => {
  const categoryId = randomUUID();
  const creatorId = randomUUID();
  const adminId = randomUUID();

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
        _id: creatorId,
        email: `${marker}-creator@example.com`,
        name: marker,
        role: Role.CREATOR,
        accountStatus: AccountStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        _id: adminId,
        email: `${marker}-admin@example.com`,
        name: marker,
        role: Role.ADMIN,
        accountStatus: AccountStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
  });

  after(async () => {
    const db = await getMongoDb();
    await db.collection('comedy_contents').deleteMany({ title: { $regex: `^${marker}` } });
    await db.collection('comedy_moderation_events').deleteMany({ actorId: { $in: [creatorId, adminId] } });
    await db.collection('comedy_categories').deleteMany({ _id: categoryId });
    await db.collection('users').deleteMany({ name: marker });
    await closeMongo();
  });

  it('rejects creator fields that would publish or feature a highlight', () => {
    assert.equal(
      comedySubmissionBodySchema.safeParse({
        title: 'Dog sketch',
        description: 'A short sketch.',
        categoryId,
        sourceUrl: 'https://youtu.be/dQw4w9WgXcQ',
        status: 'PUBLISHED',
      }).success,
      false,
    );
  });

  it('creates a pending creator submission and an approved unpublished admin submission', async () => {
    const creator = await ComedySubmissionService.createAsCreator(creatorId, {
      title: `${marker}-creator`,
      description: 'A short sketch.',
      categoryId,
      sourceUrl: 'https://youtu.be/dQw4w9WgXcQ',
    });
    assert.equal(creator.status, ComedyContentStatus.PENDING_REVIEW);
    const admin = await ComedySubmissionService.createAsAdmin(adminId, {
      title: `${marker}-admin`,
      description: 'A short sketch.',
      categoryId,
      sourceUrl: 'https://youtu.be/oHg5SJYRHA0',
    });
    assert.equal(admin.status, ComedyContentStatus.APPROVED);
  });

  it('turns a duplicate normalized URL into a conflict', async () => {
    await assert.rejects(
      () =>
        ComedySubmissionService.createAsCreator(creatorId, {
          title: `${marker}-dup`,
          description: 'A short sketch.',
          categoryId,
          sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        }),
      ConflictError,
    );
  });
});
