import { randomUUID } from 'node:crypto';
import {
  DatingLivenessStatus,
  DatingOnboarding,
  DatingVerificationSession,
  Prisma,
} from '@prisma/client';
import { datingCol, datingId, hydrateDatingProfile } from './dating-mongo.js';

export class DatingOnboardingRepository {
  static async findByUserId(accountId: string): Promise<DatingOnboarding | null> {
    const row = await (await datingCol('dating_onboarding')).findOne({ accountId });
    return row ? (datingId(row) as unknown as DatingOnboarding) : null;
  }

  static async findByPhone(phoneE164: string): Promise<DatingOnboarding | null> {
    const row = await (await datingCol('dating_onboarding')).findOne({ phoneE164 });
    return row ? (datingId(row) as unknown as DatingOnboarding) : null;
  }

  static async ensure(
    userId: string,
    initial: { currentStep: string; answers: Prisma.InputJsonValue },
  ): Promise<DatingOnboarding> {
    const existing = await this.findByUserId(userId);
    if (existing) return existing;
    const now = new Date();
    const doc = {
      _id: randomUUID(),
      accountId: userId,
      userId: null,
      currentStep: initial.currentStep,
      answers: initial.answers,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await (await datingCol('dating_onboarding')).insertOne(doc);
      return datingId(doc) as unknown as DatingOnboarding;
    } catch {
      return (await this.findByUserId(userId))!;
    }
  }

  static async update(
    userId: string,
    data: Prisma.DatingOnboardingUpdateInput,
  ): Promise<DatingOnboarding> {
    const patch = Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    );
    await (
      await datingCol('dating_onboarding')
    ).updateOne({ accountId: userId }, { $set: { ...patch, updatedAt: new Date() } });
    return (await this.findByUserId(userId))!;
  }
}

export type DatingVerificationRecord = DatingVerificationSession;

export class DatingVerificationRepository {
  static async create(data: Prisma.DatingVerificationSessionUncheckedCreateInput) {
    const doc = { _id: data.id ?? randomUUID(), ...data, createdAt: new Date() };
    await (await datingCol('dating_verification_sessions')).insertOne(doc);
    return datingId(doc) as unknown as DatingVerificationSession;
  }

  static async findById(id: string) {
    const row = await (
      await datingCol('dating_verification_sessions')
    ).findOne({ _id: id });
    return row ? (datingId(row) as unknown as DatingVerificationSession) : null;
  }

  static async latestForProfile(profileId: string) {
    const row = await (
      await datingCol('dating_verification_sessions')
    ).findOne({ profileId }, { sort: { createdAt: -1 } });
    return row ? (datingId(row) as unknown as DatingVerificationSession) : null;
  }

  static async findByHandoffCodeHash(hash: string) {
    const row = await (
      await datingCol('dating_verification_sessions')
    ).findOne({
      handoffCodeHash: hash,
    });
    return row ? (datingId(row) as unknown as DatingVerificationSession) : null;
  }

  static async findByHandoffTokenHash(hash: string) {
    const row = await (
      await datingCol('dating_verification_sessions')
    ).findOne({
      handoffTokenHash: hash,
    });
    return row ? (datingId(row) as unknown as DatingVerificationSession) : null;
  }

  static async update(id: string, data: Prisma.DatingVerificationSessionUpdateInput) {
    const patch = Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    );
    await (
      await datingCol('dating_verification_sessions')
    ).updateOne({ _id: id }, { $set: patch });
    return (await this.findById(id))!;
  }

  static async expireOpen(profileId: string): Promise<void> {
    await (
      await datingCol('dating_verification_sessions')
    ).updateMany(
      { profileId, status: DatingLivenessStatus.PENDING },
      {
        $set: {
          status: DatingLivenessStatus.EXPIRED,
          handoffCodeHash: null,
          handoffTokenHash: null,
        },
      },
    );
  }

  static async listAwaitingReview(page: number, limit: number) {
    const where = { status: DatingLivenessStatus.PROCESSING, provider: 'manual' };
    const collection = await datingCol('dating_verification_sessions');
    const [docs, total] = await Promise.all([
      collection
        .find(where)
        .sort({ submittedAt: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),
      collection.countDocuments(where),
    ]);
    const items = await Promise.all(
      docs.map(async (row) => ({
        ...(datingId(row) as unknown as DatingVerificationSession),
        profile: await hydrateDatingProfile(String(row.profileId)),
      })),
    );
    return { items, total };
  }
}
