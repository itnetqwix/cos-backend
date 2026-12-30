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

  static async findLastPass(senderProfileId: string) {
    const row = await (
      await datingCol('dating_likes')
    ).findOne({ senderProfileId, isPass: true }, { sort: { createdAt: -1 } });
    return row ? hydrateLike(row) : null;
  }

  static async deleteById(id: string) {
    await (await datingCol('dating_likes')).deleteOne({ _id: id });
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

  static async countReceived(input: {
    receiverProfileId: string;
    excludedSenderIds: string[];
  }) {
    return (await datingCol('dating_likes')).countDocuments({
      receiverProfileId: input.receiverProfileId,
      isPass: false,
      ...(input.excludedSenderIds.length > 0
        ? { senderProfileId: { $nin: input.excludedSenderIds } }
        : {}),
    });
  }

  static async listReceived(input: {
    receiverProfileId: string;
    excludedSenderIds: string[];
    skip: number;
    take: number;
    sort?: 'recent' | 'priority';
  }) {
    const where = {
      receiverProfileId: input.receiverProfileId,
      isPass: false,
      ...(input.excludedSenderIds.length > 0
        ? { senderProfileId: { $nin: input.excludedSenderIds } }
        : {}),
    };
    const collection = await datingCol('dating_likes');
    const total = await collection.countDocuments(where);
    const rows = await collection.find(where).sort({ createdAt: -1 }).toArray();
    const hydrated = await Promise.all(rows.map(hydrateLike));
    const ranked =
      input.sort === 'priority'
        ? hydrated.slice().sort((a, b) => {
            const aPriority = a.senderProfile?.membershipTier === 'COSMIC' ? 1 : 0;
            const bPriority = b.senderProfile?.membershipTier === 'COSMIC' ? 1 : 0;
            if (bPriority !== aPriority) return bPriority - aPriority;
            return b.createdAt.getTime() - a.createdAt.getTime();
          })
        : hydrated;
    return { total, rows: ranked.slice(input.skip, input.skip + input.take) };
  }

  static async listSent(input: {
    senderProfileId: string;
    skip: number;
    take: number;
    excludedReceiverIds?: string[];
  }) {
    const where = {
      senderProfileId: input.senderProfileId,
      isPass: false,
      ...(input.excludedReceiverIds?.length
        ? { receiverProfileId: { $nin: input.excludedReceiverIds } }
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
}
