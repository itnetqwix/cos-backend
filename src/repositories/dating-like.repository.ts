import { randomUUID } from 'node:crypto';
import { LikeTargetType } from '@prisma/client';
import { datingCol, datingId, hydrateDatingProfile } from './dating-mongo.js';

export type DatingLikeRecord = {
  id: string;
  senderProfileId: string;
  receiverProfileId: string;
  isPass: boolean;
  comment: string | null;
  targetType: LikeTargetType;
  targetId: string | null;
  createdAt: Date;
  senderProfile: Awaited<ReturnType<typeof hydrateDatingProfile>>;
  receiverProfile: Awaited<ReturnType<typeof hydrateDatingProfile>>;
};

async function hydrateLike(
  doc: { _id: string } & Record<string, unknown>,
): Promise<DatingLikeRecord> {
  const [senderProfile, receiverProfile] = await Promise.all([
    hydrateDatingProfile(String(doc.senderProfileId)),
    hydrateDatingProfile(String(doc.receiverProfileId)),
  ]);
  return {
    ...(datingId(doc as never) as unknown as DatingLikeRecord),
    senderProfile,
    receiverProfile,
  };
}

export class DatingLikeRepository {
  static async findPair(senderProfileId: string, receiverProfileId: string) {
    const row = await (
      await datingCol('dating_likes')
    ).findOne({
      senderProfileId,
      receiverProfileId,
    });
    return row ? hydrateLike(row) : null;
  }

  static async create(data: {
    senderProfileId: string;
    receiverProfileId: string;
    isPass: boolean;
    comment: string | null;
    targetType: LikeTargetType;
    targetId: string | null;
  }) {
    if (data.senderProfileId === data.receiverProfileId) {
      throw new Error('A dating like cannot target the same profile');
    }
    const doc = { _id: randomUUID(), ...data, createdAt: new Date() };
    await (await datingCol('dating_likes')).insertOne(doc);
    return hydrateLike(doc);
  }

  static async update(
    id: string,
    data: {
      isPass: boolean;
      comment: string | null;
      targetType: LikeTargetType;
      targetId: string | null;
    },
  ) {
    const row = await (
      await datingCol('dating_likes')
    ).findOneAndUpdate({ _id: id }, { $set: data }, { returnDocument: 'after' });
    return hydrateLike(row!);
  }

  static async countSince(senderProfileId: string, since: Date, isPass: boolean) {
    return (await datingCol('dating_likes')).countDocuments({
      senderProfileId,
      isPass,
      createdAt: { $gte: since },
    });
  }

  static async listForSender(senderProfileId: string) {
    const rows = await (
      await datingCol('dating_likes')
    )
      .find({ senderProfileId }, { projection: { receiverProfileId: 1 } })
      .toArray();
    return rows.map((row) => ({ receiverProfileId: String(row.receiverProfileId) }));
  }

  static async listReceived(input: {
    receiverProfileId: string;
    excludedSenderIds: string[];
    skip: number;
    take: number;
  }) {
    const where = {
      receiverProfileId: input.receiverProfileId,
      isPass: false,
      ...(input.excludedSenderIds.length > 0
        ? { senderProfileId: { $nin: input.excludedSenderIds } }
        : {}),
    };
    const collection = await datingCol('dating_likes');
    const [total, rows] = await Promise.all([
      collection.countDocuments(where),
      collection
        .find(where)
        .sort({ createdAt: -1 })
        .skip(input.skip)
        .limit(input.take)
        .toArray(),
    ]);
    return { total, rows: await Promise.all(rows.map(hydrateLike)) };
  }

  static async listSent(input: { senderProfileId: string; skip: number; take: number }) {
    const where = { senderProfileId: input.senderProfileId, isPass: false };
    const collection = await datingCol('dating_likes');
    const [total, rows] = await Promise.all([
      collection.countDocuments(where),
      collection
        .find(where)
        .sort({ createdAt: -1 })
        .skip(input.skip)
        .limit(input.take)
        .toArray(),
    ]);
    return { total, rows: await Promise.all(rows.map(hydrateLike)) };
  }
}
