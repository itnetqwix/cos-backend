import { AccountStatus, TesterStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { HTTP_STATUS } from '../config/constants.js';
import { PotcastsGuestRepository } from '../repositories/potcasts-guest.repository.js';
import { PotcastsSessionRepository } from '../repositories/potcasts-session.repository.js';
import {
  InviteeRecord,
  PotcastsInvitationRepository,
  SeatOccupant,
  isMissingHostSeatStorage,
} from '../repositories/potcasts-invitation.repository.js';
import { EmailService } from './email/email.service.js';
import {
  generateInvitationToken,
  hashInvitationToken,
  invitationTokenHashesMatch,
} from './zooteer-invitation-token.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/response.js';
import { logger } from '../utils/logger.js';
import { joinAllowed, participantWorkflow } from './potcasts-workflow.js';

export type InvitationSeat = 'HOST' | 'GUEST';

export interface InvitationConfirm {
  userId?: string;
  email?: string;
  displayName?: string;
}

let tokenFactory = generateInvitationToken;

/** Tests replace the secret generator. Production uses the random token. */
export function setPotcastsInvitationTokenFactory(factory: (() => string) | null): void {
  tokenFactory = factory ?? generateInvitationToken;
}

export function normalizeInvitationEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (!email || email.length > 200 || !email.includes('@') || email.startsWith('@')) {
    throw new ValidationError('Email is invalid');
  }
  return email;
}

function inviteExpiry(): Date {
  return new Date(Date.now() + env.POTCASTS_INVITE_TTL_HOURS * 60 * 60 * 1000);
}

function comparableEmail(value: string | null | undefined): string | null {
  if (!value) return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 200 || !email.includes('@') || email.startsWith('@'))
    return null;
  return email;
}

function samePerson(
  left: { userId?: string | null; email?: string | null },
  right: { userId?: string | null; email?: string | null },
): boolean {
  if (left.userId && right.userId && left.userId === right.userId) return true;
  const leftEmail = comparableEmail(left.email);
  const rightEmail = comparableEmail(right.email);
  return Boolean(leftEmail && rightEmail && leftEmail === rightEmail);
}

function assertEligible(user: InviteeRecord): void {
  if (
    user.accountStatus === AccountStatus.BLOCKED ||
    user.testerStatus === TesterStatus.SUSPENDED
  ) {
    throw new ForbiddenError('blocked or suspended accounts cannot be invited');
  }
}

type InvitationLifecycle = 'open' | 'accepted' | 'revoked' | 'expired';

function seatWorkflow(input: {
  invitationStatus: string;
  joinStatus: string | null;
  episodeStatus: string;
  scheduledAt: Date;
  sessionStatus: string | null;
}) {
  const workflowStatus = participantWorkflow({ ...input, now: new Date() });
  return {
    sessionStatus: input.sessionStatus,
    workflowStatus,
    joinAllowed: joinAllowed(workflowStatus),
  };
}

function invitationState(row: {
  revokedAt: Date | null;
  acceptedAt: Date | null;
  expiresAt: Date;
}): InvitationLifecycle {
  if (row.revokedAt) return 'revoked';
  if (row.acceptedAt) return 'accepted';
  if (row.expiresAt.getTime() <= Date.now()) return 'expired';
  return 'open';
}

function hostJoinPayload(
  join: {
    id: string;
    episodeId: string;
    status: string;
    hostIdentity: { displayName: string };
    episode: { title: string; scheduledAt?: Date | null };
  },
  session: string,
) {
  return {
    join: {
      id: join.id,
      episodeId: join.episodeId,
      status: join.status,
      displayName: join.hostIdentity.displayName,
      episodeTitle: join.episode.title,
      scheduledAt: join.episode.scheduledAt ?? null,
    },
    sessionToken: session,
  };
}

