import { randomUUID } from 'node:crypto';
import { ContestStatus, Prisma, SubmissionStatus } from '@prisma/client';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { asMongoSession } from '../utils/mongo-tx.js';
import { ConflictError } from '../utils/response.js';

export interface LockedSubmissionScore {
  id: string;
  contestId: string;
  status: SubmissionStatus;
  communityScore: number;
  totalVotes: number;
  creatorId: string;
  contestStatus: ContestStatus;
  seriesSlug?: string | null;
  votingClosesAt?: Date | null;
  scoringCategories?: Prisma.JsonValue | null;
  combinedScoreEnabled?: boolean;
}

export interface InsertRatingData {
  submissionId: string;
  userId: string | null;
  guestVoterId: string | null;
  voterFingerprint: string | null;
  voterIpHash: string;
  rating: number;
  categoryScores?: Prisma.InputJsonValue | null;
}

async function ratings() {
  return (await getMongoDb()).collection<MongoDoc>('ratings');
}

export class RatingRepository {
  static async lockSubmission(
    contestId: string,
    submissionId: string,
    tx?: unknown,
  ): Promise<LockedSubmissionScore | null> {
    const session = asMongoSession(tx);
    const db = await getMongoDb();
    const submission = await db
      .collection<MongoDoc>('submissions')
      .findOneAndUpdate(
        { _id: submissionId, contestId, deletedAt: null },
        { $set: { updatedAt: new Date() } },
        { returnDocument: 'after', session },
      );
    if (!submission) return null;
    const contest = await db
      .collection<MongoDoc>('contests')
      .findOne({ _id: contestId }, { session });
    if (!contest) return null;
    return {
      id: String(submission._id),
      contestId: String(submission.contestId),
      status: submission.status as SubmissionStatus,
      communityScore: Number(submission.communityScore),
      totalVotes: Number(submission.totalVotes),
      creatorId: String(submission.creatorId),
      contestStatus: contest.status as ContestStatus,
      seriesSlug: (contest.seriesSlug as string | null) ?? null,
      votingClosesAt: (contest.votingClosesAt as Date | null) ?? null,
      scoringCategories: (contest.scoringCategories as Prisma.JsonValue | null) ?? null,
      combinedScoreEnabled: contest.combinedScoreEnabled === true,
    };
  }

  static async findGuestVote(
    submissionId: string,
    guestVoterId: string,
    tx?: unknown,
  ): Promise<{
    id: string;
    rating: number;
    guestVoterId: string | null;
    categoryScores?: Prisma.JsonValue | null;
  } | null> {
    if (!guestVoterId) return null;
    const doc = await (
      await ratings()
    ).findOne({ submissionId, guestVoterId }, { session: asMongoSession(tx) });
    if (!doc) return null;
    return {
      id: String(doc._id),
      rating: Number(doc.rating),
      guestVoterId: (doc.guestVoterId as string | null) ?? null,
      categoryScores: (doc.categoryScores as Prisma.JsonValue | null) ?? null,
    };
  }

  static async findUserVote(
    submissionId: string,
    userId: string,
    tx?: unknown,
  ): Promise<{ id: string; rating: number; userId: string | null } | null> {
    if (!userId) return null;
    const doc = await (
      await ratings()
    ).findOne({ submissionId, userId }, { session: asMongoSession(tx) });
    if (!doc) return null;
    return {
      id: String(doc._id),
      rating: Number(doc.rating),
      userId: (doc.userId as string | null) ?? null,
    };
  }

  static async listGuestRatings(
    submissionIds: string[],
    guestVoterId: string,
    tx?: unknown,
  ): Promise<Array<{ submissionId: string; rating: number }>> {
    if (submissionIds.length === 0 || !guestVoterId) return [];
    const docs = await (
      await ratings()
    )
      .find(
        { guestVoterId, submissionId: { $in: submissionIds } },
        { session: asMongoSession(tx) },
      )
      .toArray();
    return docs.map((doc) => ({
      submissionId: String(doc.submissionId),
      rating: Number(doc.rating),
    }));
  }

