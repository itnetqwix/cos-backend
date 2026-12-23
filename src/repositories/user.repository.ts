import { randomUUID } from 'node:crypto';
import { AccountStatus, Role, TesterStatus } from '@prisma/client';
import type { Filter } from 'mongodb';
import { CASE_INSENSITIVE_COLLATION, getMongoDb } from '../config/mongodb.js';
import { ConflictError } from '../utils/response.js';
import { isDuplicateKeyError, withApiId } from '../utils/mongo-id.js';

type UserDoc = {
  _id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: Role;
  accountStatus: AccountStatus;
  testerStatus: TesterStatus;
  testerBio: string | null;
  reviewApprovalEnabled: boolean;
  avatarObjectKey: string | null;
  emailVerifiedAt: Date | null;
  pledgeIntroSeenAt: Date | null;
  pledgeIntroVersion: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const publicProjection = {
  email: 1,
  name: 1,
  role: 1,
  accountStatus: 1,
  testerStatus: 1,
  testerBio: 1,
  reviewApprovalEnabled: 1,
  avatarObjectKey: 1,
  createdAt: 1,
  updatedAt: 1,
} as const;

async function users() {
  return (await getMongoDb()).collection<UserDoc>('users');
}

function publicUser(doc: UserDoc) {
  return withApiId({
    _id: doc._id,
    email: doc.email,
    name: doc.name,
    role: doc.role,
    accountStatus: doc.accountStatus,
    testerStatus: doc.testerStatus,
    testerBio: doc.testerBio ?? null,
    reviewApprovalEnabled: doc.reviewApprovalEnabled,
    avatarObjectKey: doc.avatarObjectKey ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  });
}

export class UserRepository {
  static async markEmailVerified(userId: string) {
    const result = await (
      await users()
    ).findOneAndUpdate(
      { _id: userId },
      { $set: { emailVerifiedAt: new Date(), updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    return result ? withApiId(result) : null;
  }

  static async deleteById(userId: string) {
    const db = await getMongoDb();
    const session = db.client.startSession();
    try {
      let deleted: UserDoc | null = null;
      await session.withTransaction(async () => {
        deleted = await db
          .collection<UserDoc>('users')
          .findOneAndDelete({ _id: userId }, { session });
        await db
          .collection('email_verification_tokens')
          .deleteMany({ userId }, { session });
        await db.collection('password_reset_tokens').deleteMany({ userId }, { session });
        await db
          .collection('creator_activity_logs')
          .deleteMany({ creatorId: userId }, { session });
      });
      return deleted ? withApiId(deleted) : null;
    } finally {
      await session.endSession();
    }
  }

  static async findByEmail(email: string) {
    const doc = await (
      await users()
    ).findOne({ email }, { collation: CASE_INSENSITIVE_COLLATION });
    return doc ? withApiId(doc) : null;
  }

  static async findById(id: string) {
    const doc = await (
      await users()
    ).findOne({ _id: id }, { projection: publicProjection });
    return doc ? publicUser(doc as UserDoc) : null;
  }

  static async createCreator(data: {
    email: string;
    passwordHash: string;
    name: string;
  }) {
    const now = new Date();
    const doc: UserDoc = {
      _id: randomUUID(),
      email: data.email,
      passwordHash: data.passwordHash,
      name: data.name,
      role: Role.CREATOR,
      accountStatus: AccountStatus.ACTIVE,
      testerStatus: TesterStatus.NOT_VERIFIED,
      testerBio: null,
      reviewApprovalEnabled: false,
      avatarObjectKey: null,
      emailVerifiedAt: null,
      pledgeIntroSeenAt: null,
      pledgeIntroVersion: null,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await (await users()).insertOne(doc);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('User with this email already exists');
      }
      throw error;
    }
    return publicUser(doc);
  }

  static async findMany(params: {
    skip: number;
    limit: number;
    role?: Role;
    search?: string;
  }) {
    const where: Filter<UserDoc> = {};
    if (params.role) where.role = params.role;
    if (params.search) {
      const escaped = params.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      where.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }

    const collection = await users();
    const [docs, totalCount] = await Promise.all([
      collection
        .find(where, { projection: publicProjection })
        .sort({ createdAt: -1 })
        .skip(params.skip)
        .limit(params.limit)
        .toArray(),
      collection.countDocuments(where),
    ]);

    return { users: docs.map((doc) => publicUser(doc as UserDoc)), totalCount };
  }

  static async listCreators() {
    const db = await getMongoDb();
    const where = { role: Role.CREATOR };
    const [docs, totalCreators] = await Promise.all([
      db
        .collection<UserDoc>('users')
        .find(where, { projection: publicProjection })
        .sort({ createdAt: -1 })
        .toArray(),
      db.collection('users').countDocuments(where),
    ]);

    const usersWithCounts = await Promise.all(
      docs.map(async (doc) => ({
        ...publicUser(doc as UserDoc),
        _count: {
          submissions: await db.collection('submissions').countDocuments({
            creatorId: doc._id,
          }),
        },
      })),
    );
    return { users: usersWithCounts, totalCreators };
  }

  static async findCreatorById(id: string) {
    const doc = await (
      await users()
    ).findOne({ _id: id, role: Role.CREATOR }, { projection: publicProjection });
    return doc ? publicUser(doc as UserDoc) : null;
  }

  static async findAccountGate(id: string) {
    const doc = await (
      await users()
    ).findOne({ _id: id }, { projection: { role: 1, accountStatus: 1 } });
    return doc ? { id: doc._id, role: doc.role, accountStatus: doc.accountStatus } : null;
  }

  static async findReviewCapability(id: string) {
    const doc = await (
      await users()
    ).findOne(
      { _id: id },
      {
        projection: {
          role: 1,
          accountStatus: 1,
          testerStatus: 1,
          reviewApprovalEnabled: 1,
        },
      },
    );
    return doc
      ? {
          id: doc._id,
          role: doc.role,
          accountStatus: doc.accountStatus,
          testerStatus: doc.testerStatus,
          reviewApprovalEnabled: doc.reviewApprovalEnabled,
        }
      : null;
  }

  static async updateAccountStatus(id: string, accountStatus: AccountStatus) {
    const doc = await (
      await users()
    ).findOneAndUpdate(
      { _id: id },
      { $set: { accountStatus, updatedAt: new Date() } },
      { returnDocument: 'after', projection: publicProjection },
    );
    return doc ? publicUser(doc as UserDoc) : null;
  }

  static async updateOwnProfile(
    id: string,
    data: { name?: string; avatarObjectKey?: string | null },
  ) {
    const doc = await (
      await users()
    ).findOneAndUpdate(
      { _id: id },
      { $set: { ...data, updatedAt: new Date() } },
      { returnDocument: 'after', projection: publicProjection },
    );
    return doc ? publicUser(doc as UserDoc) : null;
  }

  static async getUserPreferences(id: string): Promise<{
    pledgeIntroSeenAt: Date | null;
    pledgeIntroVersion: string | null;
  }> {
    try {
      const user = await (
        await users()
      ).findOne(
        { _id: id },
        { projection: { pledgeIntroSeenAt: 1, pledgeIntroVersion: 1 } },
      );
      if (user) {
        const mem = inMemoryUserPreferences.get(id);
        return {
          pledgeIntroSeenAt: user.pledgeIntroSeenAt ?? mem?.pledgeIntroSeenAt ?? null,
          pledgeIntroVersion: user.pledgeIntroVersion ?? mem?.pledgeIntroVersion ?? null,
        };
      }
    } catch {
      // Keep the existing in-memory fallback if Mongo is unavailable.
    }
    return (
      inMemoryUserPreferences.get(id) ?? {
        pledgeIntroSeenAt: null,
        pledgeIntroVersion: null,
      }
    );
  }

  static async updatePassword(userId: string, passwordHash: string) {
    const doc = await (
      await users()
    ).findOneAndUpdate(
      { _id: userId },
      { $set: { passwordHash, updatedAt: new Date() } },
      { returnDocument: 'after', projection: publicProjection },
    );
    return doc ? publicUser(doc as UserDoc) : null;
  }

  static async updateUserPreferences(
    id: string,
    data: { pledgeIntroSeenAt?: Date | null; pledgeIntroVersion?: string | null },
  ): Promise<{
    pledgeIntroSeenAt: Date | null;
    pledgeIntroVersion: string | null;
  }> {
    const current = inMemoryUserPreferences.get(id) ?? {
      pledgeIntroSeenAt: null,
      pledgeIntroVersion: null,
    };
    const next = {
      pledgeIntroSeenAt:
        data.pledgeIntroSeenAt !== undefined
          ? data.pledgeIntroSeenAt
          : current.pledgeIntroSeenAt,
      pledgeIntroVersion:
        data.pledgeIntroVersion !== undefined
          ? data.pledgeIntroVersion
          : current.pledgeIntroVersion,
    };
    inMemoryUserPreferences.set(id, next);

    try {
      const updated = await (
        await users()
      ).findOneAndUpdate(
        { _id: id },
        {
          $set: {
            ...(data.pledgeIntroSeenAt !== undefined
              ? { pledgeIntroSeenAt: data.pledgeIntroSeenAt }
              : {}),
            ...(data.pledgeIntroVersion !== undefined
              ? { pledgeIntroVersion: data.pledgeIntroVersion }
              : {}),
            updatedAt: new Date(),
          },
        },
        {
          returnDocument: 'after',
          projection: { pledgeIntroSeenAt: 1, pledgeIntroVersion: 1 },
        },
      );
      if (!updated) return next;
      return {
        pledgeIntroSeenAt: updated.pledgeIntroSeenAt ?? null,
        pledgeIntroVersion: updated.pledgeIntroVersion ?? null,
      };
    } catch {
      return next;
    }
  }
}

export const inMemoryUserPreferences = new Map<
  string,
  { pledgeIntroSeenAt: Date | null; pledgeIntroVersion: string | null }
>();
