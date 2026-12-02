import { PotcastsBroadcastStatus, Role } from '@prisma/client';
import {
  PotcastsBroadcastRepository,
  type BroadcastRow,
} from '../repositories/potcasts-broadcast.repository.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/response.js';
import {
  broadcastDestinationConfigured,
  broadcastPlaylistKey,
  broadcastSegmentPrefix,
  potcastsBroadcastGateway,
  potcastsBroadcastUsesOverride,
  potcastsBroadcastWebhookUrl,
  type BroadcastJobSnapshot,
  type VerifiedBroadcastEvent,
} from './potcasts-broadcast-egress.js';
import { liveGrantSigner, type LiveGrant } from './potcasts-live-grant.js';
import { liveKitSettings } from './zooteer-livekit.js';

type Actor = { id: string; role: Role };

export interface BroadcastView {
  id: string;
  episodeId: string;
  sessionId: string;
  status: PotcastsBroadcastStatus;
  egressId: string | null;
  failureReason: string | null;
  attemptCount: number;
  startedAt: Date | null;
  endedAt: Date | null;
  sessionStatus: string | null;
  episodeStatus: string | null;
  canRetry: boolean;
  canReconcile: boolean;
}

const ACTIVE: BroadcastJobSnapshot['status'][] = ['STARTING', 'ACTIVE', 'ENDING'];
const STICKY: PotcastsBroadcastStatus[] = [
  PotcastsBroadcastStatus.ENDED,
  PotcastsBroadcastStatus.INTERRUPTED,
];

/**
 * An accepted start call is not LIVE. ACTIVE from the stored job, or a matching
 * playlist report, is. Standard HLS only. This service does not resize the room.
 */
export function decideBroadcastUpdate(
  row: { status: PotcastsBroadcastStatus; playlistKey: string | null },
  job: BroadcastJobSnapshot,
): {
  status: PotcastsBroadcastStatus;
  failureReason: string | null;
  endedAt: Date | null;
} | null {
  if (STICKY.includes(row.status)) return null;
  const playlistOk =
    Boolean(row.playlistKey) &&
    (job.playlistName === row.playlistKey ||
      job.playlistName.endsWith(`/${row.playlistKey}`));
  if (job.status === 'ACTIVE') {
    return { status: PotcastsBroadcastStatus.LIVE, failureReason: null, endedAt: null };
  }
  if (job.status === 'STARTING') {
    if (row.status === PotcastsBroadcastStatus.LIVE) return null;
    return {
      status: PotcastsBroadcastStatus.STARTING,
      failureReason: null,
      endedAt: null,
    };
  }
  if (job.status === 'ENDING') {
    return {
      status: PotcastsBroadcastStatus.STOPPING,
      failureReason: null,
      endedAt: null,
    };
  }
  if (job.status === 'COMPLETE') {
    if (row.status === PotcastsBroadcastStatus.STOPPING) {
      return {
        status: PotcastsBroadcastStatus.ENDED,
        failureReason: null,
        endedAt: new Date(),
      };
    }
    if (playlistOk && row.status === PotcastsBroadcastStatus.STARTING) {
      return {
        status: PotcastsBroadcastStatus.ENDED,
        failureReason: null,
        endedAt: new Date(),
      };
    }
    return {
      status: PotcastsBroadcastStatus.FAILED,
      failureReason: 'Egress ended before the broadcast was stopped',
      endedAt: new Date(),
    };
  }
  if (
    job.status === 'FAILED' ||
    job.status === 'LIMIT_REACHED' ||
    job.status === 'ABORTED'
  ) {
    return {
      status: PotcastsBroadcastStatus.FAILED,
      failureReason: job.error || 'Broadcast egress failed',
      endedAt: new Date(),
    };
  }
  return null;
}

function toView(row: BroadcastRow): BroadcastView {
  const sessionStatus = row.session?.status ?? null;
  const episodeStatus = row.episode?.status ?? null;
  return {
    id: row.id,
    episodeId: row.episodeId,
    sessionId: row.sessionId,
    status: row.status,
    egressId: row.egressId,
    failureReason: row.failureReason,
    attemptCount: row.attemptCount,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    sessionStatus,
    episodeStatus,
    canRetry:
      row.status === PotcastsBroadcastStatus.FAILED &&
      sessionStatus === 'LIVE' &&
      episodeStatus === 'SCHEDULED',
    canReconcile:
      Boolean(row.egressId) || row.status === PotcastsBroadcastStatus.STARTING,
  };
}

function failureMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Broadcast egress failed';
}

function isLivePlaylist(job: BroadcastJobSnapshot): boolean {
  return job.playlistName.includes('/potcasts/live/');
}

export class PotcastsBroadcastService {
  static async adminView(episodeId: string): Promise<BroadcastView | null> {
    const row = await PotcastsBroadcastRepository.findByEpisode(episodeId);
    return row ? toView(row) : null;
  }

