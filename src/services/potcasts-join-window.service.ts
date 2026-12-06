import { Prisma } from '@prisma/client';
import { EmailService } from './email/email.service.js';
import { PotcastsInvitationRepository } from '../repositories/potcasts-invitation.repository.js';
import { PotcastsJoinWindowRepository } from '../repositories/potcasts-join-window.repository.js';
import { logger } from '../utils/logger.js';
import { isEpisodeExpired, JOIN_LEAD_MS } from './potcasts-workflow.js';

const KIND = 'JOIN_READY';
const LOOKBACK_MS = 2 * 24 * 60 * 60 * 1000;

type Seat = 'HOST' | 'GUEST';

export interface JoinNoticeTarget {
  seat: Seat;
  email: string | null;
  userId: string | null;
  name: string | null;
}

export function joinReadyTargets(input: {
  hostUserId: string | null;
  host: { id: string; email: string; name: string } | null;
  hostJoins: Array<{
    hostIdentity: {
      userId: string | null;
      displayName: string;
      contactEmail: string | null;
      user: { id: string; email: string; name: string } | null;
    };
    invitation: {
      acceptedAt: Date | null;
      revokedAt: Date | null;
      inviteEmail: string | null;
      boundUserId: string | null;
    } | null;
  }>;
  guestJoins: Array<{
    guestIdentity: {
      userId: string | null;
      displayName: string;
      contactEmail: string | null;
      user: { id: string; email: string; name: string } | null;
    };
    invitation: {
      acceptedAt: Date | null;
      revokedAt: Date | null;
      inviteEmail: string | null;
      boundUserId: string | null;
    } | null;
  }>;
}): JoinNoticeTarget[] {
  const targets: JoinNoticeTarget[] = [];
  const hostJoin = input.hostJoins[0];
  if (hostJoin && !hostJoin.invitation?.revokedAt && hostJoin.invitation?.acceptedAt) {
    targets.push({
      seat: 'HOST',
      email:
        hostJoin.hostIdentity.user?.email ??
        hostJoin.invitation.inviteEmail ??
        hostJoin.hostIdentity.contactEmail,
      userId: hostJoin.hostIdentity.userId,
      name: hostJoin.hostIdentity.user?.name ?? hostJoin.hostIdentity.displayName,
    });
  } else if (!hostJoin && input.host && input.hostUserId) {
    targets.push({
      seat: 'HOST',
      email: input.host.email,
      userId: input.host.id,
      name: input.host.name,
    });
  }
  const guestJoin = input.guestJoins[0];
  if (guestJoin && !guestJoin.invitation?.revokedAt && guestJoin.invitation?.acceptedAt) {
    targets.push({
      seat: 'GUEST',
      email:
        guestJoin.guestIdentity.user?.email ??
        guestJoin.invitation.inviteEmail ??
        guestJoin.guestIdentity.contactEmail,
      userId: guestJoin.guestIdentity.userId,
      name: guestJoin.guestIdentity.user?.name ?? guestJoin.guestIdentity.displayName,
    });
  }
  return targets.filter((target) => target.email || target.userId);
}

function dashboardUrl(seat: Seat, episodeId: string): string {
  const path = seat === 'HOST' ? '/creator/potcasts/host' : '/creator/potcasts/guest';
  return `${EmailService.frontendBase()}${path}?episodeId=${encodeURIComponent(episodeId)}`;
}

function missingStorage(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === 'P2021' || error.code === 'P2022')
  );
}

export class PotcastsJoinWindowService {
  static async run(now = new Date()): Promise<{ examined: number; sent: number }> {
    const readyAt = new Date(now.getTime() + JOIN_LEAD_MS);
    const earliest = new Date(now.getTime() - LOOKBACK_MS);
    let rows: Awaited<ReturnType<typeof PotcastsJoinWindowRepository.listDue>>;
    try {
      rows = await PotcastsJoinWindowRepository.listDue(earliest, readyAt);
    } catch (error) {
      if (missingStorage(error)) {
        logger.error('POTCasts join-window storage is not available');
        return { examined: 0, sent: 0 };
      }
      throw error;
    }
    let sent = 0;
    for (const row of rows) {
      const sessionStatus = row.liveSession?.status ?? null;
      if (sessionStatus === 'ENDED') continue;
      if (
        isEpisodeExpired({
          scheduledAt: row.scheduledAt,
          now,
          sessionStatus,
        })
      ) {
        continue;
      }
      const targets = joinReadyTargets({
        hostUserId: row.hostUserId,
        host: row.host,
        hostJoins: row.hostJoinRequests,
        guestJoins: row.joinRequests,
      });
      for (const target of targets) {
        if (await this.notify(row.id, row.title, target)) sent += 1;
      }
    }
    return { examined: rows.length, sent };
  }

  private static async notify(
    episodeId: string,
    title: string,
    target: JoinNoticeTarget,
  ): Promise<boolean> {
    let delivered = false;
    if (target.email) {
      const claim = {
        episodeId,
        seat: target.seat,
        channel: 'EMAIL' as const,
        recipientKey: target.email.trim().toLowerCase(),
        kind: KIND,
      };
      const claimed = await PotcastsJoinWindowRepository.claim(claim);
      if (claimed) {
        try {
          const result = await EmailService.sendPotcastsJoinReady({
            to: target.email,
            name: target.name ?? undefined,
            title,
            role: target.seat === 'HOST' ? 'Host' : 'Guest',
            dashboardUrl: dashboardUrl(target.seat, episodeId),
          });
          if (result.delivered) delivered = true;
          else await PotcastsJoinWindowRepository.release(claim);
        } catch (error) {
          await PotcastsJoinWindowRepository.release(claim);
          logger.error('POTCasts join-ready email failed');
          void error;
        }
      }
    }
    if (target.userId) {
      const claim = {
        episodeId,
        seat: target.seat,
        channel: 'IN_APP' as const,
        recipientKey: target.userId,
        kind: KIND,
      };
      const claimed = await PotcastsJoinWindowRepository.claim(claim);
      if (claimed) {
        try {
          await PotcastsInvitationRepository.recordNotice({
            userId: target.userId,
            episodeId,
            kind: target.seat === 'HOST' ? 'HOST_JOIN_READY' : 'GUEST_JOIN_READY',
            message: `"${title}" is ready to join.`,
          });
          delivered = true;
        } catch (error) {
          await PotcastsJoinWindowRepository.release(claim);
          logger.error('POTCasts join-ready notice was not stored');
          void error;
        }
      }
    }
    return delivered;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startPotcastsJoinWindowScheduler(intervalMs = 30_000): void {
  if (timer) return;
  void PotcastsJoinWindowService.run().catch((error) => {
    logger.error('POTCasts join-window run failed', error);
  });
  timer = setInterval(() => {
    void PotcastsJoinWindowService.run().catch((error) => {
      logger.error('POTCasts join-window run failed', error);
    });
  }, intervalMs);
  timer.unref?.();
}

export function stopPotcastsJoinWindowScheduler(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}
