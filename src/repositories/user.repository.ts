import { AccountStatus, Prisma, Role } from '@prisma/client';
import { prisma } from '../config/database.js';
import { releaseComedyLikesForDeletedUser } from './comedy-like.repository.js';

const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  accountStatus: true,
  testerStatus: true,
  testerBio: true,
  reviewApprovalEnabled: true,
  avatarObjectKey: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export class UserRepository {
  static async markEmailVerified(userId: string) {
    return prisma.user.update({
      where: { id: userId },
      data: { emailVerifiedAt: new Date() },
    });
  }

  static async deleteById(userId: string) {
    return prisma.$transaction(async (tx) => {
      // Key-share lock so a concurrent comedy like cannot land and then
      // disappear in the user-row cascade without a count adjustment.
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
      await releaseComedyLikesForDeletedUser(tx, userId);
      return tx.user.delete({ where: { id: userId } });
    });
  }

  static async findByEmail(email: string) {
    return prisma.user.findUnique({
      where: { email },
    });
  }

  static async findById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: publicUserSelect,
    });
  }

  static async createCreator(data: {
    email: string;
    passwordHash: string;
    name: string;
  }) {
    return prisma.user.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        name: data.name,
        role: Role.CREATOR,
        emailVerifiedAt: null,
      },
      select: publicUserSelect,
    });
  }

  static async findMany(params: {
    skip: number;
    limit: number;
    role?: Role;
    search?: string;
  }) {
    const where: Prisma.UserWhereInput = {};

    if (params.role) {
      where.role = params.role;
    }

    if (params.search) {
      where.OR = [
        { name: { contains: params.search, mode: 'insensitive' } },
        { email: { contains: params.search, mode: 'insensitive' } },
      ];
    }

    const [users, totalCount] = await Promise.all([
      prisma.user.findMany({
        where,
        skip: params.skip,
        take: params.limit,
        orderBy: { createdAt: 'desc' },
        select: publicUserSelect,
      }),
      prisma.user.count({ where }),
    ]);

    return { users, totalCount };
  }

  static async listCreators() {
    const where: Prisma.UserWhereInput = { role: Role.CREATOR };
    const [users, totalCreators] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          ...publicUserSelect,
          _count: { select: { submissions: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);
    return { users, totalCreators };
  }

  static async findCreatorById(id: string) {
    return prisma.user.findFirst({
      where: { id, role: Role.CREATOR },
      select: publicUserSelect,
    });
  }

  /**
   * Live account gate for creator routes.
   * JWT claims do not include accountStatus, so a block applies immediately.
   */
  static async findAccountGate(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        role: true,
        accountStatus: true,
      },
    });
  }

  /** Tester and review-approver flags. Not part of the public user payload. */
  static async findReviewCapability(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        role: true,
        accountStatus: true,
        testerStatus: true,
        reviewApprovalEnabled: true,
      },
    });
  }

  static async updateAccountStatus(id: string, accountStatus: AccountStatus) {
    return prisma.user.update({
      where: { id },
      data: { accountStatus },
      select: publicUserSelect,
    });
  }

  /**
   * Updates only the authenticated user's own row.
   * Callers must pass the JWT user id, never a client-supplied user id.
   */
  static async updateOwnProfile(
    id: string,
    data: { name?: string; avatarObjectKey?: string | null },
  ) {
    return prisma.user.update({
      where: { id },
      data,
      select: publicUserSelect,
    });
  }

  /**
   * Safe preference retrieval for user intro and onboarding tracking.
   * Uses DB column when available, with in-memory resilient fallback.
   */
  static async getUserPreferences(id: string): Promise<{
    pledgeIntroSeenAt: Date | null;
    pledgeIntroVersion: string | null;
  }> {
    try {
      const user = await prisma.user.findUnique({
        where: { id },
        select: {
          pledgeIntroSeenAt: true,
          pledgeIntroVersion: true,
        },
      });
      if (user) {
        const mem = inMemoryUserPreferences.get(id);
        return {
          pledgeIntroSeenAt: user.pledgeIntroSeenAt ?? mem?.pledgeIntroSeenAt ?? null,
          pledgeIntroVersion: user.pledgeIntroVersion ?? mem?.pledgeIntroVersion ?? null,
        };
      }
    } catch {
      // In pre-migrated or disconnected environments, fallback safely
    }
    return (
      inMemoryUserPreferences.get(id) ?? {
        pledgeIntroSeenAt: null,
        pledgeIntroVersion: null,
      }
    );
  }

  /**
   * Safe preference update for user intro and onboarding tracking.
   */
  static async updatePassword(userId: string, passwordHash: string) {
    return prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
      select: publicUserSelect,
    });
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
      const updated = await prisma.user.update({
        where: { id },
        data: {
          ...(data.pledgeIntroSeenAt !== undefined
            ? { pledgeIntroSeenAt: data.pledgeIntroSeenAt }
            : {}),
          ...(data.pledgeIntroVersion !== undefined
            ? { pledgeIntroVersion: data.pledgeIntroVersion }
            : {}),
        },
        select: {
          pledgeIntroSeenAt: true,
          pledgeIntroVersion: true,
        },
      });
      return {
        pledgeIntroSeenAt: updated.pledgeIntroSeenAt,
        pledgeIntroVersion: updated.pledgeIntroVersion,
      };
    } catch {
      // Column migration pending or DB write deferred: return memory-persisted preference
      return next;
    }
  }
}

export const inMemoryUserPreferences = new Map<
  string,
  { pledgeIntroSeenAt: Date | null; pledgeIntroVersion: string | null }
>();
