import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AccountStatus, ComedyContentStatus, Prisma, Role } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import {
  adminComedySubmissionBodySchema,
  comedySubmissionBodySchema,
} from '../../src/schemas/comedy-submission.schema.js';
import { setStorageService } from '../../src/services/storage.service.js';
import { ComedySubmissionService } from '../../src/services/comedy-submission.service.js';
import { CREATOR_BLOCKED_MESSAGE } from '../../src/services/creator-account.service.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../src/utils/response.js';

const CREATOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ADMIN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CATEGORY = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CONTENT = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const URL = 'https://youtu.be/dQw4w9WgXcQ';
const CANONICAL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

const originals = {
  transaction: prisma.$transaction,
  findUnique: prisma.comedyCategory.findUnique,
  findFirst: prisma.comedyContent.findFirst,
  findMany: prisma.comedyContent.findMany,
  count: prisma.comedyContent.count,
  userFindUnique: prisma.user.findUnique,
};

afterEach(() => {
  prisma.$transaction = originals.transaction;
  prisma.comedyCategory.findUnique = originals.findUnique;
  prisma.comedyContent.findFirst = originals.findFirst;
  prisma.comedyContent.findMany = originals.findMany;
  prisma.comedyContent.count = originals.count;
  prisma.user.findUnique = originals.userFindUnique;
  setStorageService(null);
});

function uniqueError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

function category(active = true) {
  return { id: CATEGORY, name: 'Sketches', slug: 'sketches', isActive: active };
}

function body(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Dog sketch',
    description: 'A short sketch.',
    categoryId: CATEGORY,
    sourceUrl: URL,
    ...overrides,
  };
}

function installStore() {
  const urls = new Set<string>();
  const rows = new Map<string, Record<string, unknown>>();
  let tail: Promise<void> = Promise.resolve();
  prisma.comedyCategory.findUnique = (async (args: { where: { id: string } }) => {
    if (args.where.id !== CATEGORY) return null;
    return category(true);
  }) as typeof prisma.comedyCategory.findUnique;

  const tx = {
    comedyContent: {
      create: async (args: { data: Record<string, unknown> }) => {
        if (urls.has(String(args.data.normalizedUrl))) throw uniqueError();
        urls.add(String(args.data.normalizedUrl));
        const row = {
          id: CONTENT,
          rejectionReason: null,
          likeCount: 0,
          isFeatured: false,
          createdAt: new Date('2026-12-09T00:00:00.000Z'),
          updatedAt: new Date('2026-12-09T00:00:00.000Z'),
          category: category(),
          thumbnailObjectKey: args.data.thumbnailObjectKey ?? null,
          ...args.data,
        };
        rows.set(CONTENT, row);
        return row;
      },
      findFirst: async (args: { where: { id: string; submitterId?: string } }) => {
        const row = rows.get(args.where.id);
        if (!row || row.deletedAt) return null;
        if (args.where.submitterId && row.submitterId !== args.where.submitterId) return null;
        return row;
      },
      findUnique: async (args: { where: { id: string } }) => rows.get(args.where.id) ?? null,
      update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        const current = rows.get(args.where.id);
        if (!current) throw new Error('missing');
        if (
          args.data.normalizedUrl &&
          args.data.normalizedUrl !== current.normalizedUrl &&
          urls.has(String(args.data.normalizedUrl))
        ) {
          throw uniqueError();
        }
        const next = {
          ...current,
          ...args.data,
          updatedAt: new Date('2026-12-09T01:00:00.000Z'),
        };
        rows.set(args.where.id, next);
        return next;
      },
    },
    comedyModerationEvent: { create: async () => ({ id: 'event' }) },
  };

  prisma.$transaction = (async (fn: (client: typeof tx) => Promise<unknown>) => {
    const previous = tail;
    let release = () => {};
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn(tx);
    } finally {
      release();
    }
  }) as typeof prisma.$transaction;

  prisma.comedyContent.findFirst = tx.comedyContent.findFirst as typeof prisma.comedyContent.findFirst;
  prisma.comedyContent.findMany = (async (args: { where: { submitterId: string }; skip: number; take: number }) => {
    return [...rows.values()]
      .filter((row) => row.submitterId === args.where.submitterId && !row.deletedAt)
      .slice(args.skip, args.skip + args.take);
  }) as typeof prisma.comedyContent.findMany;
  prisma.comedyContent.count = (async (args: { where: { submitterId: string } }) => {
    return [...rows.values()].filter((row) => row.submitterId === args.where.submitterId).length;
  }) as typeof prisma.comedyContent.count;
  return { rows, urls };
}