  static async onSessionLive(input: {
    sessionId: string;
    episodeId: string;
    roomName: string;
  }): Promise<BroadcastView> {
    if (!input.roomName.startsWith('pc_')) {
      throw new ConflictError('Session room is not a POTCasts room');
    }
    const row = await PotcastsBroadcastRepository.createPending({
      sessionId: input.sessionId,
      episodeId: input.episodeId,
    });
    if (row.egressId && ACTIVE_ROW(row.status)) {
      await this.applyRemote(row);
      return this.requireView(input.episodeId);
    }
    const ours = (await this.listRoom(input.roomName)).filter(isLivePlaylist);
    if (ours.length > 1) {
      await PotcastsBroadcastRepository.markFailed(
        row.id,
        'More than one broadcast egress job exists for this room',
      );
      return this.requireView(input.episodeId);
    }
    if (ours.length === 1) {
      await this.adopt(row, ours[0]);
      return this.requireView(input.episodeId);
    }
    if (row.status === PotcastsBroadcastStatus.INTERRUPTED) {
      await this.startAttempt(
        row,
        row.attemptCount + 1,
        PotcastsBroadcastStatus.INTERRUPTED,
      );
      return this.requireView(input.episodeId);
    }
    if (row.attemptCount > 0 || row.status !== PotcastsBroadcastStatus.PENDING) {
      return toView(row);
    }
    if (
      !potcastsBroadcastUsesOverride() &&
      (!liveKitSettings() || !broadcastDestinationConfigured())
    ) {
      const claimed = await PotcastsBroadcastRepository.claimFirstAttempt(
        row.id,
        broadcastPlaylistKey(input.sessionId, 1),
      );
      if (claimed.count === 1) {
        await PotcastsBroadcastRepository.markFailed(
          row.id,
          !liveKitSettings()
            ? 'LiveKit is not configured'
            : 'S3 broadcast destination is not configured',
        );
      }
      return this.requireView(input.episodeId);
    }
    await this.startAttempt(row, 1, PotcastsBroadcastStatus.PENDING);
    return this.requireView(input.episodeId);
  }

  static async onSessionClosed(input: {
    episodeId: string;
    outcome: 'ended' | 'interrupted';
  }): Promise<void> {
    const existing = await PotcastsBroadcastRepository.findByEpisode(input.episodeId);
    if (!existing) return;
    let row = existing;
    if (input.outcome === 'interrupted') {
      row = await PotcastsBroadcastRepository.markInterrupted(row.id);
    } else {
      await PotcastsBroadcastRepository.markStopping(row.id);
      row = (await PotcastsBroadcastRepository.findByEpisode(input.episodeId)) ?? row;
    }
    if (!row.egressId) return;
    try {
      const stopped = await potcastsBroadcastGateway().stop(row.egressId);
      if (stopped.roomName && stopped.roomName !== row.session.livekitRoomName) return;
      await this.applySnapshot(row, stopped, `stop:${row.egressId}:${stopped.status}`);
    } catch (error) {
      if (input.outcome !== 'interrupted') {
        await PotcastsBroadcastRepository.markFailed(row.id, failureMessage(error));
      }
    }
  }

  static async retry(actor: Actor, episodeId: string): Promise<BroadcastView> {
    this.requireAdmin(actor);
    const row = await this.requireRow(episodeId);
    if (row.episode.status !== 'SCHEDULED') {
      throw new ConflictError('A cancelled episode cannot broadcast');
    }
    if (
      row.session.status !== 'LIVE' ||
      !row.session.livekitRoomName?.startsWith('pc_')
    ) {
      throw new ConflictError('Broadcast can only be retried while the session is live');
    }
    if (row.status !== PotcastsBroadcastStatus.FAILED) {
      throw new ConflictError('Only a failed broadcast can be retried');
    }
    await this.startAttempt(row, row.attemptCount + 1, PotcastsBroadcastStatus.FAILED);
    return this.requireView(episodeId);
  }

  static async reconcile(actor: Actor, episodeId: string): Promise<BroadcastView> {
    this.requireAdmin(actor);
    const row = await this.requireRow(episodeId);
    await this.applyRemote(row);
    return this.requireView(episodeId);
  }

  static async publicLive(episodeId: string): Promise<LiveGrant> {
    const row = await PotcastsBroadcastRepository.findByEpisode(episodeId);
    if (
      !row ||
      row.episode.status !== 'SCHEDULED' ||
      row.session.status !== 'LIVE' ||
      row.status !== PotcastsBroadcastStatus.LIVE ||
      !row.playlistKey
    ) {
      throw new NotFoundError('Live broadcast is not available');
    }
    return liveGrantSigner().sign({
      sessionId: row.sessionId,
      attempt: row.attemptCount,
    });
  }

