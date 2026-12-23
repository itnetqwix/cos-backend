import { randomUUID } from 'node:crypto';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { ConflictError, ForbiddenError } from '../utils/response.js';

export type ChatMessageRecord = {
  id: string;
  friendshipId: string;
  senderId: string;
  body: string | null;
  attachmentKey: string | null;
  attachmentKind: 'IMAGE' | 'VIDEO' | null;
  attachmentMime: string | null;
  attachmentBytes: number | null;
  createdAt: Date;
};

function toRecord(doc: MongoDoc): ChatMessageRecord {
  return {
    id: String(doc._id),
    friendshipId: String(doc.friendshipId),
    senderId: String(doc.senderId),
    body: (doc.body as string | null) ?? null,
    attachmentKey: (doc.attachmentKey as string | null) ?? null,
    attachmentKind: (doc.attachmentKind as ChatMessageRecord['attachmentKind']) ?? null,
    attachmentMime: (doc.attachmentMime as string | null) ?? null,
    attachmentBytes: (doc.attachmentBytes as number | null) ?? null,
    createdAt: doc.createdAt as Date,
  };
}

async function assertParticipant(friendshipId: string, userId: string): Promise<void> {
  const friendship = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('friendships')
    .findOne({ _id: friendshipId });
  if (!friendship || friendship.status !== 'ACCEPTED') {
    throw new ConflictError('Chat is only available for accepted friendships');
  }
  if (userId !== friendship.userLowId && userId !== friendship.userHighId) {
    throw new ForbiddenError('Only friendship participants can use this chat');
  }
}

export class ChatRepository {
  static async createMessage(data: {
    friendshipId: string;
    senderId: string;
    body: string | null;
    attachmentKey: string | null;
    attachmentKind: 'IMAGE' | 'VIDEO' | null;
    attachmentMime: string | null;
    attachmentBytes: number | null;
  }): Promise<ChatMessageRecord> {
    await assertParticipant(data.friendshipId, data.senderId);
    const doc = { _id: randomUUID(), ...data, createdAt: new Date() };
    try {
      await (await getMongoDb()).collection<MongoDoc>('chat_messages').insertOne(doc);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new ConflictError('Attachment already used');
      throw error;
    }
    return toRecord(doc);
  }

  static async listMessages(
    friendshipId: string,
    before: Date | null,
    take: number,
  ): Promise<ChatMessageRecord[]> {
    const docs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('chat_messages')
      .find({
        friendshipId,
        ...(before ? { createdAt: { $lt: before } } : {}),
      })
      .sort({ createdAt: -1 })
      .limit(take)
      .toArray();
    return docs.map(toRecord);
  }

  static async latestMessage(friendshipId: string): Promise<ChatMessageRecord | null> {
    const doc = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('chat_messages')
      .find({ friendshipId })
      .sort({ createdAt: -1 })
      .limit(1)
      .next();
    return doc ? toRecord(doc) : null;
  }

  static async countUnread(
    friendshipId: string,
    userId: string,
    lastReadAt: Date | null,
  ): Promise<number> {
    return (await getMongoDb()).collection<MongoDoc>('chat_messages').countDocuments({
      friendshipId,
      senderId: { $ne: userId },
      ...(lastReadAt ? { createdAt: { $gt: lastReadAt } } : {}),
    });
  }

  static async getRead(friendshipId: string, userId: string): Promise<Date | null> {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('chat_reads')
      .findOne({ friendshipId, userId });
    return (row?.lastReadAt as Date | undefined) ?? null;
  }

  static async markRead(
    friendshipId: string,
    userId: string,
    lastReadAt: Date,
  ): Promise<Date> {
    await assertParticipant(friendshipId, userId);
    await (await getMongoDb()).collection<MongoDoc>('chat_reads').updateOne(
      { friendshipId, userId },
      {
        $set: { lastReadAt },
        $setOnInsert: { _id: randomUUID(), friendshipId, userId },
      },
      { upsert: true },
    );
    return lastReadAt;
  }
}
