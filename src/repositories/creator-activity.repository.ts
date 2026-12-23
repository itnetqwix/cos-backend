import { CreatorActivityAction, Prisma } from '@prisma/client';

export interface CreateCreatorActivityData {
  creatorId: string;
  action: CreatorActivityAction;
  description?: string | null;
  metadata?: Prisma.InputJsonValue;
  relatedSubmissionId?: string | null;
  relatedContestId?: string | null;
  performedByUserId?: string | null;
}

export class CreatorActivityRepository {
  static async create(data: CreateCreatorActivityData) {
    const { randomUUID } = await import('node:crypto');
    const { getMongoDb } = await import('../config/mongodb.js');
    const { withApiId } = await import('../utils/mongo-id.js');
    const doc = {
      _id: randomUUID(),
      creatorId: data.creatorId,
      action: data.action,
      description: data.description ?? null,
      metadata: data.metadata ?? null,
      relatedSubmissionId: data.relatedSubmissionId ?? null,
      relatedContestId: data.relatedContestId ?? null,
      performedByUserId: data.performedByUserId ?? null,
      createdAt: new Date(),
    };
    await (
      await getMongoDb()
    )
      .collection<{ _id: string }>('creator_activity_logs')
      .insertOne(doc);
    return withApiId(doc);
  }

  static async findLatest(creatorId: string) {
    const { getMongoDb } = await import('../config/mongodb.js');
    const doc = await (
      await getMongoDb()
    )
      .collection('creator_activity_logs')
      .find({ creatorId })
      .sort({ createdAt: -1, _id: -1 })
      .limit(1)
      .next();
    return doc ? { createdAt: doc.createdAt as Date } : null;
  }

  static async latestForCreators(creatorIds: string[]) {
    if (creatorIds.length === 0) return [];
    const { getMongoDb } = await import('../config/mongodb.js');
    const rows = await (
      await getMongoDb()
    )
      .collection('creator_activity_logs')
      .aggregate([
        { $match: { creatorId: { $in: creatorIds } } },
        { $group: { _id: '$creatorId', createdAt: { $max: '$createdAt' } } },
      ])
      .toArray();
    return rows.map((row) => ({
      creatorId: row._id as string,
      _max: { createdAt: row.createdAt as Date },
    }));
  }

  static async pageByCreator(creatorId: string, skip: number, take: number) {
    const { getMongoDb } = await import('../config/mongodb.js');
    const db = await getMongoDb();
    const where = { creatorId };
    const [docs, totalCount] = await Promise.all([
      db
        .collection('creator_activity_logs')
        .find(where)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(take)
        .toArray(),
      db.collection('creator_activity_logs').countDocuments(where),
    ]);
    const rows = await Promise.all(
      docs.map(async (doc) => {
        const actor = doc.performedByUserId
          ? await db
              .collection('users')
              .findOne(
                { _id: doc.performedByUserId },
                { projection: { name: 1, email: 1, role: 1 } },
              )
          : null;
        return {
          id: String(doc._id),
          creatorId: doc.creatorId,
          action: doc.action,
          description: doc.description ?? null,
          metadata: doc.metadata ?? null,
          relatedSubmissionId: doc.relatedSubmissionId ?? null,
          relatedContestId: doc.relatedContestId ?? null,
          performedByUserId: doc.performedByUserId ?? null,
          createdAt: doc.createdAt,
          performedBy: actor
            ? {
                id: String(actor._id),
                name: String(actor.name),
                email: String(actor.email),
                role: actor.role,
              }
            : null,
        };
      }),
    );
    return { rows, totalCount };
  }
}
