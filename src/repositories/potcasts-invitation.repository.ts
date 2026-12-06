import {
  AccountStatus,
  PotcastsEpisodeStatus,
  PotcastsJoinStatus,
  Prisma,
  TesterStatus,
} from '@prisma/client';
import { prisma } from '../config/database.js';
import { ConflictError } from '../utils/response.js';
import { potcastsWaitingDisplayName } from './potcasts-guest.repository.js';

export interface InviteeRecord {
  id: string;
  name: string;
  email: string;
  accountStatus: AccountStatus;
  testerStatus: TesterStatus;
}

export interface SeatOccupant {
  seat: 'HOST' | 'GUEST';
  userId: string | null;
  email: string | null;
  source: 'legacy-host' | 'open-invite' | 'active-join';
}

const inviteeSelect = {
  id: true,
  name: true,
  email: true,
  accountStatus: true,
  testerStatus: true,
} as const;

export class PotcastsInvitationRepository {
  static findUserById(id: string) {
    return prisma.user.findUnique({ where: { id }, select: inviteeSelect });
  }

  static findUsersByEmail(normalizedEmail: string) {
    return prisma.user.findMany({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
      select: inviteeSelect,
      take: 2,
    });
  }

  static async occupants(episodeId: string): Promise<SeatOccupant[]> {
    const episode = await prisma.potcastsEpisode.findUnique({
      where: { id: episodeId },
      select: { hostUserId: true, host: { select: { email: true } } },
    });
    const seats: SeatOccupant[] = [];
    if (episode?.hostUserId) {
      seats.push({
        seat: 'HOST',
        userId: episode.hostUserId,
        email: episode.host?.email ?? null,
        source: 'legacy-host',
      });
    }
    const guestInvites = await prisma.potcastsInvitation.findMany({
      where: { episodeId, acceptedAt: null, revokedAt: null },
      select: { boundUserId: true, inviteEmail: true },
    });
    const hostInvites = await prisma.potcastsHostInvitation.findMany({
      where: { episodeId, acceptedAt: null, revokedAt: null },
      select: { boundUserId: true, inviteEmail: true },
    });
    const boundIds = [...guestInvites, ...hostInvites]
      .map((row) => row.boundUserId)
      .filter((id): id is string => Boolean(id));
    const boundUsers =
      boundIds.length === 0
        ? []
        : await prisma.user.findMany({
            where: { id: { in: boundIds } },
            select: { id: true, email: true },
          });
    const emailOf = new Map(boundUsers.map((user) => [user.id, user.email]));
    for (const row of guestInvites) {
      seats.push({
        seat: 'GUEST',
        userId: row.boundUserId,
        email:
          row.inviteEmail ??
          (row.boundUserId ? (emailOf.get(row.boundUserId) ?? null) : null),
        source: 'open-invite',
      });
    }
    for (const row of hostInvites) {
      seats.push({
        seat: 'HOST',
        userId: row.boundUserId,
        email:
          row.inviteEmail ??
          (row.boundUserId ? (emailOf.get(row.boundUserId) ?? null) : null),
        source: 'open-invite',
      });
    }
    const guestJoins = await prisma.potcastsJoinRequest.findMany({
      where: {
        episodeId,
        status: { in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
      },
      select: {
        guestIdentity: {
          select: { userId: true, contactEmail: true, user: { select: { email: true } } },
        },
      },
    });
    for (const row of guestJoins) {
      seats.push({
        seat: 'GUEST',
        userId: row.guestIdentity.userId,
        email: row.guestIdentity.user?.email ?? row.guestIdentity.contactEmail,
        source: 'active-join',
      });
    }
    const hostJoins = await prisma.potcastsHostJoinRequest.findMany({
      where: {
        episodeId,
        status: { in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
      },
      select: {
        hostIdentity: {
          select: { userId: true, contactEmail: true, user: { select: { email: true } } },
        },
      },
    });
    for (const row of hostJoins) {
      seats.push({
        seat: 'HOST',
        userId: row.hostIdentity.userId,
        email: row.hostIdentity.user?.email ?? row.hostIdentity.contactEmail,
        source: 'active-join',
      });
    }
    return seats;
  }

  static findHostByHash(tokenHash: string) {
    return prisma.potcastsHostInvitation.findUnique({ where: { tokenHash } });
  }

  static findHostPreview(tokenHash: string) {
    return prisma.potcastsHostInvitation.findUnique({
      where: { tokenHash },
      include: {
        episode: {
          select: { id: true, title: true, scheduledAt: true, status: true },
        },
        joinRequest: {
          select: {
            id: true,
            status: true,
            reason: true,
            hostIdentity: { select: { displayName: true } },
          },
        },
      },
    });
  }

  static listHostInvitations(episodeId: string) {
    return prisma.potcastsHostInvitation.findMany({
      where: { episodeId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        kind: true,
        boundUserId: true,
        inviteEmail: true,
        displayName: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        rotatedAt: true,
        createdAt: true,
      },
    });
  }

  static findActiveHostJoin(episodeId: string) {
    return prisma.potcastsHostJoinRequest.findFirst({
      where: {
        episodeId,
        status: { in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
      },
      include: {
        hostIdentity: {
          select: { displayName: true, kind: true, userId: true, contactEmail: true },
        },
      },
    });
  }

  static findLatestHostJoin(episodeId: string) {
    return prisma.potcastsHostJoinRequest.findFirst({
      where: { episodeId },
      orderBy: { createdAt: 'desc' },
      include: {
        hostIdentity: {
          select: { displayName: true, kind: true, userId: true, contactEmail: true },
        },
      },
    });
  }

  static listHostAssignments(userId: string) {
    return prisma.potcastsHostInvitation.findMany({
      where: { boundUserId: userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        episodeId: true,
        displayName: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        episode: {
          select: {
            id: true,
            title: true,
            scheduledAt: true,
            status: true,
            liveSession: { select: { status: true } },
          },
        },
        joinRequest: { select: { id: true, status: true, reason: true } },
      },
    });
  }

  static listLegacyHostEpisodes(userId: string) {
    return prisma.potcastsEpisode.findMany({
      where: { hostUserId: userId },
      orderBy: { scheduledAt: 'desc' },
      select: {
        id: true,
        title: true,
        scheduledAt: true,
        status: true,
        liveSession: { select: { status: true } },
      },
    });
  }

  static findHostJoinByInvitation(invitationId: string) {
    return prisma.potcastsHostJoinRequest.findUnique({
      where: { invitationId },
      include: {
        hostIdentity: true,
        episode: {
          select: { id: true, title: true, scheduledAt: true, status: true },
        },
      },
    });
  }

  static replaceHostSession(hostIdentityId: string, tokenHash: string, expiresAt: Date) {
    return prisma.potcastsHostSession.upsert({
      where: { hostIdentityId },
      update: { tokenHash, expiresAt },
      create: { hostIdentityId, tokenHash, expiresAt },
    });
  }

  static findHostForEpisode(id: string, episodeId: string) {
    return prisma.potcastsHostInvitation.findFirst({ where: { id, episodeId } });
  }

  static createHostInvitation(input: {
    episodeId: string;
    kind: 'LINK' | 'ADMIN_ASSIGNMENT';
    boundUserId: string | null;
    inviteEmail: string | null;
    displayName: string | null;
    tokenHash: string;
    expiresAt: Date;
    createdById: string;
  }) {
    return prisma.potcastsHostInvitation.create({ data: input });
  }

  static rotateHostInvitation(id: string, tokenHash: string, expiresAt: Date) {
    return prisma.potcastsHostInvitation.update({
      where: { id },
      data: { tokenHash, expiresAt, rotatedAt: new Date() },
    });
  }

  static revokeHostInvitation(id: string) {
    return prisma.potcastsHostInvitation.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }

  static findHostById(id: string) {
    return prisma.potcastsHostInvitation.findUnique({ where: { id } });
  }

  static findHostJoinBySession(tokenHash: string) {
    return prisma.potcastsHostSession.findUnique({
      where: { tokenHash },
      include: {
        hostIdentity: {
          include: {
            joinRequest: {
              include: {
                episode: {
                  select: { id: true, title: true, scheduledAt: true, status: true },
                },
              },
            },
          },
        },
      },
    });
  }

  static enterHostWaiting(input: {
    episodeId: string;
    invitationId: string;
    kind: 'REGISTERED' | 'EXTERNAL';
    userId: string | null;
    displayName: string;
    contactEmail: string | null;
    sessionHash: string;
    sessionExpiresAt: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT id FROM potcasts_episodes WHERE id = ${input.episodeId} FOR UPDATE`,
      );
      const active = await tx.potcastsHostJoinRequest.count({
        where: {
          episodeId: input.episodeId,
          status: { in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
        },
      });
      if (active > 0) throw new ConflictError('This episode already has a host');
      const claimed = await tx.potcastsHostInvitation.updateMany({
        where: { id: input.invitationId, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw new ConflictError('This invitation can no longer be used');
      const invitation = await tx.potcastsHostInvitation.findUnique({
        where: { id: input.invitationId },
        select: { displayName: true },
      });
      const identity = await tx.potcastsHostIdentity.create({
        data: {
          episodeId: input.episodeId,
          kind: input.kind,
          userId: input.userId,
          displayName: potcastsWaitingDisplayName(
            invitation?.displayName,
            input.displayName,
          ),
          contactEmail: input.contactEmail,
        },
      });
      await tx.potcastsHostInvitation.update({
        where: { id: input.invitationId },
        data: { hostIdentityId: identity.id },
      });
      const join = await tx.potcastsHostJoinRequest.create({
        data: {
          episodeId: input.episodeId,
          hostIdentityId: identity.id,
          invitationId: input.invitationId,
          status: PotcastsJoinStatus.WAITING,
        },
        include: {
          hostIdentity: true,
          episode: {
            select: { id: true, title: true, scheduledAt: true, status: true },
          },
        },
      });
      await tx.potcastsHostSession.create({
        data: {
          hostIdentityId: identity.id,
          tokenHash: input.sessionHash,
          expiresAt: input.sessionExpiresAt,
        },
      });
      return join;
    });
  }

  static async decideHost(input: {
    joinId: string;
    status: 'APPROVED' | 'REJECTED';
    approverUserId: string;
    reason: string | null;
  }) {
    return prisma.$transaction(async (tx) => {
      const current = await tx.potcastsHostJoinRequest.findUnique({
        where: { id: input.joinId },
        include: {
          hostIdentity: true,
          episode: { select: { hostUserId: true, status: true } },
        },
      });
      if (!current || current.status !== PotcastsJoinStatus.WAITING) return null;
      if (current.episode.status !== PotcastsEpisodeStatus.SCHEDULED) {
        throw new ConflictError('This episode is not open');
      }
      const changed = await tx.potcastsHostJoinRequest.updateMany({
        where: { id: input.joinId, status: PotcastsJoinStatus.WAITING },
        data: {
          status: input.status,
          approverUserId: input.approverUserId,
          approverKind: 'ADMIN',
          reason: input.reason,
          decidedAt: new Date(),
        },
      });
      if (changed.count !== 1) return null;
      if (input.status === 'APPROVED' && current.hostIdentity.userId) {
        if (
          current.episode.hostUserId &&
          current.episode.hostUserId !== current.hostIdentity.userId
        ) {
          throw new ConflictError('episode already has a host');
        }
        await tx.potcastsEpisode.update({
          where: { id: current.episodeId },
          data: { hostUserId: current.hostIdentity.userId },
        });
      }
      return tx.potcastsHostJoinRequest.findUnique({
        where: { id: input.joinId },
        include: { hostIdentity: true, episode: { select: { id: true, title: true } } },
      });
    });
  }

  static async recordNotice(input: {
    userId: string;
    episodeId: string;
    kind: string;
    message: string;
  }) {
    const existing = await prisma.potcastsEpisodeNotice.findFirst({
      where: { userId: input.userId, episodeId: input.episodeId, kind: input.kind },
    });
    const kept = keepExistingInviteNotice(existing, input.kind);
    if (kept) return kept;
    return prisma.potcastsEpisodeNotice.create({ data: input });
  }

  static listNotices(userId: string, take: number) {
    return prisma.potcastsEpisodeNotice.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  static countUnreadNotices(userId: string) {
    return prisma.potcastsEpisodeNotice.count({ where: { userId, readAt: null } });
  }

  static markNoticeRead(userId: string, id: string) {
    return prisma.potcastsEpisodeNotice.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  static findNotice(userId: string, id: string) {
    return prisma.potcastsEpisodeNotice.findFirst({
      where: { id, userId },
      select: { id: true },
    });
  }

  static markAllNoticesRead(userId: string) {
    return prisma.potcastsEpisodeNotice.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
  }
}

export function keepExistingInviteNotice<T>(existing: T | null, kind: string): T | null {
  if (!existing) return null;
  if (
    kind === 'HOST_INVITED' ||
    kind === 'GUEST_INVITED' ||
    kind === 'HOST_JOIN_READY' ||
    kind === 'GUEST_JOIN_READY'
  ) {
    return existing;
  }
  return null;
}

export function isMissingHostSeatStorage(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  return error.code === 'P2021' || error.code === 'P2022';
}
