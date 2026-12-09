import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AccountStatus, Prisma, Role } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/config/database.js';
import { releaseComedyLikesForDeletedUser } from '../../src/repositories/comedy-like.repository.js';
import { UserRepository } from '../../src/repositories/user.repository.js';
import { ComedyLikeService } from '../../src/services/comedy-like.service.js';
import { CREATOR_BLOCKED_MESSAGE } from '../../src/services/creator-account.service.js';
import { NotFoundError } from '../../src/utils/response.js';

const CONTENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const originals = {
  transaction: prisma.$transaction,
  findFirst: prisma.comedyContent.findFirst,
  findUnique: prisma.user.findUnique,
};

afterEach(() => {
  prisma.$transaction = originals.transaction;
  prisma.comedyContent.findFirst = originals.findFirst;
  prisma.user.findUnique = originals.findUnique;
});

function uniqueError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

function installHighlight(options?: { visible?: boolean; count?: number; likedBy?: string[] }) {
  const state = {
    visible: options?.visible ?? true,
    count: options?.count ?? 0,
    likedBy: new Set(options?.likedBy ?? []),
  };
  let tail: Promise<void> = Promise.resolve();

  const tx = {
    $queryRaw: async () => [{ id: CONTENT }],
    comedyContent: {
      findFirst: async (args: { where: { status?: string; deletedAt?: null; category?: { isActive?: boolean } } }) => {
        if (args.where.status) {
          assert.equal(args.where.status, 'PUBLISHED');
          assert.equal(args.where.deletedAt, null);
          assert.equal(args.where.category?.isActive, true);
          if (!state.visible) return null;
        }
        return { likeCount: state.count };
      },
      update: async () => {
        state.count += 1;
        return { likeCount: state.count };
      },
      updateMany: async (args: { where: { likeCount?: { gt: number } } }) => {
        const floor = args.where.likeCount?.gt;
        if (floor !== undefined && state.count <= floor) return { count: 0 };
        state.count -= 1;
        return { count: 1 };
      },
    },
    comedyLike: {
      create: async (args: { data: { userId: string } }) => {
        if (state.likedBy.has(args.data.userId)) throw uniqueError();
        state.likedBy.add(args.data.userId);
      },
      deleteMany: async (args: { where: { userId: string } }) => {
        return { count: state.likedBy.delete(args.where.userId) ? 1 : 0 };
      },
    },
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
  return state;
}

describe('Comedy like and unlike', () => {
  it('likes once, ignores a duplicate, and keeps the count equal to stored likes', async () => {
    const state = installHighlight();
    const first = await ComedyLikeService.like(CONTENT, USER);
    const second = await ComedyLikeService.like(CONTENT, USER);
    const other = await ComedyLikeService.like(CONTENT, OTHER);
    assert.deepEqual(first, { liked: true, likeCount: 1 });
    assert.deepEqual(second, { liked: true, likeCount: 1 });
    assert.deepEqual(other, { liked: true, likeCount: 2 });
    assert.equal(state.count, state.likedBy.size);
  });

  it('unlikes once and does not decrement a repeated unlike', async () => {
    const state = installHighlight({ count: 1, likedBy: [USER] });
    const removed = await ComedyLikeService.unlike(CONTENT, USER);
    const again = await ComedyLikeService.unlike(CONTENT, USER);
    assert.deepEqual(removed, { liked: false, likeCount: 0 });
    assert.deepEqual(again, { liked: false, likeCount: 0 });
    assert.equal(state.count, 0);
    assert.equal(state.likedBy.size, 0);
  });

  it('serializes concurrent likes, unlikes, and mixed pairs', async () => {
    const state = installHighlight();
    const likes = await Promise.all([
      ComedyLikeService.like(CONTENT, USER),
      ComedyLikeService.like(CONTENT, USER),
      ComedyLikeService.like(CONTENT, USER),
    ]);
    assert.equal(state.count, 1);
    assert.equal(state.likedBy.size, 1);
    assert.ok(likes.every((result) => result.liked && result.likeCount === 1));

    const unlikes = await Promise.all([
      ComedyLikeService.unlike(CONTENT, USER),
      ComedyLikeService.unlike(CONTENT, USER),
    ]);
    assert.equal(state.count, 0);
    assert.ok(unlikes.every((result) => result.liked === false && result.likeCount === 0));

    await Promise.all([ComedyLikeService.like(CONTENT, USER), ComedyLikeService.unlike(CONTENT, USER)]);
    assert.equal(state.count, state.likedBy.size);
    assert.ok(state.count === 0 || state.count === 1);
  });

  it('rejects missing, unpublished, deleted, and inactive-category highlights', async () => {
    installHighlight({ visible: false });
    await assert.rejects(() => ComedyLikeService.like(CONTENT, USER), NotFoundError);
    await assert.rejects(() => ComedyLikeService.unlike(CONTENT, USER), NotFoundError);
  });

  it('does not decrement below zero when the stored count is already zero', async () => {
    const state = installHighlight({ count: 0, likedBy: [USER] });
    const result = await ComedyLikeService.unlike(CONTENT, USER);
    assert.deepEqual(result, { liked: false, likeCount: 0 });
    assert.equal(state.count, 0);
  });

  it('decrements each highlight once when its liker is deleted', async () => {
    const counts = new Map<string, number>([
      [CONTENT, 2],
      [OTHER, 0],
    ]);
    const pending = new Set([`${USER}:${CONTENT}`, `${USER}:${OTHER}`]);
    const tx = {
      comedyLike: {
        findMany: async () => [{ contentId: CONTENT }, { contentId: OTHER }],
        deleteMany: async (args: { where: { contentId: string } }) => {
          return { count: pending.delete(`${USER}:${args.where.contentId}`) ? 1 : 0 };
        },
      },
      comedyContent: {
        updateMany: async (args: { where: { id: string; likeCount: { gt: number } } }) => {
          const current = counts.get(args.where.id) ?? 0;
          if (current <= args.where.likeCount.gt) return { count: 0 };
          counts.set(args.where.id, current - 1);
          return { count: 1 };
        },
      },
    };
    await releaseComedyLikesForDeletedUser(tx as never, USER);
    await releaseComedyLikesForDeletedUser(tx as never, USER);
    assert.equal(counts.get(CONTENT), 1);
    assert.equal(counts.get(OTHER), 0);

    const source = readFileSync(new URL('../../src/repositories/user.repository.ts', import.meta.url), 'utf8');
    assert.match(source, /FOR UPDATE/);
    assert.match(source, /releaseComedyLikesForDeletedUser/);
  });

  it('requires an active authenticated user on the HTTP routes', async () => {
    installHighlight();
    prisma.user.findUnique = (async () => ({
      id: USER,
      role: Role.CREATOR,
      accountStatus: AccountStatus.BLOCKED,
    })) as typeof prisma.user.findUnique;
    const app = await buildApp();
    const url = `/api/v1/comedy/highlights/${CONTENT}/like`;
    const anonymous = await app.inject({ method: 'POST', url });
    assert.equal(anonymous.statusCode, 401);
    assert.equal(anonymous.json().success, false);

    const token = app.jwt.sign({ id: USER, email: 'creator@example.com', role: Role.CREATOR });
    const blocked = await app.inject({
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().message, CREATOR_BLOCKED_MESSAGE);

    prisma.user.findUnique = (async () => ({
      id: USER,
      role: Role.CREATOR,
      accountStatus: AccountStatus.ACTIVE,
    })) as typeof prisma.user.findUnique;
    const liked = await app.inject({
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(liked.statusCode, 200);
    assert.equal(liked.json().message, 'Comedy highlight liked');
    assert.deepEqual(liked.json().data, { liked: true, likeCount: 1 });
    const removed = await app.inject({
      method: 'DELETE',
      url,
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(removed.statusCode, 200);
    assert.equal(removed.json().message, 'Comedy highlight unliked');
    assert.deepEqual(removed.json().data, { liked: false, likeCount: 0 });
    await app.close();
  });
});
