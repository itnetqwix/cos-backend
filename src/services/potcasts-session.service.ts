import {
  PotcastsConsentParticipant,
  PotcastsLiveSessionStatus,
  Role,
} from '@prisma/client';
import { env } from '../config/env.js';
import { PotcastsGuestRepository } from '../repositories/potcasts-guest.repository.js';
import { PotcastsInvitationRepository } from '../repositories/potcasts-invitation.repository.js';
import { PotcastsSessionRepository } from '../repositories/potcasts-session.repository.js';
import {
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
import {
  generatePotcastsRoomName,
  POTCASTS_ROOM_PARTICIPANT_CAP,
  potcastsRoomGateway,
} from './potcasts-livekit.js';
import { PotcastsRecordingService } from './potcasts-recording.service.js';
import { PotcastsBroadcastService } from './potcasts-broadcast.service.js';
import { isEpisodeExpired, joinWindowOpen } from './potcasts-workflow.js';

/** Reads process env at call time so a test can supply fixture wording. Not legal copy. */
export function currentConsent(): { version: string; text: string; supplied: boolean } {
  const version = (
    process.env.POTCASTS_CONSENT_VERSION ||
    env.POTCASTS_CONSENT_VERSION ||
    'pending-1'
  ).trim();
  const text = (
    process.env.POTCASTS_CONSENT_TEXT ??
    env.POTCASTS_CONSENT_TEXT ??
    ''
  ).trim();
  return { version, text, supplied: text.length > 0 };
}

type Actor = { id: string; role: Role };

function roomAlreadyOpen(error: unknown): boolean {
  const message = error instanceof Error ? error.message : '';
  return /already exists/i.test(message);
}

async function openPotcastsRoom(room: string) {
  try {
    await potcastsRoomGateway().createRoom(room, POTCASTS_ROOM_PARTICIPANT_CAP);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (roomAlreadyOpen(error)) return;
    console.error('POTCasts room create failed', error);
    throw new AppError('The studio room could not be opened. Try Rejoin.', 503);
  }
}

function hostKey(userId: string) {
  return `host:${userId}`;
}

function guestKey(identityId: string) {
  return `guest:${identityId}`;
}

async function requireScheduledEpisode(episodeId: string) {
  const episode = await PotcastsSessionRepository.findEpisode(episodeId);
  if (!episode) throw new NotFoundError('Episode not found');
  if (episode.status !== 'SCHEDULED')
    throw new ConflictError('This episode is not scheduled');
  return episode;
}

function scheduledInstant(episode: { scheduledAt?: Date | string | null }): Date | null {
  if (!episode.scheduledAt) return null;
  const date =
    episode.scheduledAt instanceof Date
      ? episode.scheduledAt
      : new Date(episode.scheduledAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

function assertJoinWindow(
  episode: {
    scheduledAt?: Date | string | null;
  },
  sessionStatus: string | null,
) {
  if (sessionStatus === 'ENDED') throw new ConflictError('This session has ended');
  if (sessionStatus === 'INTERRUPTED') {
    throw new ConflictError('This session was interrupted');
  }
  if (sessionStatus === 'LIVE') return;
  const scheduledAt = scheduledInstant(episode);
  if (!scheduledAt) {
    throw new ConflictError('Joining opens 5 minutes before the scheduled session');
  }
  if (isEpisodeExpired({ scheduledAt, now: new Date(), sessionStatus })) {
    throw new ConflictError('This episode has expired');
  }
  if (!joinWindowOpen(scheduledAt, new Date())) {
    throw new ConflictError('Joining opens 5 minutes before the scheduled session');
  }
}

type ReadyHost =
  | { mode: 'legacy'; userId: string }
  | {
      mode: 'approved';
      identityId: string;
      userId: string | null;
      displayName: string;
    };

function hostParticipantKey(host: ReadyHost) {
  if (host.mode === 'legacy' || host.userId) return hostKey(host.userId as string);
  return `host-identity:${host.identityId}`;
}

async function requireReadyHost(episode: {
  id: string;
  hostUserId: string | null;
}): Promise<ReadyHost> {
  const approved = await PotcastsSessionRepository.findApprovedHost(episode.id);
  if (approved) {
    return {
      mode: 'approved',
      identityId: approved.hostIdentity.id,
      userId: approved.hostIdentity.userId,
      displayName: approved.hostIdentity.displayName,
    };
  }
  const pending = await PotcastsSessionRepository.findPendingHost(episode.id);
  if (pending) throw new ConflictError('The host has not been approved');
  if (episode.hostUserId) return { mode: 'legacy', userId: episode.hostUserId };
  throw new ConflictError('This episode has no host');
}

async function requireApprovedGuest(episodeId: string) {
  const join = await PotcastsSessionRepository.findApprovedGuest(episodeId);
  if (!join) throw new ConflictError('This episode has no approved guest');
  return join;
}

function hasConsent(
  consents: { participantKey: string; consentVersion: string }[],
  key: string,
  version: string,
) {
  return consents.some(
    (row) => row.participantKey === key && row.consentVersion === version,
  );
}

export class PotcastsSessionService {
  static consentText() {
    const consent = currentConsent();
    return { version: consent.version, text: consent.text, supplied: consent.supplied };
  }

  static async prepare(actor: Actor, episodeId: string) {
    const episode = await requireScheduledEpisode(episodeId);
    const host = await requireReadyHost(episode);
    if (actor.role !== Role.ADMIN && actor.id !== host.userId) {
      throw new ForbiddenError('You cannot prepare this session');
    }
    await requireApprovedGuest(episodeId);
    const existing = await PotcastsSessionRepository.findByEpisode(episodeId);
    if (existing) {
      if (existing.status === PotcastsLiveSessionStatus.ENDED) {
        throw new ConflictError('This session has ended');
      }
      return existing;
    }
    return PotcastsSessionRepository.create(episodeId);
  }

  static async get(episodeId: string) {
    const session = await PotcastsSessionRepository.findByEpisode(episodeId);
    if (!session) throw new NotFoundError('Session not found');
    const recording = await PotcastsRecordingService.summaryForSession(session.id);
    return { ...session, recording };
  }

  static async acceptConsent(
    episodeId: string,
    claimedVersion: string,
    actor: Actor | null,
    guestSessionToken: string | null,
    hostSessionToken: string | null = null,
  ) {
    const consent = currentConsent();
    if (!consent.supplied) {
      throw new ValidationError(
        `Consent wording has not been supplied for version ${consent.version}`,
      );
    }
    if (claimedVersion !== consent.version) {
      throw new ValidationError('Consent version is not current');
    }
    const episode = await requireScheduledEpisode(episodeId);
    const guest = await requireApprovedGuest(episodeId);
    const existing = await PotcastsSessionRepository.findByEpisode(episodeId);
    if (!existing) {
      throw new ConflictError(
        'The host must prepare the session before consent can be recorded',
      );
    }
    const session = await this.get(episodeId);
    if (session.status === PotcastsLiveSessionStatus.ENDED) {
      throw new ConflictError('This session has ended');
    }
    const host = await requireReadyHost(episode);
    const who = await this.participant(
      episode,
      guest,
      actor,
      guestSessionToken,
      hostSessionToken,
    );
    await PotcastsSessionRepository.acceptConsent({
      sessionId: session.id,
      participantKey: who.key,
      participantKind: who.kind,
      consentVersion: consent.version,
    });
    const fresh = await this.get(episodeId);
    const ready =
      hasConsent(fresh.consents, hostParticipantKey(host), consent.version) &&
      hasConsent(fresh.consents, guestKey(guest.guestIdentityId), consent.version);
    if (
      ready &&
      (fresh.status === PotcastsLiveSessionStatus.PREPARING ||
        fresh.status === PotcastsLiveSessionStatus.INTERRUPTED)
    ) {
      await PotcastsSessionRepository.setStatus({
        episodeId,
        from: [
          PotcastsLiveSessionStatus.PREPARING,
          PotcastsLiveSessionStatus.INTERRUPTED,
        ],
        status: PotcastsLiveSessionStatus.READY,
      });
    }
    if (!ready && fresh.status === PotcastsLiveSessionStatus.READY) {
      await PotcastsSessionRepository.setStatus({
        episodeId,
        from: [PotcastsLiveSessionStatus.READY],
        status: PotcastsLiveSessionStatus.PREPARING,
      });
    }
    return this.get(episodeId);
  }

  static async start(
    actor: Actor | null,
    episodeId: string,
    hostSessionToken: string | null = null,
  ) {
    const episode = await requireScheduledEpisode(episodeId);
    const host = await requireReadyHost(episode);
    if (!(await this.hostMayControl(actor, host, hostSessionToken))) {
      throw new ForbiddenError('You cannot start this session');
    }
    await requireApprovedGuest(episodeId);
    const existing = await PotcastsSessionRepository.findByEpisode(episodeId);
    assertJoinWindow(episode, existing?.status ?? null);
    await this.ensureLive(episodeId);
    return this.get(episodeId);
  }

  static async end(
    actor: Actor | null,
    episodeId: string,
    hostSessionToken: string | null = null,
    guestSessionToken: string | null = null,
  ) {
    if (actor?.role === Role.ADMIN && !hostSessionToken && !guestSessionToken) {
      return this.finish(episodeId, PotcastsLiveSessionStatus.ENDED, [
        PotcastsLiveSessionStatus.LIVE,
        PotcastsLiveSessionStatus.READY,
        PotcastsLiveSessionStatus.INTERRUPTED,
        PotcastsLiveSessionStatus.PREPARING,
      ]);
    }
    return this.confirmSeat(episodeId, actor, guestSessionToken, hostSessionToken);
  }

  static async interrupt(
    actor: Actor | null,
    episodeId: string,
    hostSessionToken: string | null = null,
  ) {
    await this.authorizeControl(actor, episodeId, hostSessionToken);
    return this.finish(episodeId, PotcastsLiveSessionStatus.INTERRUPTED, [
      PotcastsLiveSessionStatus.LIVE,
    ]);
  }

  static async token(
    episodeId: string,
    actor: Actor | null,
    guestSessionToken: string | null,
    hostSessionToken: string | null = null,
  ) {
    const episode = await requireScheduledEpisode(episodeId);
    await requireReadyHost(episode);
    const guest = await requireApprovedGuest(episodeId);
    const existing = await PotcastsSessionRepository.findByEpisode(episodeId);
    assertJoinWindow(episode, existing?.status ?? null);
    const who = await this.participant(
      episode,
      guest,
      actor,
      guestSessionToken,
      hostSessionToken,
    );
    const session = await this.ensureLive(episodeId);
    if (session.status !== PotcastsLiveSessionStatus.LIVE || !session.livekitRoomName) {
      throw new ConflictError('The live session has not started');
    }
    if (!session.livekitRoomName.startsWith('pc_')) {
      throw new ConflictError('Session room is not a POTCasts room');
    }
    let issued: string;
    try {
      issued = await potcastsRoomGateway().issueToken({
        identity: who.key,
        name: who.name,
        room: session.livekitRoomName,
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('POTCasts token issue failed', error);
      throw new AppError('The studio room could not be opened. Try Rejoin.', 503);
    }
    return {
      url: potcastsRoomGateway().url,
      token: issued,
      room: session.livekitRoomName,
    };
  }

  private static async hostMayControl(
    actor: Actor | null,
    host: ReadyHost,
    hostSessionToken: string | null,
  ) {
    if (actor?.role === Role.ADMIN) return true;
    if (actor && host.userId && actor.id === host.userId) return true;
    if (!hostSessionToken || host.mode !== 'approved') return false;
    const tokenHash = hashInvitationToken(hostSessionToken.trim());
    const session = await PotcastsInvitationRepository.findHostJoinBySession(tokenHash);
    return Boolean(
      session &&
      invitationTokenHashesMatch(session.tokenHash, tokenHash) &&
      session.hostIdentity.id === host.identityId &&
      session.expiresAt.getTime() > Date.now(),
    );
  }

  private static async authorizeControl(
    actor: Actor | null,
    episodeId: string,
    hostSessionToken: string | null,
  ) {
    const episode = await PotcastsSessionRepository.findEpisode(episodeId);
    if (!episode) throw new NotFoundError('Episode not found');
    const host = await requireReadyHost(episode);
    if (!(await this.hostMayControl(actor, host, hostSessionToken))) {
      throw new ForbiddenError('You cannot change this session');
    }
  }

  private static async ensureLive(episodeId: string) {
    let session = await PotcastsSessionRepository.findByEpisode(episodeId);
    if (!session) {
      try {
        session = await PotcastsSessionRepository.create(episodeId);
      } catch {
        session = await PotcastsSessionRepository.findByEpisode(episodeId);
      }
    }
    if (!session) throw new ConflictError('This session cannot be started');
    if (session.status === PotcastsLiveSessionStatus.ENDED) {
      throw new ConflictError('This session has ended');
    }
    if (session.status === PotcastsLiveSessionStatus.INTERRUPTED) {
      throw new ConflictError('This session was interrupted');
    }
    if (
      session.status === PotcastsLiveSessionStatus.LIVE &&
      session.livekitRoomName?.startsWith('pc_')
    ) {
      return session;
    }
    const room = session.livekitRoomName ?? generatePotcastsRoomName();
    if (!room.startsWith('pc_')) {
      throw new ConflictError('Session room is not a POTCasts room');
    }
    await openPotcastsRoom(room);
    const changed = await PotcastsSessionRepository.setStatus({
      episodeId,
      from: [PotcastsLiveSessionStatus.PREPARING, PotcastsLiveSessionStatus.READY],
      status: PotcastsLiveSessionStatus.LIVE,
      livekitRoomName: room,
      startedAt: new Date(),
      endedAt: null,
    });
    if (changed.count === 1) {
      const live = await this.get(episodeId);
      try {
        await PotcastsRecordingService.onSessionLive({
          sessionId: live.id,
          episodeId,
          roomName: room,
        });
        await PotcastsBroadcastService.onSessionLive({
          sessionId: live.id,
          episodeId,
          roomName: room,
        });
      } catch (error) {
        console.error('POTCasts recording or broadcast setup failed', error);
      }
    }
    return this.get(episodeId);
  }

  private static async confirmSeat(
    episodeId: string,
    actor: Actor | null,
    guestSessionToken: string | null,
    hostSessionToken: string | null,
  ) {
    const episode = await requireScheduledEpisode(episodeId);
    const guest = await requireApprovedGuest(episodeId);
    const existing = await PotcastsSessionRepository.findByEpisode(episodeId);
    if (!existing || existing.status !== PotcastsLiveSessionStatus.LIVE) {
      throw new ConflictError('The live session has not started');
    }
    const who = await this.participant(
      episode,
      guest,
      actor,
      guestSessionToken,
      hostSessionToken,
    );
    const seat = who.kind === PotcastsConsentParticipant.HOST ? 'host' : 'guest';
    await PotcastsSessionRepository.markSeatEnded(episodeId, seat);
    const fresh = await this.get(episodeId);
    const hostEnded = Boolean((fresh as { hostEndedAt?: Date | null }).hostEndedAt);
    const guestEnded = Boolean((fresh as { guestEndedAt?: Date | null }).guestEndedAt);
    if (fresh.status === PotcastsLiveSessionStatus.ENDED) return fresh;
    if (!hostEnded || !guestEnded) return fresh;
    try {
      return await this.finish(episodeId, PotcastsLiveSessionStatus.ENDED, [
        PotcastsLiveSessionStatus.LIVE,
      ]);
    } catch (error) {
      if (error instanceof ConflictError) {
        const current = await this.get(episodeId);
        if (current.status === PotcastsLiveSessionStatus.ENDED) return current;
      }
      throw error;
    }
  }

  private static async finish(
    episodeId: string,
    status: PotcastsLiveSessionStatus,
    from: PotcastsLiveSessionStatus[],
  ) {
    const session = await this.get(episodeId);
    if (session.livekitRoomName) {
      try {
        await potcastsRoomGateway().deleteRoom(session.livekitRoomName);
      } catch {
        // The status change still proceeds. Room cleanup can be retried.
      }
    }
    const changed = await PotcastsSessionRepository.setStatus({
      episodeId,
      from,
      status,
      endedAt: new Date(),
    });
    if (changed.count !== 1) throw new ConflictError('This session cannot be changed');
    const outcome =
      status === PotcastsLiveSessionStatus.INTERRUPTED ? 'interrupted' : 'ended';
    await PotcastsRecordingService.onSessionClosed({ episodeId, outcome });
    await PotcastsBroadcastService.onSessionClosed({ episodeId, outcome });
    return this.get(episodeId);
  }

  private static async participant(
    episode: { id: string; hostUserId: string | null },
    guest: {
      guestIdentityId: string;
      guestIdentity: {
        id: string;
        kind: string;
        userId: string | null;
        displayName: string;
      };
    },
    actor: Actor | null,
    guestSessionToken: string | null,
    hostSessionToken: string | null,
  ) {
    const host = await requireReadyHost(episode);
    if (hostSessionToken) {
      const allowed = await this.hostMayControl(null, host, hostSessionToken);
      if (!allowed) throw new ForbiddenError('Host session is not valid');
      return {
        key: hostParticipantKey(host),
        name: host.mode === 'approved' ? host.displayName : 'Host',
        kind: PotcastsConsentParticipant.HOST,
      };
    }
    if (guestSessionToken) {
      const tokenHash = hashInvitationToken(guestSessionToken.trim());
      const session = await PotcastsGuestRepository.findJoinBySession(tokenHash);
      if (!session || !invitationTokenHashesMatch(session.tokenHash, tokenHash)) {
        throw new ForbiddenError('Guest session is not valid');
      }
      if (session.expiresAt.getTime() <= Date.now())
        throw new ForbiddenError('Guest session has expired');
      const identity = session.guestIdentity;
      if (identity.id !== guest.guestIdentityId) {
        throw new ForbiddenError('This guest session is for a different episode');
      }
      return {
        key: guestKey(identity.id),
        name: identity.displayName,
        kind:
          identity.kind === 'REGISTERED'
            ? PotcastsConsentParticipant.REGISTERED_GUEST
            : PotcastsConsentParticipant.EXTERNAL_GUEST,
      };
    }
    if (!actor) throw new ForbiddenError('Authentication is required');
    if (host.userId && actor.id === host.userId) {
      return {
        key: hostParticipantKey(host),
        name: host.mode === 'approved' ? host.displayName : 'Host',
        kind: PotcastsConsentParticipant.HOST,
      };
    }
    if (guest.guestIdentity.userId && actor.id === guest.guestIdentity.userId) {
      return {
        key: guestKey(guest.guestIdentityId),
        name: guest.guestIdentity.displayName,
        kind: PotcastsConsentParticipant.REGISTERED_GUEST,
      };
    }
    throw new ForbiddenError('You are not a participant in this session');
  }
}
