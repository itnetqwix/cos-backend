import { randomUUID } from 'node:crypto';
import { NotificationType, Role } from '@prisma/client';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';

export interface CreateNotificationData {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  submissionId?: string | null;
}

export type NotificationRecord = {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string | null;
  submissionId: string | null;
  readAt: Date | null;
  createdAt: Date;
};

async function notifications() {
  return (await getMongoDb()).collection<MongoDoc>('notifications');
}

function toRecord(doc: MongoDoc): NotificationRecord {
  return {
    id: String(doc._id),
    userId: String(doc.userId),
    type: doc.type as NotificationType,
    title: String(doc.title),
    body: (doc.body as string | null) ?? null,
    submissionId: (doc.submissionId as string | null) ?? null,
    readAt: (doc.readAt as Date | null) ?? null,
    createdAt: doc.createdAt as Date,
  };
}

export class NotificationRepository {
  /** Rows that collide on (userId, type, submissionId) are skipped. */
  static async createMany(rows: CreateNotificationData[]) {
    if (rows.length === 0) return { count: 0 };
    let count = 0;
    const collection = await notifications();
    for (const row of rows) {
      try {
        await collection.insertOne({
          _id: randomUUID(),
          userId: row.userId,
          type: row.type,
          title: row.title,
          body: row.body ?? null,
          submissionId: row.submissionId ?? null,
          readAt: null,
          createdAt: new Date(),
        });
        count += 1;
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
    return { count };
  }

  static async listAdminIds(): Promise<string[]> {
    const admins = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('users')
      .find({ role: Role.ADMIN }, { projection: { _id: 1 } })
      .toArray();
    return admins.map((admin) => String(admin._id));
  }

  static async listForUser(userId: string, take: number) {
    const docs = await (
      await notifications()
    )
      .find({ userId })
      .sort({ createdAt: -1, _id: -1 })
      .limit(take)
      .toArray();
    return docs.map(toRecord);
  }

  static async countUnread(userId: string) {
    return (await notifications()).countDocuments({ userId, readAt: null });
  }

  static async markRead(userId: string, id: string) {
    const result = await (
      await notifications()
    ).updateMany({ _id: id, userId, readAt: null }, { $set: { readAt: new Date() } });
    return { count: result.modifiedCount };
  }

  static async exists(userId: string, id: string) {
    const row = await (await notifications()).findOne({ _id: id, userId });
    return Boolean(row);
  }

  static async markAllRead(userId: string) {
    const result = await (
      await notifications()
    ).updateMany({ userId, readAt: null }, { $set: { readAt: new Date() } });
    return { count: result.modifiedCount };
  }
}