  static async receiveWebhook(body: string, authorization: string | undefined) {
    let event: VerifiedBroadcastEvent | null;
    try {
      event = await potcastsBroadcastGateway().verifyWebhook(body, authorization);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new UnauthorizedError('Invalid LiveKit webhook signature');
    }
    if (!event || !event.roomName.startsWith('pc_')) return { ignored: true };
    const row = await PotcastsBroadcastRepository.findByEgressId(event.egressId);
    if (!row || row.egressId !== event.egressId) return { ignored: true };
    if (!row.session.livekitRoomName || row.session.livekitRoomName !== event.roomName) {
      return { ignored: true };
    }
    const result = await this.applySnapshot(row, event, event.eventId, event.kind);
    const current = await this.requireRow(row.episodeId);
    return {
      ignored: false,
      duplicate: result === 'duplicate',
      status: current.status,
    };
  }

  private static requireAdmin(actor: Actor) {
    if (actor.role !== Role.ADMIN)
      throw new ForbiddenError('You cannot manage this broadcast');
  }

  private static async requireRow(episodeId: string): Promise<BroadcastRow> {
    const row = await PotcastsBroadcastRepository.findByEpisode(episodeId);
    if (!row) throw new NotFoundError('Broadcast not found');
    return row;
  }

  private static async requireView(episodeId: string): Promise<BroadcastView> {
    return toView(await this.requireRow(episodeId));
  }

  private static async listRoom(roomName: string): Promise<BroadcastJobSnapshot[]> {
    try {
      return await potcastsBroadcastGateway().list({ roomName });
    } catch {
      return [];
    }
  }

  private static async startAttempt(
    row: BroadcastRow,
    attempt: number,
    from: PotcastsBroadcastStatus,
  ): Promise<void> {
    const playlistKey = broadcastPlaylistKey(row.sessionId, attempt);
    const claimed =
      from === PotcastsBroadcastStatus.PENDING
        ? await PotcastsBroadcastRepository.claimFirstAttempt(row.id, playlistKey)
        : await PotcastsBroadcastRepository.claimFrom(row.id, from, playlistKey, attempt);
    if (claimed.count !== 1) return;
    const roomName = row.session.livekitRoomName;
    if (!roomName?.startsWith('pc_')) {
      await PotcastsBroadcastRepository.markFailed(
        row.id,
        'Session room is not a POTCasts room',
      );
      return;
    }
    const active = (await this.listRoom(roomName)).filter(
      (job) => isLivePlaylist(job) && ACTIVE.includes(job.status),
    );
    if (active.length > 0) {
      await this.adopt({ ...row, playlistKey, attemptCount: attempt }, active[0]);
      return;
    }
    try {
      const started = await potcastsBroadcastGateway().startHls({
        roomName,
        filenamePrefix: broadcastSegmentPrefix(row.sessionId, attempt),
        playlistName: playlistKey,
        webhookUrl: potcastsBroadcastWebhookUrl(),
      });
      await PotcastsBroadcastRepository.saveEgress(
        row.id,
        started.egressId,
        PotcastsBroadcastStatus.STARTING,
      );
    } catch (error) {
      await PotcastsBroadcastRepository.markFailed(row.id, failureMessage(error));
    }
  }

  private static async applyRemote(row: BroadcastRow): Promise<void> {
    if (!row.egressId) return;
    let jobs: BroadcastJobSnapshot[] = [];
    try {
      jobs = await potcastsBroadcastGateway().list({ egressId: row.egressId });
    } catch {
      return;
    }
    const job = jobs.find((item) => item.egressId === row.egressId);
    if (!job) return;
    if (
      job.roomName &&
      row.session.livekitRoomName &&
      job.roomName !== row.session.livekitRoomName
    ) {
      return;
    }
    await this.applySnapshot(
      row,
      job,
      `reconcile:${job.egressId}:${job.status}:${job.playlistName}`,
    );
  }

  private static async adopt(
    row: BroadcastRow,
    job: BroadcastJobSnapshot,
  ): Promise<void> {
    if (
      job.roomName &&
      row.session.livekitRoomName &&
      job.roomName !== row.session.livekitRoomName
    ) {
      return;
    }
    const saved = await PotcastsBroadcastRepository.saveEgress(
      row.id,
      job.egressId,
      PotcastsBroadcastStatus.STARTING,
    );
    await this.applySnapshot(
      saved,
      job,
      `adopt:${job.egressId}:${job.status}:${job.playlistName}`,
    );
  }

  private static applySnapshot(
    row: BroadcastRow,
    job: BroadcastJobSnapshot,
    eventId: string,
    kind = 'egress_status',
  ): Promise<'duplicate' | 'applied'> {
    const next = decideBroadcastUpdate(row, job);
    return PotcastsBroadcastRepository.commitEvent({
      broadcastId: row.id,
      eventId,
      kind,
      next,
    });
  }
}

function ACTIVE_ROW(status: PotcastsBroadcastStatus): boolean {
  return (
    status === PotcastsBroadcastStatus.STARTING ||
    status === PotcastsBroadcastStatus.LIVE ||
    status === PotcastsBroadcastStatus.STOPPING
  );
}