function storageUnavailable(error: unknown): never {
  if (!isMissingHostSeatStorage(error)) throw error;
  throw new AppError(
    'POTCasts host invitation storage is not available until the REV-1 migration is applied',
    HTTP_STATUS.SERVICE_UNAVAILABLE,
  );
}

export class PotcastsInvitationService {
  static async lookup(email: string) {
    const normalized = normalizeInvitationEmail(email);
    const matches = await PotcastsInvitationRepository.findUsersByEmail(normalized);
    if (matches.length > 1) {
      throw new ConflictError('More than one account uses this email');
    }
    if (matches.length === 0) return { match: 'external' as const };
    return {
      match: 'internal' as const,
      user: { id: matches[0].id, name: matches[0].name },
    };
  }

  static async preview(token: string) {
    const tokenHash = hashInvitationToken(token.trim());
    let host: Awaited<ReturnType<typeof PotcastsInvitationRepository.findHostPreview>> =
      null;
    try {
      host = await PotcastsInvitationRepository.findHostPreview(tokenHash);
    } catch (error) {
      storageUnavailable(error);
    }
    if (host && invitationTokenHashesMatch(host.tokenHash, tokenHash)) {
      return this.publicPreview('HOST', host);
    }
    const guest = await PotcastsGuestRepository.findInvitationPreview(tokenHash);
    if (guest && invitationTokenHashesMatch(guest.tokenHash, tokenHash)) {
      return this.publicPreview('GUEST', guest);
    }
    throw new NotFoundError('Invitation not found');
  }

  static async listHost(episodeId: string) {
    const episode = await PotcastsGuestRepository.findEpisode(episodeId);
    if (!episode) throw new NotFoundError('Episode not found');
    let invitations: Awaited<
      ReturnType<typeof PotcastsInvitationRepository.listHostInvitations>
    >;
    let activeJoin: Awaited<
      ReturnType<typeof PotcastsInvitationRepository.findActiveHostJoin>
    >;
    let latestJoin: Awaited<
      ReturnType<typeof PotcastsInvitationRepository.findLatestHostJoin>
    >;
    try {
      [invitations, activeJoin, latestJoin] = await Promise.all([
        PotcastsInvitationRepository.listHostInvitations(episodeId),
        PotcastsInvitationRepository.findActiveHostJoin(episodeId),
        PotcastsInvitationRepository.findLatestHostJoin(episodeId),
      ]);
    } catch (error) {
      storageUnavailable(error);
    }
    return {
      invitations: invitations.map((row) => ({
        id: row.id,
        kind: row.kind,
        boundUserId: row.boundUserId,
        inviteEmail: row.inviteEmail,
        displayName: row.displayName,
        expiresAt: row.expiresAt,
        acceptedAt: row.acceptedAt,
        revokedAt: row.revokedAt,
        rotatedAt: row.rotatedAt,
        createdAt: row.createdAt,
        status: invitationState(row),
      })),
      activeJoin,
      latestJoin,
    };
  }

