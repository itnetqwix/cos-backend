import { Role } from '@prisma/client';
import { env } from '../config/env.js';
import { PotcastsGuestRepository } from '../repositories/potcasts-guest.repository.js';
import { PotcastsInvitationRepository } from '../repositories/potcasts-invitation.repository.js';
import {
  generateInvitationToken,
  hashInvitationToken,
  invitationTokenHashesMatch,
} from './zooteer-invitation-token.js';
import { PotcastsInvitationService } from './potcasts-invitation.service.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/response.js';
import { joinAllowed, participantWorkflow } from './potcasts-workflow.js';
import { PotcastsSessionRepository } from '../repositories/potcasts-session.repository.js';

const NAME_MAX = 80;

export function assertDisplayName(value: string): string {
  const name = value.trim();
  if (!name) throw new ValidationError('A display name is required');
  if (name.length > NAME_MAX) {
    throw new ValidationError(`Display name must be at most ${NAME_MAX} characters`);
  }
  return name;
}

export function assertContactEmail(value?: string | null): string | null {
  if (value == null || value.trim() === '') return null;
  const email = value.trim();
  if (email.length > 200 || !email.includes('@')) {
    throw new ValidationError('Contact email is invalid');
  }
  return email;
}

function inviteExpiry(): Date {
  return new Date(Date.now() + env.POTCASTS_INVITE_TTL_HOURS * 60 * 60 * 1000);
}

function publicInvite(
  row: {
    id: string;
    kind: string;
    boundUserId: string | null;
    inviteEmail?: string | null;
    displayName?: string | null;
    expiresAt: Date;
    acceptedAt: Date | null;
    revokedAt: Date | null;
    createdAt?: Date;
  },
  token?: string,
) {
  return {
    id: row.id,
    kind: row.kind,
    boundUserId: row.boundUserId,
    inviteEmail: row.inviteEmail ?? null,
    displayName: row.displayName ?? null,
    expiresAt: row.expiresAt,
    acceptedAt: row.acceptedAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    ...(token
      ? { token, joinPath: `/potcasts/join?token=${encodeURIComponent(token)}` }
      : {}),
  };
}

function guestInvitationState(row: {
  revokedAt: Date | null;
  acceptedAt: Date | null;
  expiresAt: Date;
}): 'open' | 'accepted' | 'revoked' | 'expired' {
  if (row.revokedAt) return 'revoked';
  if (row.acceptedAt) return 'accepted';
  if (row.expiresAt.getTime() <= Date.now()) return 'expired';
  return 'open';
}

async function requireOpenEpisode(episodeId: string) {
  const episode = await PotcastsGuestRepository.findEpisode(episodeId);
  if (!episode) throw new NotFoundError('Episode not found');
  if (episode.status === 'CANCELLED') {
    throw new ConflictError('This episode is cancelled');
  }
  if (episode.status !== 'SCHEDULED')
    throw new ConflictError('This episode is not open for guests');
  return episode;
}

export class PotcastsGuestService {
  static async revoke(invitationId: string, episodeId: string) {
    const rows = await PotcastsGuestRepository.listForEpisode(episodeId);
    const row = rows.find((item) => item.id === invitationId);
    if (!row) throw new NotFoundError('Invitation not found');
    if (row.acceptedAt)
      throw new ConflictError('An accepted invitation cannot be revoked');
    if (row.revokedAt) return row;
    const saved = await PotcastsGuestRepository.revokeInvitation(invitationId);
    return publicInvite(saved);
  }

  static async assignments(userId: string) {
    const rows = await PotcastsGuestRepository.listGuestAssignments(userId);
    const now = new Date();
    return {
      serverNow: now.toISOString(),
      items: rows.map((row) => {
        const workflowStatus = participantWorkflow({
          invitationStatus: guestInvitationState(row),
          joinStatus: row.joinRequest?.status ?? null,
          episodeStatus: row.episode.status,
          scheduledAt: row.episode.scheduledAt,
          sessionStatus: row.episode.liveSession?.status ?? null,
          now,
        });
        return {
          invitationId: row.id,
          episodeId: row.episodeId,
          title: row.episode.title,
          scheduledAt: row.episode.scheduledAt,
          episodeStatus: row.episode.status,
          invitationStatus: guestInvitationState(row),
          joinStatus: row.joinRequest?.status ?? null,
          reason: row.joinRequest?.reason ?? null,
          displayName: row.displayName,
          seat: 'GUEST' as const,
          sessionStatus: row.episode.liveSession?.status ?? null,
          workflowStatus,
          joinAllowed: joinAllowed(workflowStatus),
        };
      }),
    };
  }

  static async acceptByAccount(actor: { id: string; role: Role }, invitationId: string) {
    const invitation = await PotcastsGuestRepository.findInvitationById(invitationId);
    if (!invitation) throw new NotFoundError('Invitation not found');
    if (!invitation.boundUserId || invitation.boundUserId !== actor.id) {
      throw new ForbiddenError('Sign in as the invited guest');
    }
    if (invitation.revokedAt) throw new ConflictError('This invitation was revoked');
    const episode = await requireOpenEpisode(invitation.episodeId);
    const user = await PotcastsInvitationRepository.findUserById(actor.id);
    if (!user) throw new NotFoundError('User not found');
    const occupants = await PotcastsInvitationRepository.occupants(invitation.episodeId);
    if (occupants.some((row) => row.seat === 'HOST' && row.userId === actor.id)) {
      throw new ConflictError('the same person cannot occupy both seats');
    }
    if (invitation.acceptedAt) {
      const existing = await PotcastsGuestRepository.findGuestJoinByInvitation(
        invitation.id,
      );
      if (!existing) throw new ConflictError('This invitation was already used');
      return {
        join: {
          id: existing.id,
          episodeId: existing.episodeId,
          status: existing.status,
          displayName: existing.guestIdentity.displayName,
        },
        sessionToken: null,
      };
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
      throw new ConflictError('This invitation has expired');
    }
    const session = generateInvitationToken();
    const join = await PotcastsGuestRepository.enterWaiting({
      episodeId: episode.id,
      invitationId: invitation.id,
      kind: 'REGISTERED',
      userId: actor.id,
      displayName: user.name,
      contactEmail: invitation.inviteEmail,
      sessionHash: hashInvitationToken(session),
      sessionExpiresAt: inviteExpiry(),
    });
    return {
      join: {
        id: join.id,
        episodeId: join.episodeId,
        status: join.status,
        displayName: join.guestIdentity.displayName,
      },
      sessionToken: session,
    };
  }

