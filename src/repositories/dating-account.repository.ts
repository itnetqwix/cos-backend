import { DatingAccount, DatingAccountRole, DatingSession, Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';

export class DatingAccountRepository {
  static async findByEmail(email: string): Promise<DatingAccount | null> {
    return prisma.datingAccount.findUnique({ where: { email } });
  }

  static async findById(id: string): Promise<DatingAccount | null> {
    return prisma.datingAccount.findUnique({ where: { id } });
  }

  static async create(data: {
    email: string;
    passwordHash: string;
    role?: DatingAccountRole;
  }): Promise<DatingAccount> {
    return prisma.datingAccount.create({ data });
  }
}

export class DatingSessionRepository {
  static async create(data: {
    id: string;
    accountId: string;
    expiresAt: Date;
  }): Promise<DatingSession> {
    return prisma.datingSession.create({ data });
  }

  static async findById(id: string): Promise<DatingSession | null> {
    return prisma.datingSession.findUnique({ where: { id } });
  }

  static async deleteById(id: string): Promise<void> {
    await prisma.datingSession.deleteMany({ where: { id } });
  }
}

export function isDatingUniqueEmail(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    String(error.meta?.target ?? '').includes('email')
  );
}