  static async hostAssignments(userId: string) {
    const [invitations, legacy] = await Promise.all([
      PotcastsInvitationRepository.listHostAssignments(userId),
      PotcastsInvitationRepository.listLegacyHostEpisodes(userId),
    ]);
    const covered = new Set(invitations.map((row) => row.episodeId));
    const items: Array<{
      invitationId: string | null;
      episodeId: string;
      title: string;
      scheduledAt: Date;
      episodeStatus: string;
      invitationStatus: InvitationLifecycle | 'assigned';
      joinStatus: string | null;
      reason: string | null;
      displayName: string | null;
      source: 'invitation' | 'legacy';
      sessionStatus: string | null;
      workflowStatus: string;
      joinAllowed: boolean;
    }> = invitations.map((row) => ({
      invitationId: row.id,
      episodeId: row.episodeId,
      title: row.episode.title,
      scheduledAt: row.episode.scheduledAt,
      episodeStatus: row.episode.status,
      invitationStatus: invitationState(row),
      joinStatus: row.joinRequest?.status ?? null,
      reason: row.joinRequest?.reason ?? null,
      displayName: row.displayName,
      source: 'invitation' as const,
      ...seatWorkflow({
        invitationStatus: invitationState(row),
        joinStatus: row.joinRequest?.status ?? null,
        episodeStatus: row.episode.status,
        scheduledAt: row.episode.scheduledAt,
        sessionStatus: row.episode.liveSession?.status ?? null,
      }),
    }));
    for (const episode of legacy) {
      if (covered.has(episode.id)) continue;
      items.push({
        invitationId: null,
        episodeId: episode.id,
        title: episode.title,
        scheduledAt: episode.scheduledAt,
        episodeStatus: episode.status,
        invitationStatus: 'assigned' as const,
        joinStatus: 'APPROVED' as const,
        reason: null,
        displayName: null,
        source: 'legacy' as const,
        ...seatWorkflow({
          invitationStatus: 'assigned',
          joinStatus: 'APPROVED',
          episodeStatus: episode.status,
          scheduledAt: episode.scheduledAt,
          sessionStatus: episode.liveSession?.status ?? null,
        }),
      });
    }
    return { serverNow: new Date().toISOString(), items };
  }

  static async invite(
    adminId: string,
    episodeId: string,
    seat: InvitationSeat,
    input: InvitationConfirm,
  ) {
    const episode = await this.requireScheduled(episodeId);
    await this.requireOpenSeat(episodeId, seat);
    const person = await this.resolvePerson(input);
    const occupants = await PotcastsInvitationRepository.occupants(episodeId);
    this.assertSeatAvailable(seat, person, occupants);
    const token = tokenFactory();
    const expiresAt = inviteExpiry();
    const saved = await this.insertInvitation({
      seat,
      episodeId,
      adminId,
      person,
      tokenHash: hashInvitationToken(token),
      expiresAt,
    });
    if (person.user) {
      await this.notifyInternal(person.user.id, episodeId, episode.title, seat);
    }
    const delivery = await this.deliver({
      to: person.email,
      name: person.user?.name ?? person.displayName ?? undefined,
      title: episode.title,
      seat,
      scheduledAt: episode.scheduledAt ?? null,
      token,
    });
    return {
      id: saved.id,
      seat,
      expiresAt: saved.expiresAt,
      delivery,
    };
  }

  static async revokeHost(invitationId: string, episodeId: string) {
    let row: {
      id: string;
      acceptedAt: Date | null;
      revokedAt: Date | null;
      expiresAt: Date;
    } | null;
    try {
      row = await PotcastsInvitationRepository.findHostForEpisode(
        invitationId,
        episodeId,
      );
    } catch (error) {
      storageUnavailable(error);
    }
    if (!row) throw new NotFoundError('Invitation not found');
    if (row.acceptedAt)
      throw new ConflictError('An accepted invitation cannot be revoked');
    if (row.revokedAt)
      return {
        id: row.id,
        seat: 'HOST' as const,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
      };
    let saved: { id: string; expiresAt: Date; revokedAt: Date | null };
    try {
      saved = await PotcastsInvitationRepository.revokeHostInvitation(invitationId);
    } catch (error) {
      storageUnavailable(error);
    }
    return {
      id: saved.id,
      seat: 'HOST' as const,
      expiresAt: saved.expiresAt,
      revokedAt: saved.revokedAt,
    };
  }

  static async resend(episodeId: string, invitationId: string, seat: InvitationSeat) {
    const episode = await this.requireScheduled(episodeId);
    const current = await this.openInvitation(seat, invitationId, episodeId);
    if (current.boundUserId) {
      const user = await PotcastsInvitationRepository.findUserById(current.boundUserId);
      if (!user) throw new NotFoundError('User not found');
      assertEligible(user);
    }
    const token = tokenFactory();
    const expiresAt = inviteExpiry();
    const saved = await this.rotate(
      seat,
      invitationId,
      hashInvitationToken(token),
      expiresAt,
    );
    const delivery = await this.deliver({
      to: current.email,
      name: current.name,
      title: episode.title,
      seat,
      scheduledAt: episode.scheduledAt ?? null,
      token,
    });
    return {
      id: saved.id,
      seat,
      expiresAt: saved.expiresAt,
      rotatedAt: saved.rotatedAt,
      delivery,
    };
  }