  static async list(episodeId: string) {
    const episode = await PotcastsGuestRepository.findEpisode(episodeId);
    if (!episode) throw new NotFoundError('Episode not found');
    const [invitations, active, latestJoin] = await Promise.all([
      PotcastsGuestRepository.listForEpisode(episodeId),
      PotcastsGuestRepository.findActiveJoin(episodeId),
      PotcastsGuestRepository.findLatestJoin(episodeId),
    ]);
    return {
      invitations: invitations.map((row) => publicInvite(row)),
      activeJoin: active,
      latestJoin,
    };
  }

  static async redeem(
    token: string,
    actor: { id: string; role: Role } | null,
    displayName: string,
    contactEmail?: string | null,
  ) {
    const name = assertDisplayName(displayName);
    const email = assertContactEmail(contactEmail);
    const tokenHash = hashInvitationToken(token.trim());
    const invitation = await PotcastsGuestRepository.findInvitationByHash(tokenHash);
    if (!invitation || !invitationTokenHashesMatch(invitation.tokenHash, tokenHash)) {
      await PotcastsInvitationService.rejectHostToken(tokenHash);
      throw new NotFoundError('Invitation not found');
    }
    if (invitation.revokedAt) throw new ConflictError('This invitation was revoked');
    if (invitation.acceptedAt)
      throw new ConflictError('This invitation was already used');
    if (invitation.expiresAt.getTime() <= Date.now()) {
      throw new ConflictError('This invitation has expired');
    }
    const episode = await requireOpenEpisode(invitation.episodeId);
    if (invitation.boundUserId) {
      if (!actor || actor.id !== invitation.boundUserId) {
        throw new ForbiddenError('Sign in as the invited guest');
      }
    }
    const session = generateInvitationToken();
    const join = await PotcastsGuestRepository.enterWaiting({
      episodeId: episode.id,
      invitationId: invitation.id,
      kind: invitation.boundUserId ? 'REGISTERED' : 'EXTERNAL',
      userId: invitation.boundUserId,
      displayName: name,
      contactEmail: email,
      sessionHash: hashInvitationToken(session),
      sessionExpiresAt: inviteExpiry(),
    });
    return { join, sessionToken: session };
  }

  static async status(sessionToken: string) {
    const tokenHash = hashInvitationToken(sessionToken.trim());
    const session = await PotcastsGuestRepository.findJoinBySession(tokenHash);
    if (!session || !invitationTokenHashesMatch(session.tokenHash, tokenHash)) {
      throw new NotFoundError('Guest session not found');
    }
    if (session.expiresAt.getTime() <= Date.now())
      throw new ConflictError('This guest session has expired');
    const join = session.guestIdentity.joinRequest;
    if (!join) throw new NotFoundError('Waiting room entry not found');
    const episode = await PotcastsGuestRepository.findEpisode(join.episodeId);
    const live = await PotcastsSessionRepository.findByEpisode(join.episodeId);
    const now = new Date();
    const workflowStatus = participantWorkflow({
      invitationStatus: join.invitation
        ? guestInvitationState(join.invitation)
        : 'accepted',
      joinStatus: join.status,
      episodeStatus: episode?.status ?? 'SCHEDULED',
      scheduledAt: episode?.scheduledAt ?? now,
      sessionStatus: live?.status ?? null,
      now,
    });
    return {
      ...join,
      sessionStatus: live?.status ?? null,
      workflowStatus,
      joinAllowed: joinAllowed(workflowStatus),
      serverNow: now.toISOString(),
      scheduledAt: episode?.scheduledAt ?? null,
    };
  }

  static async decide(
    actor: { id: string; role: Role },
    joinId: string,
    decision: 'APPROVE' | 'REJECT',
    reason?: string | null,
  ) {
    const join = await PotcastsGuestRepository.findJoinById(joinId);
    if (!join) throw new NotFoundError('Waiting room entry not found');
    if (join.episode.status !== 'SCHEDULED') {
      throw new ConflictError('This episode is not open for guests');
    }
    const isAdmin = actor.role === Role.ADMIN;
    const isHost = join.episode.hostUserId === actor.id;
    if (!isAdmin && !isHost) throw new ForbiddenError('You cannot review this guest');
    if (decision === 'REJECT' && !reason?.trim()) {
      throw new ValidationError('A rejection reason is required');
    }
    const saved = await PotcastsGuestRepository.decide({
      joinId,
      status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
      approverUserId: actor.id,
      approverKind: isAdmin ? 'ADMIN' : 'HOST',
      reason: reason?.trim() || null,
    });
    if (!saved) throw new NotFoundError('Waiting room entry not found');
    return saved;
  }

  static hostQueue(hostUserId: string) {
    return PotcastsGuestRepository.listHostWaiting(hostUserId);
  }
}
