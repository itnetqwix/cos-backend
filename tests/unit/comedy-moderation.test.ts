import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ComedyContentStatus, Role } from '@prisma/client';
import { publicComedyWhere } from '../../src/repositories/comedy-public.repository.js';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { rejectComedyHighlightSchema } from '../../src/schemas/comedy-moderation.schema.js';
import { ComedyModerationService } from '../../src/services/comedy-moderation.service.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/utils/response.js';

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CREATOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CONTENT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const originals = {
  transaction: prisma.$transaction,
  findMany: prisma.comedyContent.findMany,
  count: prisma.comedyContent.count,
  findUnique: prisma.comedyContent.findUnique,
  events: prisma.comedyModerationEvent.findMany,
  eventCount: prisma.comedyModerationEvent.count,
};

afterEach(() => {
  prisma.$transaction = originals.transaction;
  prisma.comedyContent.findMany = originals.findMany;
  prisma.comedyContent.count = originals.count;
  prisma.comedyContent.findUnique = originals.findUnique;
  prisma.comedyModerationEvent.findMany = originals.events;
  prisma.comedyModerationEvent.count = originals.eventCount;
});

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: CONTENT,
    title: 'Sketch',
    description: 'A sketch',
    status: ComedyContentStatus.PENDING_REVIEW,
    platform: 'YOUTUBE',
    externalId: 'dQw4w9WgXcQ',
    normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    thumbnailObjectKey: `comedy/${CREATOR}/11111111-1111-4111-8111-111111111111.jpg`,
    rejectionReason: null,
    publishedAt: null as Date | null,
    unpublishedAt: null as Date | null,
    isFeatured: false,
    featuredAt: null as Date | null,
    reviewedAt: null as Date | null,
    deletedAt: null as Date | null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    category: { id: 'cat', name: 'Sketches', slug: 'sketches', isActive: true },
    submitter: { id: CREATOR, name: 'Ada', role: Role.CREATOR },
    ...overrides,
  };
}

function install(initial = row(), options?: { failEvent?: boolean }) {
  let current = structuredClone(initial);
  const events: Array<Record<string, unknown>> = [];
  let tail: Promise<void> = Promise.resolve();

  prisma.$transaction = (async (fn: (tx: unknown) => Promise<unknown>) => {
    const previous = tail;
    let release = () => {};
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    const draft = structuredClone(current);
    const draftEvents = [...events];
    const tx = {
      $queryRaw: async () => [{ id: CONTENT }],
      comedyContent: {
        findUnique: async (args?: { where?: { id?: string } }) => {
          if (args?.where?.id && args.where.id !== CONTENT) return null;
          return structuredClone(draft);
        },
        update: async (args: { data: Record<string, unknown> }) => {
          Object.assign(draft, args.data);
          return structuredClone(draft);
        },
      },
      comedyModerationEvent: {
        create: async (args: { data: Record<string, unknown> }) => {
          if (options?.failEvent) throw new Error('event insert failed');
          draftEvents.push(args.data);
          return { id: 'event' };
        },
      },
    };
    try {
      const result = await fn(tx);
      current = draft;
      events.splice(0, events.length, ...draftEvents);
      return result;
    } finally {
      release();
    }
  }) as typeof prisma.$transaction;

  function matches(where: {
    status?: string;
    deletedAt?: null;
    category?: { slug?: string };
    title?: { contains?: string };
  }) {
    if (where.deletedAt === null && current.deletedAt) return false;
    if (current.deletedAt) return false;
    if (where.status && current.status !== where.status) return false;
    if (where.category?.slug && current.category.slug !== where.category.slug) return false;
    if (where.title?.contains && !current.title.toLowerCase().includes(where.title.contains.toLowerCase())) {
      return false;
    }
    return true;
  }
  prisma.comedyContent.findMany = (async (args: { skip?: number; take?: number; where: Parameters<typeof matches>[0] }) => {
    const visible = matches(args.where) ? [current] : [];
    const skip = args.skip ?? 0;
    const take = args.take ?? visible.length;
    return visible.slice(skip, skip + take);
  }) as typeof prisma.comedyContent.findMany;
  prisma.comedyContent.count = (async (args: { where: Parameters<typeof matches>[0] & { deletedAt: null } }) => {
    assert.equal(args.where.deletedAt, null);
    return matches(args.where) ? 1 : 0;
  }) as typeof prisma.comedyContent.count;
  prisma.comedyContent.findUnique = (async (args?: { where?: { id?: string } }) => {
    if (args?.where?.id && args.where.id !== current.id) return null;
    return structuredClone(current);
  }) as typeof prisma.comedyContent.findUnique;
  prisma.comedyModerationEvent.findMany = (async () =>
    events.map((event, index) => ({
      id: `event-${index}`,
      ...event,
      createdAt: new Date('2026-12-09T00:00:00.000Z'),
      actor: { id: ADMIN, name: 'Admin' },
    }))) as typeof prisma.comedyModerationEvent.findMany;
  prisma.comedyModerationEvent.count = (async () => events.length) as typeof prisma.comedyModerationEvent.count;
  return {
    read: () => current,
    events: () => events,
  };
}