  static async rejectHostToken(tokenHash: string): Promise<void> {
    let host: { id: string } | null = null;
    try {
      host = await PotcastsInvitationRepository.findHostByHash(tokenHash);
    } catch (error) {
      if (isMissingHostSeatStorage(error)) return;
      throw error;
    }
    if (host) throw new ConflictError('This invitation is for the host seat');
  }

  static async acceptHostToken(
    token: string,
    actor: { id: string; role: string } | null,
    displayName?: string | null,
  ) {
    const tokenHash = hashInvitationToken(token.trim());
    const invitation = await PotcastsInvitationRepository.findHostByHash(tokenHash);
    if (!invitation || !invitationTokenHashesMatch(invitation.tokenHash, tokenHash)) {
      throw new NotFoundError('Invitation not found');
    }
    return this.finishHostAccept(invitation, actor, displayName);
  }

  static async acceptHostByAccount(
    actor: { id: string; role: string },
    invitationId: string,
  ) {
    const invitation = await PotcastsInvitationRepository.findHostById(invitationId);
    if (!invitation) throw new NotFoundError('Invitation not found');
    if (invitation.boundUserId !== actor.id) {
      throw new ForbiddenError('Sign in as the invited host');
    }
    return this.finishHostAccept(invitation, actor, null);
  }

  static async hostStatus(sessionToken: string) {
    const tokenHash = hashInvitationToken(sessionToken.trim());
    const session = await PotcastsInvitationRepository.findHostJoinBySession(tokenHash);
    if (!session || !invitationTokenHashesMatch(session.tokenHash, tokenHash)) {
      throw new NotFoundError('Host session not found');
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      throw new ConflictError('This host session has expired');
    }
    const join = session.hostIdentity.joinRequest;
    if (!join) throw new NotFoundError('Waiting room entry not found');
    const live = await PotcastsSessionRepository.findByEpisode(join.episodeId);
    const now = new Date();
    const workflowStatus = participantWorkflow({
      invitationStatus: 'accepted',
      joinStatus: join.status,
      episodeStatus: join.episode?.status ?? 'SCHEDULED',
      scheduledAt: join.episode?.scheduledAt ?? now,
      sessionStatus: live?.status ?? null,
      now,
    });
    return {
      id: join.id,
      episodeId: join.episodeId,
      status: join.status,
      reason: join.reason,
      displayName: session.hostIdentity.displayName,
      episodeTitle: join.episode?.title ?? null,
      scheduledAt: join.episode?.scheduledAt ?? null,
      sessionStatus: live?.status ?? null,
      workflowStatus,
      joinAllowed: joinAllowed(workflowStatus),
      serverNow: now.toISOString(),
    };
  }

  static async decideHost(
    actor: { id: string; role: string },
    joinId: string,
    decision: 'APPROVE' | 'REJECT',
    reason?: string | null,
  ) {
    if (actor.role !== 'ADMIN')
      throw new ForbiddenError('An admin must approve the host');
    if (decision === 'REJECT' && !reason?.trim()) {
      throw new ValidationError('A rejection reason is required');
    }
    const saved = await PotcastsInvitationRepository.decideHost({
      joinId,
      status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
      approverUserId: actor.id,
      reason: reason?.trim() || null,
    });
    if (!saved) throw new ConflictError('This host is no longer waiting');
    return {
      id: saved.id,
      episodeId: saved.episodeId,
      status: saved.status,
      displayName: saved.hostIdentity.displayName,
    };
  }