describe('Comedy submissions', () => {
  it('rejects creator fields that would publish or feature a highlight', () => {
    assert.equal(comedySubmissionBodySchema.safeParse(body({ status: 'PUBLISHED' })).success, false);
    assert.equal(comedySubmissionBodySchema.safeParse(body({ isFeatured: true })).success, false);
    assert.equal(comedySubmissionBodySchema.safeParse(body({ publish: true })).success, false);
    assert.equal(adminComedySubmissionBodySchema.safeParse(body({ publish: true })).success, true);
    const optionalDescription = { ...body(), description: undefined };
    assert.equal(adminComedySubmissionBodySchema.safeParse(optionalDescription).success, true);
    assert.equal(comedySubmissionBodySchema.safeParse(optionalDescription).success, false);
  });

  it('creates a pending creator submission and an approved unpublished admin submission', async () => {
    installStore();
    const created = await ComedySubmissionService.createAsCreator(CREATOR, body({
      sourceCreatorUrl: 'https://www.youtube.com/@original',
      thumbnailObjectKey: `comedy/${CREATOR}/11111111-1111-4111-8111-111111111111.jpg`,
    }));
    assert.equal(created.status, ComedyContentStatus.PENDING_REVIEW);
    assert.equal(created.submittedByRole, Role.CREATOR);
    assert.equal(created.normalizedUrl, CANONICAL);
    assert.equal(created.isFeatured, false);
    assert.equal(created.publishedAt, null);
    assert.equal(created.hasThumbnail, true);
    assert.equal(JSON.stringify(created).includes('thumbnailObjectKey'), false);

    const admin = await ComedySubmissionService.createAsAdmin(ADMIN, {
      ...body({ sourceUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw' }),
      publish: false,
    });
    assert.equal(admin.status, ComedyContentStatus.APPROVED);
    assert.equal(admin.submittedByRole, Role.ADMIN);
    assert.equal(admin.publishedAt, null);

    const published = await ComedySubmissionService.createAsAdmin(ADMIN, {
      ...body({ sourceUrl: 'https://youtu.be/abcdefghijk' }),
      publish: true,
    });
    assert.equal(published.status, ComedyContentStatus.PUBLISHED);
    assert.ok(published.publishedAt);
  });

  it('rejects invalid URLs, unsupported platforms, bad thumbnails, and bad categories', async () => {
    installStore();
    await assert.rejects(
      () => ComedySubmissionService.createAsCreator(CREATOR, body({ sourceUrl: 'javascript:alert(1)' })),
      ValidationError,
    );
    await assert.rejects(
      () => ComedySubmissionService.createAsCreator(CREATOR, body({ sourceUrl: 'https://vimeo.com/1' })),
      ValidationError,
    );
    await assert.rejects(
      () =>
        ComedySubmissionService.createAsCreator(
          CREATOR,
          body({ thumbnailObjectKey: `comedy/${OTHER}/11111111-1111-4111-8111-111111111111.jpg` }),
        ),
      ValidationError,
    );
    prisma.comedyCategory.findUnique = (async () => null) as typeof prisma.comedyCategory.findUnique;
    await assert.rejects(
      () => ComedySubmissionService.createAsCreator(CREATOR, body()),
      NotFoundError,
    );
    prisma.comedyCategory.findUnique = (async () => category(false)) as typeof prisma.comedyCategory.findUnique;
    await assert.rejects(
      () => ComedySubmissionService.createAsCreator(CREATOR, body()),
      (error: unknown) => error instanceof ValidationError && error.message === 'Category is not available',
    );
  });

  it('turns a duplicate normalized URL into a conflict, including concurrent creates', async () => {
    installStore();
    await ComedySubmissionService.createAsCreator(CREATOR, body());
    await assert.rejects(
      () => ComedySubmissionService.createAsCreator(OTHER, body({ sourceUrl: 'https://www.youtube.com/shorts/dQw4w9WgXcQ/' })),
      ConflictError,
    );
    const raced = await Promise.allSettled([
      ComedySubmissionService.createAsAdmin(ADMIN, body({ sourceUrl: 'https://youtu.be/jNQXAC9IVRw' })),
      ComedySubmissionService.createAsCreator(CREATOR, body({ sourceUrl: 'https://m.youtube.com/watch?v=jNQXAC9IVRw' })),
    ]);
    const fulfilled = raced.filter((result) => result.status === 'fulfilled');
    const rejected = raced.filter((result) => result.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0].status === 'rejected' && rejected[0].reason instanceof ConflictError);
  });

  it('lists only the owner and edits pending work, not approved or foreign rows', async () => {
    const store = installStore();
    await ComedySubmissionService.createAsCreator(CREATOR, body());
    const page = await ComedySubmissionService.listOwn(CREATOR, { page: 1, limit: 20 });
    assert.equal(page.totalCount, 1);
    assert.equal(page.items[0].rejectionReason, null);
    const empty = await ComedySubmissionService.listOwn(OTHER, { page: 1, limit: 20 });
    assert.equal(empty.totalCount, 0);

    const edited = await ComedySubmissionService.updateOwn(CREATOR, CONTENT, { title: 'Updated sketch' });
    assert.equal(edited.title, 'Updated sketch');
    assert.equal(edited.status, ComedyContentStatus.PENDING_REVIEW);

    const row = store.rows.get(CONTENT);
    if (row) row.status = ComedyContentStatus.APPROVED;
    await assert.rejects(
      () => ComedySubmissionService.updateOwn(CREATOR, CONTENT, { title: 'Nope' }),
      ForbiddenError,
    );

    if (row) row.submitterId = OTHER;
    await assert.rejects(
      () => ComedySubmissionService.updateOwn(CREATOR, CONTENT, { title: 'Nope' }),
      NotFoundError,
    );
  });

  it('returns a rejected submission to review and clears the rejection reason', async () => {
    const store = installStore();
    await ComedySubmissionService.createAsCreator(CREATOR, body());
    const row = store.rows.get(CONTENT);
    if (row) {
      row.status = ComedyContentStatus.REJECTED;
      row.rejectionReason = 'Not comedy';
    }
    const edited = await ComedySubmissionService.updateOwn(CREATOR, CONTENT, {
      description: 'Revised sketch.',
    });
    assert.equal(edited.status, ComedyContentStatus.PENDING_REVIEW);
    assert.equal(edited.rejectionReason, null);
  });

  it('presigns a comedy thumbnail for the caller', async () => {
    setStorageService({
      async createPresignedUpload(request) {
        assert.match(request.objectKey, new RegExp(`^comedy/${CREATOR}/`));
        assert.equal(request.contentType, 'image/png');
        return {
          uploadUrl: 'https://uploads.example/put',
          objectKey: request.objectKey,
          headers: { 'Content-Type': 'image/png' },
          expiresInSeconds: 900,
          method: 'PUT' as const,
        };
      },
      async createPresignedDownload() {
        return 'https://uploads.example/get';
      },
    });
    const signed = await ComedySubmissionService.presignThumbnail(CREATOR, 'image/png');
    assert.equal(signed.method, 'PUT');
    assert.match(signed.objectKey, /^comedy\//);
    await assert.rejects(
      () => ComedySubmissionService.presignThumbnail(CREATOR, 'image/gif'),
      ValidationError,
    );
  });

  it('requires the matching role and an active account', async () => {
    installStore();
    prisma.user.findUnique = (async () => ({
      id: CREATOR,
      role: Role.CREATOR,
      accountStatus: AccountStatus.BLOCKED,
    })) as typeof prisma.user.findUnique;
    const app = await buildApp();
    const creatorToken = app.jwt.sign({ id: CREATOR, email: 'c@example.com', role: Role.CREATOR });
    const adminToken = app.jwt.sign({ id: ADMIN, email: 'a@example.com', role: Role.ADMIN });
    const anonymous = await app.inject({
      method: 'POST',
      url: '/api/v1/comedy/submissions',
      payload: body(),
    });
    assert.equal(anonymous.statusCode, 401);

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/comedy/submissions',
      headers: { authorization: `Bearer ${creatorToken}` },
      payload: body(),
    });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().message, CREATOR_BLOCKED_MESSAGE);

    const creatorOnAdmin = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/comedy/highlights',
      headers: { authorization: `Bearer ${creatorToken}` },
      payload: body(),
    });
    assert.equal(creatorOnAdmin.statusCode, 403);

    prisma.user.findUnique = (async () => ({
      id: ADMIN,
      role: Role.ADMIN,
      accountStatus: AccountStatus.ACTIVE,
    })) as typeof prisma.user.findUnique;
    const adminOnCreator = await app.inject({
      method: 'POST',
      url: '/api/v1/comedy/submissions',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: body(),
    });
    assert.equal(adminOnCreator.statusCode, 403);

    const adminCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/comedy/highlights',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: body({ sourceUrl: 'https://www.tiktok.com/@example.user/video/1234567890123456789' }),
    });
    assert.equal(adminCreate.statusCode, 201);
    assert.equal(adminCreate.json().data.status, 'APPROVED');
    assert.equal(adminCreate.json().data.publishedAt, null);
    await app.close();
  });
});
