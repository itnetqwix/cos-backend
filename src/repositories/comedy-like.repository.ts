import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { publicComedyWhere } from './comedy-public.repository.js';
import { NotFoundError } from '../utils/response.js';

export interface ComedyLikeResult {
  liked: boolean;
  likeCount: number;
}

const MISSING = 'Comedy highlight not found';

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function lockContent(tx: Prisma.TransactionClient, contentId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "comedy_contents" WHERE "id" = ${contentId} FOR UPDATE`;
}

async function requirePublicCount(
  tx: Prisma.TransactionClient,
  contentId: string,
): Promise<number> {
  const row = await tx.comedyContent.findFirst({
    where: { ...publicComedyWhere, id: contentId },
    select: { likeCount: true },
  });
  if (!row) throw new NotFoundError(MISSING);
  return row.likeCount;
}

export class ComedyLikeRepository {
  /**
   * Insert and increment commit together. A unique conflict aborts that
   * transaction, so the duplicate read happens after rollback.
   */
  static async like(contentId: string, userId: string): Promise<ComedyLikeResult> {
    try {
      return await prisma.$transaction(async (tx) => {
        await lockContent(tx, contentId);
        await requirePublicCount(tx, contentId);
        await tx.comedyLike.create({ data: { contentId, userId } });
        const updated = await tx.comedyContent.update({
          where: { id: contentId },
          data: { likeCount: { increment: 1 } },
          select: { likeCount: true },
        });
        return { liked: true, likeCount: updated.likeCount };
      });
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      if (!isUniqueConflict(error)) throw error;
      const row = await prisma.comedyContent.findFirst({
        where: { ...publicComedyWhere, id: contentId },
        select: { likeCount: true },
      });
      if (!row) throw new NotFoundError(MISSING);
      return { liked: true, likeCount: row.likeCount };
    }
  }

  static async unlike(contentId: string, userId: string): Promise<ComedyLikeResult> {
    return prisma.$transaction(async (tx) => {
      await lockContent(tx, contentId);
      const current = await requirePublicCount(tx, contentId);
      const removed = await tx.comedyLike.deleteMany({ where: { contentId, userId } });
      if (removed.count !== 1) {
        return { liked: false, likeCount: current };
      }
      await tx.comedyContent.updateMany({
        where: { id: contentId, likeCount: { gt: 0 } },
        data: { likeCount: { decrement: 1 } },
      });
      const fresh = await tx.comedyContent.findFirst({
        where: { id: contentId },
        select: { likeCount: true },
      });
      return { liked: false, likeCount: fresh?.likeCount ?? current };
    });
  }
}

/**
 * Called only from UserRepository.deleteById, after the user row is locked.
 * Each removed like decrements that highlight once. A second pass deletes nothing.
 */
export async function releaseComedyLikesForDeletedUser(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const likes = await tx.comedyLike.findMany({
    where: { userId },
    select: { contentId: true },
  });
  for (const like of likes) {
    const removed = await tx.comedyLike.deleteMany({
      where: { userId, contentId: like.contentId },
    });
    if (removed.count !== 1) continue;
    await tx.comedyContent.updateMany({
      where: { id: like.contentId, likeCount: { gt: 0 } },
      data: { likeCount: { decrement: 1 } },
    });
  }
}
