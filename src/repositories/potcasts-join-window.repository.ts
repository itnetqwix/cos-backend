import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';

function isUnique(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export class PotcastsJoinWindowRepository {
  static listDue(earliest: Date, readyAt: Date) {
    return prisma.potcastsEpisode.findMany({
      where: {
        status: 'SCHEDULED',
        scheduledAt: { gte: earliest, lte: readyAt },
      },
      select: {
        id: true,
        title: true,
        scheduledAt: true,
        status: true,
        hostUserId: true,
        host: { select: { id: true, email: true, name: true } },
        liveSession: { select: { status: true } },
        hostJoinRequests: {
          where: { status: 'APPROVED' },
          select: {
            hostIdentity: {
              select: {
                userId: true,
                displayName: true,
                contactEmail: true,
                user: { select: { id: true, email: true, name: true } },
              },
            },
            invitation: {
              select: {
                acceptedAt: true,
                revokedAt: true,
                inviteEmail: true,
                boundUserId: true,
              },
            },
          },
        },
        joinRequests: {
          where: { status: 'APPROVED' },
          select: {
            guestIdentity: {
              select: {
                userId: true,
                displayName: true,
                contactEmail: true,
                user: { select: { id: true, email: true, name: true } },
              },
            },
            invitation: {
              select: {
                acceptedAt: true,
                revokedAt: true,
                inviteEmail: true,
                boundUserId: true,
              },
            },
          },
        },
      },
      take: 100,
    });
  }

  static async claim(input: {
    episodeId: string;
    seat: 'HOST' | 'GUEST';
    channel: 'EMAIL' | 'IN_APP';
    recipientKey: string;
    kind: string;
  }): Promise<boolean> {
    try {
      await prisma.potcastsDeliveryClaim.create({ data: input });
      return true;
    } catch (error) {
      if (isUnique(error)) return false;
      throw error;
    }
  }

  static release(input: {
    episodeId: string;
    seat: 'HOST' | 'GUEST';
    channel: 'EMAIL' | 'IN_APP';
    recipientKey: string;
    kind: string;
  }) {
    return prisma.potcastsDeliveryClaim.deleteMany({ where: input });
  }
}
