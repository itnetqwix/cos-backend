import { randomUUID } from 'node:crypto';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { NotFoundError } from '../utils/response.js';
import { publicComedyMongoWhere } from './comedy-public.repository.js';

export interface ComedyLikeResult {
  liked: boolean;
  likeCount: number;
}

const MISSING = 'Comedy highlight not found';

async function requirePublicCount(contentId: string, session: unknown): Promise<number> {
  const where = await publicComedyMongoWhere();
  const row = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('comedy_contents')
    .findOne({ ...where, _id: contentId }, { session: session as never });
  if (!row) throw new NotFoundError(MISSING);
  return Number(row.likeCount ?? 0);
}

export class ComedyLikeRepository {
  static async like(contentId: string, userId: string): Promise<ComedyLikeResult> {
    try {
      return await withMongoTransaction(async (session) => {
        await (
          await getMongoDb()
        )
          .collection<MongoDoc>('comedy_contents')
          .findOneAndUpdate(
            { _id: contentId },
            { $set: { updatedAt: new Date() } },
            { session },
          );
        await requirePublicCount(contentId, session);
        await (
          await getMongoDb()
        )
          .collection<MongoDoc>('comedy_likes')
          .insertOne(
            { _id: randomUUID(), contentId, userId, createdAt: new Date() },
            { session },
          );
        const updated = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('comedy_contents')
          .findOneAndUpdate(
            { _id: contentId },
            { $inc: { likeCount: 1 }, $set: { updatedAt: new Date() } },
            { returnDocument: 'after', session },
          );
        return { liked: true, likeCount: Number(updated?.likeCount ?? 0) };
      });
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      if (!isDuplicateKeyError(error)) throw error;
      const likeCount = await requirePublicCount(contentId, undefined);
      return { liked: true, likeCount };
    }
  }

  static async unlike(contentId: string, userId: string): Promise<ComedyLikeResult> {
    return withMongoTransaction(async (session) => {
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_contents')
        .findOneAndUpdate(
          { _id: contentId },
          { $set: { updatedAt: new Date() } },
          { session },
        );
      const current = await requirePublicCount(contentId, session);
      const removed = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_likes')
        .deleteOne({ contentId, userId }, { session });
      if (removed.deletedCount !== 1) {
        return { liked: false, likeCount: current };
      }
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_contents')
        .updateOne(
          { _id: contentId, likeCount: { $gt: 0 } },
          { $inc: { likeCount: -1 }, $set: { updatedAt: new Date() } },
          { session },
        );
      const fresh = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('comedy_contents')
        .findOne({ _id: contentId }, { session });
      return { liked: false, likeCount: Number(fresh?.likeCount ?? current) };
    });
  }
}

export async function releaseComedyLikesForDeletedUser(userId: string): Promise<void> {
  const db = await getMongoDb();
  const likes = await db.collection<MongoDoc>('comedy_likes').find({ userId }).toArray();
  for (const like of likes) {
    const removed = await db.collection<MongoDoc>('comedy_likes').deleteOne({
      userId,
      contentId: like.contentId,
    });
    if (removed.deletedCount !== 1) continue;
    await db
      .collection<MongoDoc>('comedy_contents')
      .updateOne(
        { _id: like.contentId, likeCount: { $gt: 0 } },
        { $inc: { likeCount: -1 } },
      );
  }
}