  static async updateGuestRating(
    id: string,
    rating: number,
    tx?: unknown,
    categoryScores?: Prisma.InputJsonValue | null,
  ): Promise<{ id: string; rating: number }> {
    const patch: Record<string, unknown> = { rating };
    if (categoryScores !== undefined) patch.categoryScores = categoryScores;
    const doc = await (
      await ratings()
    ).findOneAndUpdate(
      { _id: id },
      { $set: patch },
      { returnDocument: 'after', session: asMongoSession(tx) },
    );
    if (!doc) throw new Error('Rating not found');
    return { id: String(doc._id), rating: Number(doc.rating) };
  }

  static async insert(
    data: InsertRatingData,
    tx?: unknown,
  ): Promise<{
    id: string;
    rating: number;
    userId: string | null;
    voterFingerprint: string | null;
  }> {
    const doc = {
      _id: randomUUID(),
      submissionId: data.submissionId,
      userId: data.userId,
      guestVoterId: data.guestVoterId,
      voterFingerprint: data.voterFingerprint,
      voterIpHash: data.voterIpHash,
      rating: data.rating,
      categoryScores: data.categoryScores ?? null,
      createdAt: new Date(),
    };
    try {
      await (await ratings()).insertOne(doc, { session: asMongoSession(tx) });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('You have already rated this video.');
      }
      throw error;
    }
    return {
      id: doc._id,
      rating: doc.rating,
      userId: doc.userId,
      voterFingerprint: doc.voterFingerprint,
    };
  }

  static async listForSubmission(
    submissionId: string,
    skip: number,
    take: number,
    tx?: unknown,
  ): Promise<{
    total: number;
    rows: Array<{
      id: string;
      rating: number;
      createdAt: Date;
      user: { id: string; name: string; avatarObjectKey: string | null } | null;
    }>;
  }> {
    const session = asMongoSession(tx);
    const collection = await ratings();
    const where = { submissionId };
    const [total, docs] = await Promise.all([
      collection.countDocuments(where, { session }),
      collection
        .find(where, { session })
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(take)
        .toArray(),
    ]);
    const db = await getMongoDb();
    const rows = await Promise.all(
      docs.map(async (doc) => {
        const user = doc.userId
          ? await db
              .collection<MongoDoc>('users')
              .findOne(
                { _id: doc.userId },
                { projection: { name: 1, avatarObjectKey: 1 }, session },
              )
          : null;
        return {
          id: String(doc._id),
          rating: Number(doc.rating),
          createdAt: doc.createdAt as Date,
          user: user
            ? {
                id: String(user._id),
                name: String(user.name),
                avatarObjectKey: (user.avatarObjectKey as string | null) ?? null,
              }
            : null,
        };
      }),
    );
    return { total, rows };
  }

  static async writeScore(
    submissionId: string,
    communityScore: number,
    totalVotes: number,
    tx?: unknown,
  ): Promise<void> {
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('submissions')
      .updateOne(
        { _id: submissionId },
        { $set: { communityScore, totalVotes, updatedAt: new Date() } },
        { session: asMongoSession(tx) },
      );
  }

  static async listVoterRows(contestId: string) {
    const db = await getMongoDb();
    const submissions = await db
      .collection<MongoDoc>('submissions')
      .find({ contestId, deletedAt: null })
      .toArray();
    const byId = new Map(submissions.map((row) => [String(row._id), row]));
    const ids = [...byId.keys()];
    if (ids.length === 0) return [];
    const rows = await db
      .collection<MongoDoc>('ratings')
      .find({ submissionId: { $in: ids } })
      .toArray();
    return rows.map((row) => {
      const submission = byId.get(String(row.submissionId));
      return {
        submissionId: String(row.submissionId),
        userId: (row.userId as string | null) ?? null,
        guestVoterId: (row.guestVoterId as string | null) ?? null,
        voterIpHash: (row.voterIpHash as string | null) ?? null,
        rating: Number(row.rating),
        categoryScores: (row.categoryScores as Prisma.JsonValue | null) ?? null,
        creatorId: String(submission?.creatorId ?? ''),
        submissionStatus:
          (submission?.status as SubmissionStatus) ?? SubmissionStatus.APPROVED,
        deleted: submission?.deletedAt != null,
      };
    });
  }
}
