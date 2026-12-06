import { PotcastsEpisodeStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { ConflictError } from '../utils/response.js';

const episodeInclude = {
  host: { select: { id: true, name: true, email: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  audits: { orderBy: { createdAt: 'asc' as const } },
  liveSession: { select: { status: true } },
} satisfies Prisma.PotcastsEpisodeInclude;

export class PotcastsEpisodeRepository {
  static list() {
    return prisma.potcastsEpisode.findMany({
      include: episodeInclude,
      orderBy: { scheduledAt: 'asc' },
    });
  }

  static findById(id: string) {
    return prisma.potcastsEpisode.findUnique({
      where: { id },
      include: episodeInclude,
    });
  }

  static listEligibleHosts() {
    return prisma.potcastsHostEligibility.findMany({
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { grantedAt: 'asc' },
    });
  }

  static findEligibility(userId: string) {
    return prisma.potcastsHostEligibility.findUnique({ where: { userId } });
  }

  static create(input: {
    title: string;
    description: string | null;
    scheduledAt: Date;
    durationMinutes: number;
    createdById: string;
  }) {
    return prisma.potcastsEpisode.create({
      data: {
        title: input.title,
        description: input.description,
        scheduledAt: input.scheduledAt,
        durationMinutes: input.durationMinutes,
        createdById: input.createdById,
        status: PotcastsEpisodeStatus.SCHEDULED,
        audits: {
          create: {
            actorUserId: input.createdById,
            action: 'CREATE',
            previousStatus: PotcastsEpisodeStatus.SCHEDULED,
            newStatus: PotcastsEpisodeStatus.SCHEDULED,
          },
        },
      },
      include: episodeInclude,
    });
  }

  static update(input: {
    episodeId: string;
    actorUserId: string;
    title: string;
    description: string | null;
    scheduledAt: Date;
    durationMinutes: number;
  }) {
    return prisma.$transaction(async (tx) => {
      const changed = await tx.potcastsEpisode.updateMany({
        where: { id: input.episodeId, status: PotcastsEpisodeStatus.SCHEDULED },
        data: {
          title: input.title,
          description: input.description,
          scheduledAt: input.scheduledAt,
          durationMinutes: input.durationMinutes,
        },
      });
      if (changed.count !== 1) {
        throw new ConflictError('A cancelled episode cannot be changed');
      }
      await tx.potcastsEpisodeAudit.create({
        data: {
          episodeId: input.episodeId,
          actorUserId: input.actorUserId,
          action: 'UPDATE',
          previousStatus: PotcastsEpisodeStatus.SCHEDULED,
          newStatus: PotcastsEpisodeStatus.SCHEDULED,
        },
      });
      return tx.potcastsEpisode.findUniqueOrThrow({
        where: { id: input.episodeId },
        include: episodeInclude,
      });
    });
  }

  static cancel(input: {
    episodeId: string;
    actorUserId: string;
    hostUserId: string | null;
    reason: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const changed = await tx.potcastsEpisode.updateMany({
        where: { id: input.episodeId, status: PotcastsEpisodeStatus.SCHEDULED },
        data: {
          status: PotcastsEpisodeStatus.CANCELLED,
          cancelledAt: new Date(),
        },
      });
      if (changed.count !== 1) {
        throw new ConflictError('A cancelled episode cannot be changed');
      }
      await tx.potcastsEpisodeAudit.create({
        data: {
          episodeId: input.episodeId,
          actorUserId: input.actorUserId,
          action: 'CANCEL',
          previousStatus: PotcastsEpisodeStatus.SCHEDULED,
          newStatus: PotcastsEpisodeStatus.CANCELLED,
          reason: input.reason,
        },
      });
      if (input.hostUserId) {
        await tx.potcastsEpisodeNotice.create({
          data: {
            userId: input.hostUserId,
            episodeId: input.episodeId,
            kind: 'CANCELLED',
            message: input.reason,
          },
        });
      }
      return tx.potcastsEpisode.findUniqueOrThrow({
        where: { id: input.episodeId },
        include: episodeInclude,
      });
    });
  }

  static assignHost(input: {
    episodeId: string;
    actorUserId: string;
    hostUserId: string;
    previousHostUserId: string | null;
  }) {
    return prisma.$transaction(async (tx) => {
      const changed = await tx.potcastsEpisode.updateMany({
        where: { id: input.episodeId, status: PotcastsEpisodeStatus.SCHEDULED },
        data: { hostUserId: input.hostUserId },
      });
      if (changed.count !== 1) {
        throw new ConflictError('A cancelled episode cannot be changed');
      }
      await tx.potcastsEpisodeAudit.create({
        data: {
          episodeId: input.episodeId,
          actorUserId: input.actorUserId,
          action: 'ASSIGN_HOST',
          previousStatus: PotcastsEpisodeStatus.SCHEDULED,
          newStatus: PotcastsEpisodeStatus.SCHEDULED,
          metadata: {
            previousHostUserId: input.previousHostUserId,
            hostUserId: input.hostUserId,
          },
        },
      });
      await tx.potcastsEpisodeNotice.create({
        data: {
          userId: input.hostUserId,
          episodeId: input.episodeId,
          kind: 'ASSIGNED',
          message: 'You were assigned as the host of a scheduled episode.',
        },
      });
      return tx.potcastsEpisode.findUniqueOrThrow({
        where: { id: input.episodeId },
        include: episodeInclude,
      });
    });
  }
}
