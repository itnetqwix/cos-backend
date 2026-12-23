import { randomUUID } from 'node:crypto';
import { DatingAccount, DatingAccountRole, DatingSession } from '@prisma/client';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { datingCol, datingId } from './dating-mongo.js';

export class DatingAccountRepository {
  static async findByEmail(email: string): Promise<DatingAccount | null> {
    const row = await (await datingCol('dating_accounts')).findOne({ email });
    return row ? (datingId(row) as unknown as DatingAccount) : null;
  }

  static async findById(id: string): Promise<DatingAccount | null> {
    const row = await (await datingCol('dating_accounts')).findOne({ _id: id });
    return row ? (datingId(row) as unknown as DatingAccount) : null;
  }

  static async create(data: {
    email: string;
    passwordHash: string;
    role?: DatingAccountRole;
  }): Promise<DatingAccount> {
    const now = new Date();
    const doc = {
      _id: randomUUID(),
      email: data.email,
      passwordHash: data.passwordHash,
      role: data.role ?? DatingAccountRole.MEMBER,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };
    await (await datingCol('dating_accounts')).insertOne(doc);
    return datingId(doc) as unknown as DatingAccount;
  }
}

export class DatingSessionRepository {
  static async create(data: {
    id: string;
    accountId: string;
    expiresAt: Date;
  }): Promise<DatingSession> {
    const doc = {
      _id: data.id,
      accountId: data.accountId,
      expiresAt: data.expiresAt,
      createdAt: new Date(),
    };
    await (await datingCol('dating_sessions')).insertOne(doc);
    return datingId(doc) as unknown as DatingSession;
  }

  static async findById(id: string): Promise<DatingSession | null> {
    const row = await (await datingCol('dating_sessions')).findOne({ _id: id });
    return row ? (datingId(row) as unknown as DatingSession) : null;
  }

  static async deleteById(id: string): Promise<void> {
    await (await datingCol('dating_sessions')).deleteMany({ _id: id });
  }
}

export function isDatingUniqueEmail(error: unknown): boolean {
  return isDuplicateKeyError(error);
}
