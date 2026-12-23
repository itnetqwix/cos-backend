import { randomUUID } from 'node:crypto';
import { getMongoDb } from '../config/mongodb.js';
import { withApiId } from '../utils/mongo-id.js';
import { UserRepository } from './user.repository.js';

type ResetDoc = {
  _id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
};

export interface CreateResetTokenData {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

async function tokens() {
  return (await getMongoDb()).collection<ResetDoc>('password_reset_tokens');
}

async function withUser(doc: ResetDoc | null) {
  if (!doc) return null;
  const user = await UserRepository.findById(doc.userId);
  const fullUser = user ? await UserRepository.findByEmail(user.email) : null;
  return { ...withApiId(doc), user: fullUser };
}

export class PasswordResetTokenRepository {
  static async create(data: CreateResetTokenData) {
    const doc: ResetDoc = {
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
    return withUser(doc);
  }

  static async findByTokenHash(tokenHash: string) {
    const doc = await (await tokens()).findOne({ tokenHash });
    return withUser(doc);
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