describe('Comedy admin moderation', () => {
  it('requires a rejection reason and rejects a status field on approve', () => {
    assert.equal(rejectComedyHighlightSchema.safeParse({}).success, false);
    assert.equal(rejectComedyHighlightSchema.safeParse({ reason: '   ' }).success, false);
    assert.equal(rejectComedyHighlightSchema.safeParse({ reason: 'Not comedy', status: 'PUBLISHED' }).success, false);
  });

  it('lists the pending queue without object keys and paginates', async () => {
    install();
    const page = await ComedyModerationService.queue({ page: 1, limit: 20 });
    assert.equal(page.totalCount, 1);
    assert.equal(page.items[0].hasThumbnail, true);
    assert.equal(page.items[0].submitter.name, 'Ada');
    assert.equal(page.items[0].embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    assert.equal(page.items[0].normalizedUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(JSON.stringify(page.items[0]).includes('thumbnailObjectKey'), false);
    const review = await ComedyModerationService.review(CONTENT);
    assert.equal(review.embedUrl, page.items[0].embedUrl);
    assert.equal(JSON.stringify(review).includes('thumbnailObjectKey'), false);
    const empty = await ComedyModerationService.queue({ page: 2, limit: 20 });
    assert.deepEqual(empty.items, []);
  });

  it('approves without publishing, rejects with a reason, and records events', async () => {
    const store = install();
    const approved = await ComedyModerationService.approve(CONTENT, ADMIN, 'Looks good');
    assert.equal(approved.status, ComedyContentStatus.APPROVED);
    assert.equal(approved.publishedAt, null);
    assert.equal(approved.isFeatured, false);
    assert.equal(store.events()[0].action, 'APPROVE');
    assert.equal(store.events()[0].actorId, ADMIN);

    await assert.rejects(() => ComedyModerationService.approve(CONTENT, ADMIN), ConflictError);
    await ComedyModerationService.reject(CONTENT, ADMIN, 'Not comedy').catch(() => undefined);
    store.read().status = ComedyContentStatus.PENDING_REVIEW;
    const rejected = await ComedyModerationService.reject(CONTENT, ADMIN, 'Not comedy');
    assert.equal(rejected.status, ComedyContentStatus.REJECTED);
    assert.equal(rejected.rejectionReason, 'Not comedy');
    assert.equal(rejected.publishedAt, null);
  });

  it('publishes only approved or unpublished rows and unpublish clears featured', async () => {
    const store = install(row({ status: ComedyContentStatus.PENDING_REVIEW }));
    await assert.rejects(() => ComedyModerationService.publish(CONTENT, ADMIN), ConflictError);
    store.read().status = ComedyContentStatus.APPROVED;
    const published = await ComedyModerationService.publish(CONTENT, ADMIN);
    assert.equal(published.status, ComedyContentStatus.PUBLISHED);
    assert.ok(published.publishedAt);
    const firstPublishedAt = store.read().publishedAt;
    store.read().status = ComedyContentStatus.UNPUBLISHED;
    const again = await ComedyModerationService.publish(CONTENT, ADMIN);
    assert.equal(again.publishedAt, firstPublishedAt?.toISOString());
    store.read().status = ComedyContentStatus.PUBLISHED;
    store.read().isFeatured = true;
    const hidden = await ComedyModerationService.unpublish(CONTENT, ADMIN);
    assert.equal(hidden.status, ComedyContentStatus.UNPUBLISHED);
    assert.equal(hidden.isFeatured, false);
    assert.ok(hidden.unpublishedAt);
    assert.equal(store.read().publishedAt?.toISOString(), firstPublishedAt?.toISOString());
  });

  it('features only a published highlight in an active category', async () => {
    const store = install(row({ status: ComedyContentStatus.APPROVED }));
    await assert.rejects(() => ComedyModerationService.feature(CONTENT, ADMIN), ConflictError);
    store.read().status = ComedyContentStatus.PUBLISHED;
    store.read().category = { ...store.read().category, isActive: false };
    await assert.rejects(() => ComedyModerationService.feature(CONTENT, ADMIN), ConflictError);
    store.read().category = { ...store.read().category, isActive: true };
    const featured = await ComedyModerationService.feature(CONTENT, ADMIN);
    assert.equal(featured.isFeatured, true);
    assert.ok(featured.featuredAt);
    await assert.rejects(() => ComedyModerationService.feature(CONTENT, ADMIN), ConflictError);
    const plain = await ComedyModerationService.unfeature(CONTENT, ADMIN);
    assert.equal(plain.isFeatured, false);
    await assert.rejects(() => ComedyModerationService.unfeature(CONTENT, ADMIN), ConflictError);
  });

  it('refuses soft-deleted content and rolls back when the audit insert fails', async () => {
    const removed = install(row({ deletedAt: new Date('2026-12-02T00:00:00.000Z') }));
    await assert.rejects(() => ComedyModerationService.approve(CONTENT, ADMIN), ValidationError);
    assert.equal(removed.events().length, 0);

    const failing = install(row(), { failEvent: true });
    await assert.rejects(() => ComedyModerationService.approve(CONTENT, ADMIN), /event insert failed/);
    assert.equal(failing.read().status, ComedyContentStatus.PENDING_REVIEW);
    assert.equal(failing.events().length, 0);
  });

  it('serializes a repeated approve', async () => {
    install();
    const results = await Promise.allSettled([
      ComedyModerationService.approve(CONTENT, ADMIN),
      ComedyModerationService.approve(CONTENT, ADMIN),
    ]);
    const ok = results.filter((result) => result.status === 'fulfilled');
    const denied = results.filter((result) => result.status === 'rejected');
    assert.equal(ok.length, 1);
    assert.equal(denied.length, 1);
    assert.ok(denied[0].status === 'rejected' && denied[0].reason instanceof ConflictError);
  });

  it('lists every non-deleted status and filters the catalog', async () => {
    const store = install(row({ status: ComedyContentStatus.REJECTED, title: 'Sketch night' }));
    const all = await ComedyModerationService.catalog({ page: 1, limit: 20 });
    assert.equal(all.totalCount, 1);
    assert.equal(all.items[0].status, ComedyContentStatus.REJECTED);
    assert.equal(all.items[0].title, 'Sketch night');
    assert.equal(JSON.stringify(all.items[0]).includes('thumbnailObjectKey'), false);
    const missed = await ComedyModerationService.catalog({ page: 1, limit: 20, status: ComedyContentStatus.PUBLISHED });
    assert.deepEqual(missed.items, []);
    const titled = await ComedyModerationService.catalog({ page: 1, limit: 20, q: 'sketch' });
    assert.equal(titled.items.length, 1);
    const otherCategory = await ComedyModerationService.catalog({ page: 1, limit: 20, category: 'animated' });
    assert.deepEqual(otherCategory.items, []);
    const pageTwo = await ComedyModerationService.catalog({ page: 2, limit: 20 });
    assert.deepEqual(pageTwo.items, []);
    store.read().deletedAt = new Date();
    const hidden = await ComedyModerationService.catalog({ page: 1, limit: 20 });
    assert.equal(hidden.totalCount, 0);
  });

  it('soft-deletes approved and published highlights and records one REMOVE event', async () => {
    const approved = install(row({ status: ComedyContentStatus.APPROVED }));
    const removedApproved = await ComedyModerationService.remove(CONTENT, ADMIN);
    assert.equal(removedApproved.status, ComedyContentStatus.APPROVED);
    assert.ok(approved.read().deletedAt instanceof Date);
    assert.equal(approved.read().deletedById, ADMIN);
    assert.equal(approved.events()[0].action, 'REMOVE');
    assert.equal(approved.events()[0].previousStatus, ComedyContentStatus.APPROVED);
    await assert.rejects(() => ComedyModerationService.remove(CONTENT, ADMIN), NotFoundError);
    assert.equal(approved.events().length, 1);

    const published = install(row({ status: ComedyContentStatus.PUBLISHED, isFeatured: true }));
    await ComedyModerationService.remove(CONTENT, ADMIN);
    assert.equal(published.read().status, ComedyContentStatus.PUBLISHED);
    assert.ok(published.read().deletedAt instanceof Date);
    assert.equal(published.events()[0].action, 'REMOVE');
    assert.equal(publicComedyWhere.deletedAt, null);
    assert.equal(publicComedyWhere.status, ComedyContentStatus.PUBLISHED);

    await assert.rejects(() => ComedyModerationService.remove('dddddddd-dddd-4ddd-8ddd-dddddddddddd', ADMIN), NotFoundError);

    const failing = install(row({ status: ComedyContentStatus.PUBLISHED }), { failEvent: true });
    await assert.rejects(() => ComedyModerationService.remove(CONTENT, ADMIN), /event insert failed/);
    assert.equal(failing.read().deletedAt, null);
    assert.equal(failing.events().length, 0);
  });

  it('allows only an admin token to open the queue', async () => {
    install();
    const app = await buildApp();
    const url = '/api/v1/admin/comedy/highlights/queue';
    const anonymous = await app.inject({ method: 'GET', url });
    assert.equal(anonymous.statusCode, 401);
    const creator = app.jwt.sign({ id: CREATOR, email: 'c@example.com', role: Role.CREATOR });
    const forbidden = await app.inject({
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${creator}` },
    });
    assert.equal(forbidden.statusCode, 403);
    const admin = app.jwt.sign({ id: ADMIN, email: 'a@example.com', role: Role.ADMIN });
    const allowed = await app.inject({
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${admin}` },
    });
    assert.equal(allowed.statusCode, 200);
    assert.equal(allowed.json().data.items.length, 1);
    assert.equal(allowed.json().data.pagination.limit, 20);
    const removeUrl = `/api/v1/admin/comedy/highlights/${CONTENT}/remove`;
    const anonymousRemove = await app.inject({ method: 'POST', url: removeUrl });
    assert.equal(anonymousRemove.statusCode, 401);
    const creatorRemove = await app.inject({
      method: 'POST',
      url: removeUrl,
      headers: { authorization: `Bearer ${creator}` },
    });
    assert.equal(creatorRemove.statusCode, 403);
    await app.close();
  });
});
