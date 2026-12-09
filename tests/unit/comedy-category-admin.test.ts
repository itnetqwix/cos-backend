import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma, Role } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { publicComedyWhere } from '../../src/repositories/comedy-public.repository.js';
import { ComedySubmissionRepository } from '../../src/repositories/comedy-submission.repository.js';
import {
  createComedyCategorySchema,
  updateComedyCategorySchema,
} from '../../src/schemas/comedy-category-admin.schema.js';
import { ComedyCategoryAdminService } from '../../src/services/comedy-category-admin.service.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/utils/response.js';

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CREATOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CATEGORY = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const originals = {
  findMany: prisma.comedyCategory.findMany,
  count: prisma.comedyCategory.count,
  findFirst: prisma.comedyCategory.findFirst,
  findUnique: prisma.comedyCategory.findUnique,
  create: prisma.comedyCategory.create,
  update: prisma.comedyCategory.update,
  groupBy: prisma.comedyContent.groupBy,
  contentUpdate: prisma.comedyContent.update,
};

afterEach(() => {
  prisma.comedyCategory.findMany = originals.findMany;
  prisma.comedyCategory.count = originals.count;
  prisma.comedyCategory.findFirst = originals.findFirst;
  prisma.comedyCategory.findUnique = originals.findUnique;
  prisma.comedyCategory.create = originals.create;
  prisma.comedyCategory.update = originals.update;
  prisma.comedyContent.groupBy = originals.groupBy;
  prisma.comedyContent.update = originals.contentUpdate;
});

function uniqueError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

function stored(overrides: Record<string, unknown> = {}) {
  return {
    id: CATEGORY,
    name: 'Sketches',
    slug: 'sketches',
    description: null,
    sortOrder: 0,
    isActive: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('Comedy admin categories', () => {
  it('rejects invalid fields, status on the update body, and overlong names', () => {
    assert.equal(createComedyCategorySchema.safeParse({ name: 'Sketches' }).success, false);
    assert.equal(
      createComedyCategorySchema.safeParse({ name: 'Sketches', slug: 'Sketches' }).success,
      false,
    );
    assert.equal(
      createComedyCategorySchema.safeParse({ name: 'x'.repeat(81), slug: 'sketches' }).success,
      false,
    );
    assert.equal(
      updateComedyCategorySchema.safeParse({ isActive: false }).success,
      false,
    );
    assert.equal(publicComedyWhere.category.isActive, true);
  });

  it('lists active and inactive categories with content counts', async () => {
    prisma.comedyCategory.findMany = (async () => [
      { ...stored(), _count: { content: 2 } },
      { ...stored({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Old', slug: 'old', isActive: false }), _count: { content: 1 } },
    ]) as typeof prisma.comedyCategory.findMany;
    prisma.comedyCategory.count = (async () => 2) as typeof prisma.comedyCategory.count;
    prisma.comedyContent.groupBy = (async (args: { where: { category: { isActive: boolean } } }) => {
      assert.equal(args.where.category.isActive, true);
      return [{ categoryId: CATEGORY, _count: { _all: 1 } }];
    }) as typeof prisma.comedyContent.groupBy;
    const page = await ComedyCategoryAdminService.list({ page: 1, limit: 20 });
    assert.equal(page.totalCount, 2);
    assert.equal(page.items[0].publishedCount, 1);
    assert.equal(page.items[1].isActive, false);
    assert.equal(page.items[1].contentCount, 1);
  });

  it('creates a category and maps duplicate slug and name to conflicts', async () => {
    prisma.comedyCategory.findFirst = (async () => null) as typeof prisma.comedyCategory.findFirst;
    prisma.comedyCategory.create = (async (args: { data: { slug: string } }) => {
      if (args.data.slug === 'sketches') throw uniqueError();
      return stored({ slug: args.data.slug, name: 'Fresh' });
    }) as typeof prisma.comedyCategory.create;
    const created = await ComedyCategoryAdminService.create({ name: 'Fresh', slug: 'fresh' });
    assert.equal(created.slug, 'fresh');
    assert.equal(created.isActive, true);
    await assert.rejects(
      () => ComedyCategoryAdminService.create({ name: 'Other', slug: 'sketches' }),
      (error: unknown) => error instanceof ConflictError && error.message.includes('slug'),
    );
    prisma.comedyCategory.findFirst = (async () => ({ id: CATEGORY })) as typeof prisma.comedyCategory.findFirst;
    await assert.rejects(
      () => ComedyCategoryAdminService.create({ name: 'sketches', slug: 'new-slug' }),
      (error: unknown) => error instanceof ConflictError && error.message.includes('name'),
    );
  });

  it('updates fields and activates or deactivates without unlinking content', async () => {
    const content = { id: 'content-1', categoryId: CATEGORY };
    let category = stored();
    prisma.comedyCategory.findUnique = (async () => ({
      id: CATEGORY,
      _count: { content: 1 },
    })) as typeof prisma.comedyCategory.findUnique;
    prisma.comedyCategory.findFirst = (async () => null) as typeof prisma.comedyCategory.findFirst;
    prisma.comedyCategory.update = (async (args: { data: Record<string, unknown> }) => {
      assert.equal('categoryId' in args.data, false);
      category = { ...category, ...args.data, updatedAt: new Date('2026-12-09T00:00:00.000Z') };
      return category;
    }) as typeof prisma.comedyCategory.update;
    prisma.comedyContent.update = (async () => {
      throw new Error('content must stay linked');
    }) as typeof prisma.comedyContent.update;

    const renamed = await ComedyCategoryAdminService.update(CATEGORY, { name: 'New sketches', slug: 'new-sketches' });
    assert.equal(renamed.slug, 'new-sketches');
    assert.equal(content.categoryId, CATEGORY);
    const inactive = await ComedyCategoryAdminService.setStatus(CATEGORY, false);
    assert.equal(inactive.isActive, false);
    assert.equal(inactive.contentCount, 1);
    assert.equal(content.categoryId, CATEGORY);
    const active = await ComedyCategoryAdminService.setStatus(CATEGORY, true);
    assert.equal(active.isActive, true);
  });

  it('rejects a missing category and an inactive category on submission', async () => {
    prisma.comedyCategory.findUnique = (async () => null) as typeof prisma.comedyCategory.findUnique;
    await assert.rejects(() => ComedyCategoryAdminService.update(CATEGORY, { name: 'Nope' }), NotFoundError);
    prisma.comedyCategory.findUnique = (async () => ({ isActive: false })) as typeof prisma.comedyCategory.findUnique;
    await assert.rejects(
      () => ComedySubmissionRepository.assertCategory(CATEGORY),
      (error: unknown) => error instanceof ValidationError && error.message === 'Category is not available',
    );
  });

  it('allows only an admin to manage categories', async () => {
    prisma.comedyCategory.findMany = (async () => []) as typeof prisma.comedyCategory.findMany;
    prisma.comedyCategory.count = (async () => 0) as typeof prisma.comedyCategory.count;
    prisma.comedyContent.groupBy = (async () => []) as typeof prisma.comedyContent.groupBy;
    const app = await buildApp();
    const url = '/api/v1/admin/comedy/categories';
    assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
    const creator = app.jwt.sign({ id: CREATOR, email: 'c@example.com', role: Role.CREATOR });
    assert.equal(
      (await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${creator}` } })).statusCode,
      403,
    );
    const admin = app.jwt.sign({ id: ADMIN, email: 'a@example.com', role: Role.ADMIN });
    const listed = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${admin}` } });
    assert.equal(listed.statusCode, 200);
    assert.deepEqual(listed.json().data.items, []);
    await app.close();
  });
});
