import { randomUUID } from 'node:crypto';
import { getMongoDb } from '../config/mongodb.js';
import { withApiId } from '../utils/mongo-id.js';

type VerifyDoc = {
  _id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
};

async function tokens() {
  return (await getMongoDb()).collection<VerifyDoc>('email_verification_tokens');
}

export class EmailVerificationTokenRepository {
  static async create(data: { userId: string; tokenHash: string; expiresAt: Date }) {
    const doc: VerifyDoc = {
      _id: randomUUID(),
      userId: data.userId,
      tokenHash: data.tokenHash,
      expiresAt: data.expiresAt,
      usedAt: null,
      createdAt: new Date(),
    };
    await (await tokens()).insertOne(doc);
    return withApiId(doc);
  }

  static async findValidByTokenHash(tokenHash: string) {
    const doc = await (
      await tokens()
    ).findOne({
      tokenHash,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    });
    return doc ? withApiId(doc) : null;
  }

  static async invalidateAllForUser(userId: string) {
    return (await tokens()).updateMany(
      { userId, usedAt: null },
      { $set: { usedAt: new Date() } },
    );
  }

  static async markUsed(id: string) {
    const doc = await (
      await tokens()
    ).findOneAndUpdate(
      { _id: id },
      { $set: { usedAt: new Date() } },
      { returnDocument: 'after' },
    );
    return doc ? withApiId(doc) : null;
  }
}