  private static async finishHostAccept(
    invitation: {
      id: string;
      episodeId: string;
      boundUserId: string | null;
      inviteEmail: string | null;
      displayName: string | null;
      expiresAt: Date;
      acceptedAt: Date | null;
      revokedAt: Date | null;
    },
    actor: { id: string; role: string } | null,
    displayName?: string | null,
  ) {
    void displayName;
    if (invitation.revokedAt) throw new ConflictError('This invitation was revoked');
    await this.requireScheduled(invitation.episodeId);
    let person: InviteeRecord | null = null;
    if (invitation.boundUserId) {
      if (!actor || actor.id !== invitation.boundUserId) {
        throw new ForbiddenError('Sign in as the invited host');
      }
      person = await PotcastsInvitationRepository.findUserById(invitation.boundUserId);
      if (!person) throw new NotFoundError('User not found');
      assertEligible(person);
    }
    if (invitation.acceptedAt) {
      return this.reissueHostSession(invitation.id);
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
      throw new ConflictError('This invitation has expired');
    }
    const occupants = await PotcastsInvitationRepository.occupants(invitation.episodeId);
    this.assertSeatAvailable(
      'HOST',
      { user: person, email: person?.email ?? invitation.inviteEmail ?? '' },
      occupants,
    );
    const submitted = invitation.boundUserId
      ? person?.name.trim() || ''
      : invitation.displayName?.trim() || '';
    if (!submitted) throw new ValidationError('A display name is required');
    const session = tokenFactory();
    try {
      const join = await PotcastsInvitationRepository.enterHostWaiting({
        episodeId: invitation.episodeId,
        invitationId: invitation.id,
        kind: invitation.boundUserId ? 'REGISTERED' : 'EXTERNAL',
        userId: invitation.boundUserId,
        displayName: submitted,
        contactEmail: invitation.inviteEmail,
        sessionHash: hashInvitationToken(session),
        sessionExpiresAt: inviteExpiry(),
      });
      return hostJoinPayload(join, session);
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      const existing = await PotcastsInvitationRepository.findHostJoinByInvitation(
        invitation.id,
      );
      if (!existing) throw error;
      return this.reissueHostSession(invitation.id);
    }
  }

  private static async reissueHostSession(invitationId: string) {
    const join =
      await PotcastsInvitationRepository.findHostJoinByInvitation(invitationId);
    if (!join) throw new ConflictError('This invitation was already used');
    const session = tokenFactory();
    await PotcastsInvitationRepository.replaceHostSession(
      join.hostIdentityId,
      hashInvitationToken(session),
      inviteExpiry(),
    );
    return hostJoinPayload(join, session);
  }

  private static async publicPreview(
    seat: InvitationSeat,
    row: {
      id: string;
      boundUserId: string | null;
      displayName: string | null;
      expiresAt: Date;
      acceptedAt: Date | null;
      revokedAt: Date | null;
      episode: { id: string; title: string; scheduledAt: Date; status: string };
      joinRequest: {
        status: string;
        reason: string | null;
        hostIdentity?: { displayName: string } | null;
        guestIdentity?: { displayName: string } | null;
      } | null;
    },
  ) {
    let displayName = row.displayName;
    if (row.boundUserId) {
      const user = await PotcastsInvitationRepository.findUserById(row.boundUserId);
      displayName = user?.name ?? displayName;
    }
    const joined = row.joinRequest;
    return {
      seat,
      invitationId: row.id,
      invitationStatus: invitationState(row),
      accountRequired: Boolean(row.boundUserId),
      displayName,
      episode: {
        id: row.episode.id,
        title: row.episode.title,
        scheduledAt: row.episode.scheduledAt,
        status: row.episode.status,
      },
      join: joined
        ? {
            status: joined.status,
            reason: joined.reason,
            displayName:
              joined.hostIdentity?.displayName ??
              joined.guestIdentity?.displayName ??
              displayName,
          }
        : null,
    };
  }

