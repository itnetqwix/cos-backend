import { PotcastsEpisodeStatus, PotcastsJoinStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { ConflictError } from '../utils/response.js';

/** Keeps an external name entered by admin when the guest accepts. */
export function potcastsWaitingDisplayName(
  stored: string | null | undefined,
  submitted: string,
): string {
  const kept = stored?.trim();
  return kept || submitted;
}

const joinInclude = {
  guestIdentity: true,
  invitation: {
    select: {
      id: true,
      kind: true,
      boundUserId: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
    },
  },
  approver: { select: { id: true, name: true } },
} satisfies Prisma.PotcastsJoinRequestInclude;

export class PotcastsGuestRepository {
  static findEpisode(id: string) {
    return prisma.potcastsEpisode.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        status: true,
        hostUserId: true,
        scheduledAt: true,
      },
    });
  }

  static findUser(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, role: true },
    });
  }

  static findOpenInvitation(episodeId: string) {
    return prisma.potcastsInvitation.findFirst({
      where: { episodeId, acceptedAt: null, revokedAt: null },
    });
  }

  static findLatestJoin(episodeId: string) {
    return prisma.potcastsJoinRequest.findFirst({
      where: { episodeId },
      orderBy: { createdAt: 'desc' },
      include: joinInclude,
    });
  }

  static findActiveJoin(episodeId: string) {
    return prisma.potcastsJoinRequest.findFirst({
      where: {
        episodeId,
        status: { in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
      },
      include: joinInclude,
    });
  }

  static createInvitation(input: {
    episodeId: string;
    kind: 'LINK' | 'ADMIN_ASSIGNMENT';
    boundUserId: string | null;
    inviteEmail: string | null;
    displayName: string | null;
    tokenHash: string;
    expiresAt: Date;
    createdById: string;
  }) {
    return prisma.potcastsInvitation.create({ data: input });
  }

  static rotateInvitation(id: string, tokenHash: string, expiresAt: Date) {
    return prisma.potcastsInvitation.update({
      where: { id },
      data: { tokenHash, expiresAt, rotatedAt: new Date() },
    });
  }

  static findInvitationForEpisode(id: string, episodeId: string) {
    return prisma.potcastsInvitation.findFirst({ where: { id, episodeId } });
  }

  static revokeInvitation(id: string) {
    return prisma.potcastsInvitation.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }

  static findInvitationById(id: string) {
    return prisma.potcastsInvitation.findUnique({ where: { id } });
  }

  static listGuestAssignments(userId: string) {
    return prisma.potcastsInvitation.findMany({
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

  static findGuestJoinByInvitation(invitationId: string) {
    return prisma.potcastsJoinRequest.findUnique({
      where: { invitationId },
      include: { guestIdentity: true },
    });
  }

  static findInvitationByHash(tokenHash: string) {
    return prisma.potcastsInvitation.findUnique({ where: { tokenHash } });
  }

  static findInvitationPreview(tokenHash: string) {
    return prisma.potcastsInvitation.findUnique({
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
            guestIdentity: { select: { displayName: true } },
          },
        },
      },
    });
  }

  static listForEpisode(episodeId: string) {
    return prisma.potcastsInvitation.findMany({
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
        createdAt: true,
      },
    });
  }

  static enterWaiting(input: {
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
      const episode = await tx.potcastsEpisode.findUnique({
        where: { id: input.episodeId },
        select: { status: true },
      });
      if (!episode || episode.status !== PotcastsEpisodeStatus.SCHEDULED) {
        throw new ConflictError('This episode is not open for guests');
      }
      const active = await tx.potcastsJoinRequest.count({
        where: {
          episodeId: input.episodeId,
          status: { in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
        },
      });
      if (active > 0) throw new ConflictError('This episode already has a guest');
      const claimed = await tx.potcastsInvitation.updateMany({
        where: { id: input.invitationId, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw new ConflictError('This invitation can no longer be used');
      const invitation = await tx.potcastsInvitation.findUnique({
        where: { id: input.invitationId },
        select: { displayName: true },
      });
      const identity = await tx.potcastsGuestIdentity.create({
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
      await tx.potcastsInvitation.update({
        where: { id: input.invitationId },
        data: { guestIdentityId: identity.id },
      });
      const join = await tx.potcastsJoinRequest.create({
        data: {
          episodeId: input.episodeId,
          guestIdentityId: identity.id,
          invitationId: input.invitationId,
          status: PotcastsJoinStatus.WAITING,
        },
        include: joinInclude,
      });
      await tx.potcastsGuestSession.create({
        data: {
          guestIdentityId: identity.id,
          tokenHash: input.sessionHash,
          expiresAt: input.sessionExpiresAt,
        },
      });
      return join;
    });
  }

  static findJoinBySession(tokenHash: string) {
    return prisma.potcastsGuestSession.findUnique({
      where: { tokenHash },
      include: { guestIdentity: { include: { joinRequest: { include: joinInclude } } } },
    });
  }

  static findJoinById(id: string) {
    return prisma.potcastsJoinRequest.findUnique({
      where: { id },
      include: {
        ...joinInclude,
        episode: { select: { id: true, status: true, hostUserId: true, title: true } },
      },
    });
  }

  static decide(input: {
    joinId: string;
    status: 'APPROVED' | 'REJECTED';
    approverUserId: string;
    approverKind: 'HOST' | 'ADMIN';
    reason: string | null;
  }) {
    return prisma.$transaction(async (tx) => {
      const current = await tx.potcastsJoinRequest.findUnique({
        where: { id: input.joinId },
        select: { episodeId: true, status: true },
      });
      if (!current) return null;
      await tx.$executeRaw(
        Prisma.sql`SELECT id FROM potcasts_episodes WHERE id = ${current.episodeId} FOR UPDATE`,
      );
      const changed = await tx.potcastsJoinRequest.updateMany({
        where: { id: input.joinId, status: PotcastsJoinStatus.WAITING },
        data: {
          status: input.status,
          approverUserId: input.approverUserId,
          approverKind: input.approverKind,
          reason: input.reason,
          decidedAt: new Date(),
        },
      });
      if (changed.count !== 1) throw new ConflictError('This guest is no longer waiting');
      return tx.potcastsJoinRequest.findUniqueOrThrow({
        where: { id: input.joinId },
        include: joinInclude,
      });
    });
  }

  static listHostWaiting(hostUserId: string) {
    return prisma.potcastsJoinRequest.findMany({
      where: {
        status: PotcastsJoinStatus.WAITING,
        episode: { hostUserId, status: PotcastsEpisodeStatus.SCHEDULED },
      },
      include: {
        ...joinInclude,
        episode: { select: { id: true, title: true, hostUserId: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }
}
