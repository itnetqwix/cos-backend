import {
  DatingLivenessStatus,
  DatingOnboarding,
  DatingVerificationSession,
  Prisma,
} from '@prisma/client';
import { prisma } from '../config/database.js';

export class DatingOnboardingRepository {
  /** `accountId` is the Hippie Mates account. Legacy rows keyed only by userId are not returned. */
  static async findByUserId(accountId: string): Promise<DatingOnboarding | null> {
    return prisma.datingOnboarding.findUnique({ where: { accountId } });
  }

  static async findByPhone(phoneE164: string): Promise<DatingOnboarding | null> {
    return prisma.datingOnboarding.findUnique({ where: { phoneE164 } });
  }

  /** Idempotent: concurrent first visits resolve to the same row. */
  static async ensure(
    userId: string,
    initial: { currentStep: string; answers: Prisma.InputJsonValue },
  ): Promise<DatingOnboarding> {
    return prisma.datingOnboarding.upsert({
      where: { accountId: userId },
      update: {},
      create: {
        accountId: userId,
        userId: null,
        currentStep: initial.currentStep,
        answers: initial.answers,
      },
    });
  }

  static async update(
    userId: string,
    data: Prisma.DatingOnboardingUpdateInput,
  ): Promise<DatingOnboarding> {
    return prisma.datingOnboarding.update({ where: { accountId: userId }, data });
  }
}

export type DatingVerificationRecord = DatingVerificationSession;

export class DatingVerificationRepository {
  static async create(
    data: Prisma.DatingVerificationSessionUncheckedCreateInput,
  ): Promise<DatingVerificationSession> {
    return prisma.datingVerificationSession.create({ data });
  }

  static async findById(id: string): Promise<DatingVerificationSession | null> {
    return prisma.datingVerificationSession.findUnique({ where: { id } });
  }

  static async latestForProfile(
    profileId: string,
  ): Promise<DatingVerificationSession | null> {
    return prisma.datingVerificationSession.findFirst({
      where: { profileId },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async findByHandoffCodeHash(
    hash: string,
  ): Promise<DatingVerificationSession | null> {
    return prisma.datingVerificationSession.findUnique({
      where: { handoffCodeHash: hash },
    });
  }

  static async findByHandoffTokenHash(
    hash: string,
  ): Promise<DatingVerificationSession | null> {
    return prisma.datingVerificationSession.findUnique({
      where: { handoffTokenHash: hash },
    });
  }

  static async update(
    id: string,
    data: Prisma.DatingVerificationSessionUpdateInput,
  ): Promise<DatingVerificationSession> {
    return prisma.datingVerificationSession.update({ where: { id }, data });
  }

  /** Retires open attempts so only one session per profile can accept captures. */
  static async expireOpen(profileId: string): Promise<void> {
    await prisma.datingVerificationSession.updateMany({
      where: { profileId, status: DatingLivenessStatus.PENDING },
      data: {
        status: DatingLivenessStatus.EXPIRED,
        handoffCodeHash: null,
        handoffTokenHash: null,
      },
    });
  }

  static async listAwaitingReview(page: number, limit: number) {
    const where = { status: DatingLivenessStatus.PROCESSING, provider: 'manual' };
    const [items, total] = await prisma.$transaction([
      prisma.datingVerificationSession.findMany({
        where,
        orderBy: { submittedAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          profile: {
            select: {
              id: true,
              displayName: true,
              photos: { orderBy: { sortOrder: 'asc' } },
            },
          },
        },
      }),
      prisma.datingVerificationSession.count({ where }),
    ]);
    return { items, total };
  }
}