  private static async requireScheduled(episodeId: string) {
    const episode = await PotcastsGuestRepository.findEpisode(episodeId);
    if (!episode) throw new NotFoundError('Episode not found');
    if (episode.status !== 'SCHEDULED') {
      throw new ConflictError(
        episode.status === 'CANCELLED'
          ? 'This episode is cancelled'
          : 'This episode is not open for invitations',
      );
    }
    return episode as typeof episode & { scheduledAt?: Date | null };
  }

  private static async requireOpenSeat(episodeId: string, seat: InvitationSeat) {
    if (seat === 'GUEST') {
      if (await PotcastsGuestRepository.findActiveJoin(episodeId)) {
        throw new ConflictError('This episode already has a guest');
      }
      if (await PotcastsGuestRepository.findOpenInvitation(episodeId)) {
        throw new ConflictError('An open invitation already exists');
      }
      return;
    }
    const occupants = await PotcastsInvitationRepository.occupants(episodeId);
    if (occupants.some((row) => row.seat === 'HOST' && row.source === 'open-invite')) {
      throw new ConflictError('An open host invitation already exists');
    }
    if (occupants.some((row) => row.seat === 'HOST' && row.source === 'active-join')) {
      throw new ConflictError('This episode already has a host');
    }
  }

  private static async resolvePerson(input: InvitationConfirm): Promise<{
    user: InviteeRecord | null;
    email: string;
    displayName: string | null;
  }> {
    if (input.userId) {
      if (input.userId.includes('@')) {
        throw new ValidationError('A user id is required');
      }
      const user = await PotcastsInvitationRepository.findUserById(input.userId);
      if (!user) throw new NotFoundError('User not found');
      if (
        input.email &&
        normalizeInvitationEmail(input.email) !== normalizeInvitationEmail(user.email)
      ) {
        throw new ValidationError('The email does not match that account');
      }
      assertEligible(user);
      return { user, email: normalizeInvitationEmail(user.email), displayName: null };
    }
    if (!input.email || !input.displayName?.trim()) {
      throw new ValidationError(
        'An external invitation requires an email and a display name',
      );
    }
    const email = normalizeInvitationEmail(input.email);
    const matches = await PotcastsInvitationRepository.findUsersByEmail(email);
    if (matches.length > 0) {
      throw new ConflictError('This email belongs to an existing account');
    }
    const displayName = input.displayName.trim();
    if (displayName.length > 80) {
      throw new ValidationError('Display name must be at most 80 characters');
    }
    return { user: null, email, displayName };
  }

  private static assertSeatAvailable(
    seat: InvitationSeat,
    person: { user: InviteeRecord | null; email: string },
    occupants: SeatOccupant[],
  ) {
    const identity = { userId: person.user?.id ?? null, email: person.email };
    const other = occupants.filter((row) => row.seat !== seat);
    if (other.some((row) => samePerson(identity, row))) {
      throw new ConflictError('the same person cannot occupy both seats');
    }
    if (seat !== 'HOST') return;
    const legacy = occupants.find(
      (row) => row.seat === 'HOST' && row.source === 'legacy-host',
    );
    if (legacy && !samePerson(identity, legacy)) {
      throw new ConflictError('episode already has a host');
    }
  }

  private static async insertInvitation(input: {
    seat: InvitationSeat;
    episodeId: string;
    adminId: string;
    person: { user: InviteeRecord | null; email: string; displayName: string | null };
    tokenHash: string;
    expiresAt: Date;
  }) {
    const data = {
      episodeId: input.episodeId,
      kind: input.person.user ? ('ADMIN_ASSIGNMENT' as const) : ('LINK' as const),
      boundUserId: input.person.user?.id ?? null,
      inviteEmail: input.person.email,
      displayName: input.person.displayName,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      createdById: input.adminId,
    };
    try {
      if (input.seat === 'HOST')
        return await PotcastsInvitationRepository.createHostInvitation(data);
      return await PotcastsGuestRepository.createInvitation(data);
    } catch (error) {
      storageUnavailable(error);
    }
  }

