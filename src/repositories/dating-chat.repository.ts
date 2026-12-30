import { randomUUID } from 'node:crypto';
import { ChatAttachmentKind } from '@prisma/client';
import { ForbiddenError } from '../utils/response.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { datingCol, datingId } from './dating-mongo.js';

export type DatingMessageRecord = {
  id: string;
  conversationId: string;
  senderProfileId: string;
  body: string | null;
  attachmentKey: string | null;
  attachmentKind: ChatAttachmentKind | null;
  attachmentMime: string | null;
  attachmentBytes: number | null;
  isRead: boolean;
  readAt: Date | null;
  deliveredAt: Date | null;
  createdAt: Date;
};

export type DatingConversationRecord = {
  id: string;
  matchId: string;
  lastMessageAt: Date | null;
  lastMessageSnippet: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  match: any;
  messages: DatingMessageRecord[];
};

async function hydrateConversation(id: string): Promise<DatingConversationRecord | null> {
  const row = await (await datingCol('dating_conversations')).findOne({ _id: id });
  if (!row) return null;
  const match = await (await datingCol('dating_matches')).findOne({ _id: row.matchId });
  const latest = await (
    await datingCol('dating_messages')
  )
    .find({ conversationId: id })
    .sort({ createdAt: -1 })
    .limit(1)
    .toArray();
  return {
    ...(datingId(row) as unknown as DatingConversationRecord),
    match: match ? datingId(match) : null,
    messages: latest.map(
      (message) => datingId(message) as unknown as DatingMessageRecord,
    ),
  };
}

async function assertParticipant(conversationId: string, senderProfileId: string) {
  const conversation = await (
    await datingCol('dating_conversations')
  ).findOne({
    _id: conversationId,
  });
  const match = conversation
    ? await (await datingCol('dating_matches')).findOne({ _id: conversation.matchId })
    : null;
  if (
    !match ||
    (senderProfileId !== match.profileLowId && senderProfileId !== match.profileHighId)
  ) {
    throw new ForbiddenError('Only match participants can send dating messages');
  }
}

export class DatingChatRepository {
  static findById(id: string) {
    return hydrateConversation(id);
  }

  static async findByMatchId(matchId: string) {
    const row = await (await datingCol('dating_conversations')).findOne({ matchId });
    return row ? hydrateConversation(String(row._id)) : null;
  }

  static async listForMatches(matchIds: string[]) {
    if (matchIds.length === 0) return [];
    const rows = await (
      await datingCol('dating_conversations')
    )
      .find({ matchId: { $in: matchIds } })
      .sort({ lastMessageAt: -1 })
      .toArray();
    return Promise.all(
      rows.map((row) => hydrateConversation(String(row._id))),
    ) as Promise<DatingConversationRecord[]>;
  }

  static async createMessage(data: {
    conversationId: string;
    senderProfileId: string;
    body: string | null;
    attachmentKey: string | null;
    attachmentKind: ChatAttachmentKind | null;
    attachmentMime: string | null;
    attachmentBytes: number | null;
  }) {
    await assertParticipant(data.conversationId, data.senderProfileId);
    if (!data.body && !data.attachmentKey) {
      throw new ForbiddenError('A dating message needs text or an attachment');
    }
    if (data.body && data.body.length > 2000) {
      throw new ForbiddenError('A dating message cannot exceed 2000 characters');
    }
    return withMongoTransaction(async (session) => {
      const now = new Date();
      const doc = {
        _id: randomUUID(),
        ...data,
        isRead: false,
        readAt: null,
        deliveredAt: null,
        createdAt: now,
      };
      await (await datingCol('dating_messages')).insertOne(doc, { session });
      const snippet = (data.body ?? (data.attachmentKey ? 'Photo' : '')).slice(0, 255);
      await (
        await datingCol('dating_conversations')
      ).updateOne(
        { _id: data.conversationId },
        { $set: { lastMessageAt: now, lastMessageSnippet: snippet } },
        { session },
      );
      return datingId(doc) as unknown as DatingMessageRecord;
    });
  }

  static async listMessages(input: {
    conversationId: string;
    skip: number;
    take: number;
  }) {
    const where = { conversationId: input.conversationId };
    const collection = await datingCol('dating_messages');
    const [total, desc] = await Promise.all([
      collection.countDocuments(where),
      collection
        .find(where)
        .sort({ createdAt: -1 })
        .skip(input.skip)
        .limit(input.take)
        .toArray(),
    ]);
    return {
      total,
      rows: desc.reverse().map((row) => datingId(row) as unknown as DatingMessageRecord),
    };
  }

  static async countSince(senderProfileId: string, since: Date) {
    return (await datingCol('dating_messages')).countDocuments({
      senderProfileId,
      createdAt: { $gte: since },
    });
  }

  static async unreadCounts(conversationIds: string[], readerProfileId: string) {
    if (conversationIds.length === 0) return new Map<string, number>();
    const rows = await (
      await datingCol('dating_messages')
    )
      .aggregate<{ _id: string; count: number }>([
        {
          $match: {
            conversationId: { $in: conversationIds },
            senderProfileId: { $ne: readerProfileId },
            isRead: false,
          },
        },
        { $group: { _id: '$conversationId', count: { $sum: 1 } } },
      ])
      .toArray();
    return new Map(rows.map((row) => [row._id, row.count]));
  }

  static async markDelivered(
    conversationId: string,
    readerProfileId: string,
    deliveredAt: Date,
  ) {
    const result = await (
      await datingCol('dating_messages')
    ).updateMany(
      {
        conversationId,
        senderProfileId: { $ne: readerProfileId },
        $or: [{ deliveredAt: null }, { deliveredAt: { $exists: false } }],
      },
      { $set: { deliveredAt } },
    );
    return { count: result.modifiedCount };
  }

  static async markRead(conversationId: string, readerProfileId: string, readAt: Date) {
    const result = await (
      await datingCol('dating_messages')
    ).updateMany(
      {
        conversationId,
        senderProfileId: { $ne: readerProfileId },
        isRead: false,
      },
      { $set: { isRead: true, readAt, deliveredAt: readAt } },
    );
    return { count: result.modifiedCount };
  }

  static async deleteByMatchId(matchId: string) {
    const conversation = await (
      await datingCol('dating_conversations')
    ).findOne({ matchId });
    if (!conversation) return { deletedMessages: 0, deletedConversations: 0 };
    const messages = await (
      await datingCol('dating_messages')
    ).deleteMany({ conversationId: conversation._id });
    const conversations = await (
      await datingCol('dating_conversations')
    ).deleteOne({ _id: conversation._id });
    return {
      deletedMessages: messages.deletedCount,
      deletedConversations: conversations.deletedCount,
    };
  }

  static async latestOtherMessage(conversationId: string, senderProfileId: string) {
    const row = await (
      await datingCol('dating_messages')
    ).findOne({ conversationId, senderProfileId }, { sort: { createdAt: -1 } });
    return row ? (datingId(row) as unknown as DatingMessageRecord) : null;
  }
}
