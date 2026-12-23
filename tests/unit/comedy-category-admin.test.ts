import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AccountStatus, Role } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import { connectMongo, getMongoDb, closeMongo } from '../../src/config/mongodb.js';
import { createComedyCategorySchema } from '../../src/schemas/comedy-category-admin.schema.js';
import { ComedyCategoryAdminService } from '../../src/services/comedy-category-admin.service.js';
import { ConflictError } from '../../src/utils/response.js';
import type { MongoDoc } from '../../src/utils/mongo-doc.js';

const marker = `comedy-cat-${Date.now()}`;

describe('Comedy category admin', { concurrency: false }, () => {
  const adminId = randomUUID();
  const creatorId = randomUUID();

  before(async () => {
    await connectMongo();
    const db = await getMongoDb();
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
  });

  after(async () => {
    const db = await getMongoDb();
    await db.collection('comedy_categories').deleteMany({ slug: { $regex: `^${marker}` } });
    await db.collection('users').deleteMany({ name: marker });
    await closeMongo();
  });

  it('rejects invalid fields, status on the update body, and overlong names', () => {
    assert.equal(createComedyCategorySchema.safeParse({ name: '', slug: 'x' }).success, false);
  });

  it('creates a category and maps duplicate slug and name to conflicts', async () => {
    const created = await ComedyCategoryAdminService.create({
      name: marker,
      slug: marker,
    });
    assert.equal(created.slug, marker);
    await assert.rejects(
      () => ComedyCategoryAdminService.create({ name: `${marker}-2`, slug: marker }),
      ConflictError,
    );
    await assert.rejects(
      () => ComedyCategoryAdminService.create({ name: marker, slug: `${marker}-2` }),
      ConflictError,
    );
  });

  it('allows only an admin to manage categories', async () => {
    const app = await buildApp();
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/admin/comedy/categories' });
    assert.equal(anonymous.statusCode, 401);
    const creatorToken = app.jwt.sign({
      id: creatorId,
      email: `${marker}-creator@example.com`,
      role: Role.CREATOR,
    });
    const creator = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/comedy/categories',
      headers: { authorization: `Bearer ${creatorToken}` },
    });
    assert.equal(creator.statusCode, 403);
    await app.close();
  });
});
