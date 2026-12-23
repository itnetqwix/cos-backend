import { randomUUID } from 'node:crypto';
import { AccountStatus, Role } from '@prisma/client';
import { CASE_INSENSITIVE_COLLATION, getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { ConflictError } from '../utils/response.js';

export type FriendshipRecord = {
  id: string;
  userLowId: string;
  userHighId: string;
  requesterId: string;
  status: 'PENDING' | 'ACCEPTED';
  createdAt: Date;
  updatedAt: Date;
  userLow: { id: string; name: string; avatarObjectKey: string | null };
  userHigh: { id: string; name: string; avatarObjectKey: string | null };
};

export type CreatorSearchHit = {
  id: string;
  name: string;
  avatarObjectKey: string | null;
};

export type FriendProfileUser = CreatorSearchHit & { createdAt: Date };

async function person(id: string) {
  const row = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('users')
    .findOne({ _id: id }, { projection: { name: 1, avatarObjectKey: 1, createdAt: 1 } });
  return {
    id,
    name: String(row?.name ?? ''),
    avatarObjectKey: (row?.avatarObjectKey as string | null) ?? null,
    createdAt: (row?.createdAt as Date) ?? new Date(0),
  };
}

async function hydrate(doc: MongoDoc): Promise<FriendshipRecord> {
  const [userLow, userHigh] = await Promise.all([
    person(String(doc.userLowId)),
    person(String(doc.userHighId)),
  ]);
  return {
    id: String(doc._id),
    userLowId: String(doc.userLowId),
    userHighId: String(doc.userHighId),
    requesterId: String(doc.requesterId),
    status: doc.status as FriendshipRecord['status'],
    createdAt: doc.createdAt as Date,
    updatedAt: doc.updatedAt as Date,
    userLow: {
      id: userLow.id,
      name: userLow.name,
      avatarObjectKey: userLow.avatarObjectKey,
    },
    userHigh: {
      id: userHigh.id,
      name: userHigh.name,
      avatarObjectKey: userHigh.avatarObjectKey,
    },
  };
}

export class FriendshipRepository {
  static async findActiveCreator(id: string): Promise<CreatorSearchHit | null> {
    const row = await (await getMongoDb()).collection<MongoDoc>('users').findOne({
      _id: id,
      role: Role.CREATOR,
      accountStatus: AccountStatus.ACTIVE,
    });
    if (!row) return null;
    return {
      id: String(row._id),
      name: String(row.name),
      avatarObjectKey: (row.avatarObjectKey as string | null) ?? null,
    };
  }

  static async findActiveFriendUser(id: string): Promise<FriendProfileUser | null> {
    const row = await (await getMongoDb()).collection<MongoDoc>('users').findOne({
      _id: id,
      role: Role.CREATOR,
      accountStatus: AccountStatus.ACTIVE,
    });
    if (!row) return null;
    return {
      id: String(row._id),
      name: String(row.name),
      avatarObjectKey: (row.avatarObjectKey as string | null) ?? null,
      createdAt: row.createdAt as Date,
    };
  }

  static async searchCreators(
    query: string,
    excludeUserId: string,
  ): Promise<CreatorSearchHit[]> {
    const docs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('users')
      .find({
        role: Role.CREATOR,
        accountStatus: AccountStatus.ACTIVE,
        _id: { $ne: excludeUserId },
        name: { $regex: escapeRegex(query), $options: 'i' },
      })
      .collation(CASE_INSENSITIVE_COLLATION)
      .sort({ name: 1 })
      .limit(20)
      .toArray();
    return docs.map((row) => ({
      id: String(row._id),
      name: String(row.name),
      avatarObjectKey: (row.avatarObjectKey as string | null) ?? null,
    }));
  }

  static async findPair(
    userLowId: string,
    userHighId: string,
  ): Promise<FriendshipRecord | null> {
    const doc = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('friendships')
      .findOne({ userLowId, userHighId });
    return doc ? hydrate(doc) : null;
  }

  static async findByPairs(
    pairs: Array<{ userLowId: string; userHighId: string }>,
  ): Promise<FriendshipRecord[]> {
    if (pairs.length === 0) return [];
    const docs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('friendships')
      .find({ $or: pairs })
      .toArray();
    return Promise.all(docs.map(hydrate));
  }

  static async findById(id: string): Promise<FriendshipRecord | null> {
    const doc = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('friendships')
      .findOne({ _id: id });
    return doc ? hydrate(doc) : null;
  }

  static async listForUser(userId: string): Promise<FriendshipRecord[]> {
    const docs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('friendships')
      .find({ $or: [{ userLowId: userId }, { userHighId: userId }] })
      .sort({ createdAt: -1 })
      .toArray();
    return Promise.all(docs.map(hydrate));
  }

  static async create(data: {
    userLowId: string;
    userHighId: string;
    requesterId: string;
  }): Promise<FriendshipRecord> {
    if (data.requesterId !== data.userLowId && data.requesterId !== data.userHighId) {
      throw new ConflictError('Friendship requester must be one of the two creators');
    }
    const now = new Date();
    const doc = {
      _id: randomUUID(),
      ...data,
      status: 'PENDING' as const,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await (await getMongoDb()).collection<MongoDoc>('friendships').insertOne(doc);
    } catch (error) {
      if (isDuplicateKeyError(error))
        throw new ConflictError('Friendship already exists');
      throw error;
    }
    return hydrate(doc);
  }

  static async markAccepted(id: string): Promise<FriendshipRecord> {
    const doc = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('friendships')
      .findOneAndUpdate(
        { _id: id },
        { $set: { status: 'ACCEPTED', updatedAt: new Date() } },
        { returnDocument: 'after' },
      );
    if (!doc) throw new Error('Friendship not found');
    return hydrate(doc);
  }

  static async deleteById(id: string): Promise<void> {
    const db = await getMongoDb();
    await db.collection<MongoDoc>('chat_messages').deleteMany({ friendshipId: id });
    await db.collection<MongoDoc>('chat_reads').deleteMany({ friendshipId: id });
    await db.collection<MongoDoc>('friendships').deleteOne({ _id: id });
  }
}