  private static async openInvitation(
    seat: InvitationSeat,
    invitationId: string,
    episodeId: string,
  ) {
    if (seat === 'GUEST') {
      const row = await PotcastsGuestRepository.findInvitationForEpisode(
        invitationId,
        episodeId,
      );
      if (!row) throw new NotFoundError('Invitation not found');
      if (row.acceptedAt)
        throw new ConflictError('An accepted invitation cannot be resent');
      if (row.revokedAt) throw new ConflictError('A revoked invitation cannot be resent');
      const user = row.boundUserId
        ? await PotcastsInvitationRepository.findUserById(row.boundUserId)
        : null;
      return {
        boundUserId: row.boundUserId,
        email: user?.email ?? row.inviteEmail ?? '',
        name: user?.name,
      };
    }
    let row: {
      acceptedAt: Date | null;
      revokedAt: Date | null;
      boundUserId: string | null;
      inviteEmail: string | null;
    } | null;
    try {
      row = await PotcastsInvitationRepository.findHostForEpisode(
        invitationId,
        episodeId,
      );
    } catch (error) {
      storageUnavailable(error);
    }
    if (!row) throw new NotFoundError('Invitation not found');
    if (row.acceptedAt)
      throw new ConflictError('An accepted invitation cannot be resent');
    if (row.revokedAt) throw new ConflictError('A revoked invitation cannot be resent');
    const user = row.boundUserId
      ? await PotcastsInvitationRepository.findUserById(row.boundUserId)
      : null;
    return {
      boundUserId: row.boundUserId,
      email: user?.email ?? row.inviteEmail ?? '',
      name: user?.name,
    };
  }

  private static async rotate(
    seat: InvitationSeat,
    invitationId: string,
    tokenHash: string,
    expiresAt: Date,
  ) {
    try {
      if (seat === 'HOST') {
        return await PotcastsInvitationRepository.rotateHostInvitation(
          invitationId,
          tokenHash,
          expiresAt,
        );
      }
      return await PotcastsGuestRepository.rotateInvitation(
        invitationId,
        tokenHash,
        expiresAt,
      );
    } catch (error) {
      storageUnavailable(error);
    }
  }

  private static async notifyInternal(
    userId: string,
    episodeId: string,
    title: string,
    seat: InvitationSeat,
  ) {
    const role = seat === 'HOST' ? 'host' : 'guest';
    try {
      await PotcastsInvitationRepository.recordNotice({
        userId,
        episodeId,
        kind: seat === 'HOST' ? 'HOST_INVITED' : 'GUEST_INVITED',
        message: `You are invited to "${title}" as the ${role}. Sign in to respond. The invitation link is in your email.`,
      });
    } catch (error) {
      logger.error('POTCasts invitation notice was not stored');
      if (isMissingHostSeatStorage(error)) return;
    }
  }

  private static async deliver(input: {
    to: string;
    name?: string;
    title: string;
    seat: InvitationSeat;
    scheduledAt: Date | null;
    token: string;
  }) {
    const joinUrl = `${EmailService.frontendBase()}/potcasts/join?token=${encodeURIComponent(input.token)}`;
    try {
      const result = await EmailService.sendPotcastsInvitation({
        to: input.to,
        name: input.name,
        title: input.title,
        role: input.seat === 'HOST' ? 'Host' : 'Guest',
        scheduledAt: input.scheduledAt,
        joinUrl,
      });
      return {
        delivered: result.delivered,
        provider: result.provider,
        ...(result.error ? { error: result.error } : {}),
      };
    } catch {
      return { delivered: false, provider: 'unknown', error: 'Email delivery failed' };
    }
  }
}
