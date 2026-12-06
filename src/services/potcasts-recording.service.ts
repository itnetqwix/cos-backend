import {
  PotcastsRecordingProcessingStatus,
  PotcastsReplayPublication,
  Role,
} from '@prisma/client';
import {
  PotcastsRecordingRepository,
  type RecordingRow,
} from '../repositories/potcasts-recording.repository.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/response.js';
import {
  potcastsEgressGateway,
  potcastsEgressUsesOverride,
  potcastsEgressWebhookUrl,
  recordingDestinationConfigured,
  type EgressJobSnapshot,
  type VerifiedEgressEvent,
} from './potcasts-egress.js';
import {
  potcastsRecordingObjectKey,
  recordingDeliverySigner,
} from './potcasts-recording-delivery.js';
import { liveKitSettings } from './zooteer-livekit.js';

type Actor = { id: string; role: Role };

export interface RecordingView {
  id: string;
  episodeId: string;
  sessionId: string;
  processingStatus: PotcastsRecordingProcessingStatus;
  publication: PotcastsReplayPublication;
  egressId: string | null;
  failureReason: string | null;
  attemptCount: number;
  interrupted: boolean;
  startedAt: Date | null;
  completedAt: Date | null;
  publishedAt: Date | null;
  sessionStatus: string | null;
  canPublish: boolean;
  canRetry: boolean;
  canUnpublish: boolean;
  canRestrict: boolean;
}

const ACTIVE: EgressJobSnapshot['status'][] = ['STARTING', 'ACTIVE', 'ENDING'];

export type ReplayViewerStatus =
  'READY' | 'PROCESSING' | 'FAILED' | 'UNPUBLISHED' | 'UNAVAILABLE';

const PROCESSING_STATUSES = new Set(['PENDING', 'STARTING', 'RECORDING', 'STOPPING']);

/** READY is the only playable viewer state. It is COMPLETE, published, and ended. */
export function replayAvailability(
  row: {
    interrupted: boolean;
    processingStatus: string;
    publication: string;
    objectKey: string | null;
    sessionStatus: string | null;
  } | null,
): { status: ReplayViewerStatus; message: string } {
  if (!row || row.interrupted) {
    return { status: 'UNAVAILABLE', message: 'Replay is not available' };
  }
  if (row.processingStatus === 'FAILED' || row.processingStatus === 'ABORTED') {
    return { status: 'FAILED', message: 'This recording could not be completed.' };
  }
  if (PROCESSING_STATUSES.has(row.processingStatus)) {
    return { status: 'PROCESSING', message: 'Recording is being processed' };
  }
  if (
    row.processingStatus !== 'COMPLETE' ||
    !row.objectKey ||
    row.sessionStatus !== 'ENDED'
  ) {
    return { status: 'UNAVAILABLE', message: 'Replay is not available' };
  }
  if (row.publication !== 'PUBLIC') {
    return { status: 'UNPUBLISHED', message: 'This replay has not been published.' };
  }
  return { status: 'READY', message: 'Replay ready' };
}

export function recordingFileMatches(
  objectKey: string,
  fileName: string,
  fileLocation: string,
): boolean {
  if (!objectKey) return false;
  return [fileName, fileLocation].some((value) => {
    if (!value) return false;
    return value === objectKey || value.endsWith(`/${objectKey}`);
  });
}

/**
 * A start acknowledgement is not success. COMPLETE requires the private file
 * we asked egress to write. Publication is never changed here.
 */
export function decideProcessingUpdate(
  row: { processingStatus: PotcastsRecordingProcessingStatus; objectKey: string | null },
  job: EgressJobSnapshot,
): {
  processingStatus: PotcastsRecordingProcessingStatus;
  failureReason: string | null;
  completedAt: Date | null;
} | null {
  if (row.processingStatus === PotcastsRecordingProcessingStatus.COMPLETE) return null;
  const terminal =
    row.processingStatus === PotcastsRecordingProcessingStatus.FAILED ||
    row.processingStatus === PotcastsRecordingProcessingStatus.ABORTED;
  if (job.status === 'COMPLETE') {
    if (!recordingFileMatches(row.objectKey ?? '', job.fileName, job.fileLocation)) {
      return {
        processingStatus: PotcastsRecordingProcessingStatus.FAILED,
        failureReason: 'Egress ended without the private recording file',
        completedAt: null,
      };
    }
    return {
      processingStatus: PotcastsRecordingProcessingStatus.COMPLETE,
      failureReason: null,
      completedAt: new Date(),
    };
  }
  if (job.status === 'FAILED' || job.status === 'LIMIT_REACHED') {
    return {
      processingStatus: PotcastsRecordingProcessingStatus.FAILED,
      failureReason: job.error || 'Egress failed',
      completedAt: null,
    };
  }
  if (job.status === 'ABORTED') {
    return {
      processingStatus: PotcastsRecordingProcessingStatus.ABORTED,
      failureReason: job.error || 'Egress aborted',
      completedAt: null,
    };
  }
  if (terminal) return null;
  if (job.status === 'ACTIVE') {
    return {
      processingStatus: PotcastsRecordingProcessingStatus.RECORDING,
      failureReason: null,
      completedAt: null,
    };
  }
  if (job.status === 'ENDING') {
    return {
      processingStatus: PotcastsRecordingProcessingStatus.STOPPING,
      failureReason: null,
      completedAt: null,
    };
  }
  if (
    job.status === 'STARTING' &&
    row.processingStatus !== PotcastsRecordingProcessingStatus.RECORDING
  ) {
    return {
      processingStatus: PotcastsRecordingProcessingStatus.STARTING,
      failureReason: null,
      completedAt: null,
    };
  }
  return null;
}

function toView(row: RecordingRow): RecordingView {
  const sessionStatus = row.session?.status ?? null;
  return {
    id: row.id,
    episodeId: row.episodeId,
    sessionId: row.sessionId,
    processingStatus: row.processingStatus,
    publication: row.publication,
    egressId: row.egressId,
    failureReason: row.failureReason,
    attemptCount: row.attemptCount,
    interrupted: row.interrupted,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    publishedAt: row.publishedAt,
    sessionStatus,
    canPublish:
      row.processingStatus === PotcastsRecordingProcessingStatus.COMPLETE &&
      !row.interrupted &&
      row.publication !== PotcastsReplayPublication.PUBLIC &&
      Boolean(row.objectKey),
    canRetry:
      row.processingStatus === PotcastsRecordingProcessingStatus.FAILED &&
      !row.interrupted &&
      sessionStatus === 'LIVE',
    canUnpublish: row.publication === PotcastsReplayPublication.PUBLIC,
    canRestrict:
      row.publication !== PotcastsReplayPublication.RESTRICTED &&
      row.processingStatus === PotcastsRecordingProcessingStatus.COMPLETE &&
      !row.interrupted,
  };
}

function failureMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Egress request failed';
}

export class PotcastsRecordingService {
  static async summaryForSession(sessionId: string): Promise<RecordingView | null> {
    const row = await PotcastsRecordingRepository.findBySession(sessionId);
    return row ? toView(row) : null;
  }

  static async adminView(episodeId: string): Promise<RecordingView | null> {
    const row = await PotcastsRecordingRepository.findByEpisode(episodeId);
    return row ? toView(row) : null;
  }

  static async onSessionLive(input: {
    sessionId: string;
    episodeId: string;
    roomName: string;
  }): Promise<RecordingView> {
    if (!input.roomName.startsWith('pc_')) {
      throw new ConflictError('Session room is not a POTCasts room');
    }
    const row = await PotcastsRecordingRepository.createPending({
      sessionId: input.sessionId,
      episodeId: input.episodeId,
    });
    if (row.egressId) {
      await this.applyRemote(row);
      return this.requireView(input.episodeId);
    }
    const jobs = await this.listRoom(input.roomName);
    if (jobs.length > 1) {
      await PotcastsRecordingRepository.markFailed(
        row.id,
        'More than one egress job exists for this room',
      );
      return this.requireView(input.episodeId);
    }
    if (jobs.length === 1) {
      await this.adopt(row, jobs[0]);
      return this.requireView(input.episodeId);
    }
    if (row.attemptCount > 0 || row.interrupted) {
      return toView(row);
    }
    if (
      !potcastsEgressUsesOverride() &&
      (!liveKitSettings() || !recordingDestinationConfigured())
    ) {
      const claimed = await PotcastsRecordingRepository.claimFirstAttempt(
        row.id,
        potcastsRecordingObjectKey(input.sessionId, 1),
      );
      if (claimed.count === 1) {
        await PotcastsRecordingRepository.markFailed(
          row.id,
          !liveKitSettings()
            ? 'LiveKit is not configured'
            : 'S3 recording destination is not configured',
        );
      }
      return this.requireView(input.episodeId);
    }
    const objectKey = potcastsRecordingObjectKey(input.sessionId, 1);
    const claimed = await PotcastsRecordingRepository.claimFirstAttempt(
      row.id,
      objectKey,
    );
    if (claimed.count !== 1) return this.requireView(input.episodeId);
    try {
      const started = await potcastsEgressGateway().startRoomComposite({
        roomName: input.roomName,
        filepath: objectKey,
        webhookUrl: potcastsEgressWebhookUrl(),
      });
      await PotcastsRecordingRepository.saveEgress(
        row.id,
        started.egressId,
        PotcastsRecordingProcessingStatus.STARTING,
      );
    } catch (error) {
      await PotcastsRecordingRepository.markFailed(row.id, failureMessage(error));
    }
    return this.requireView(input.episodeId);
  }

  static async onSessionClosed(input: {
    episodeId: string;
    outcome: 'ended' | 'interrupted';
  }): Promise<void> {
    const existing = await PotcastsRecordingRepository.findByEpisode(input.episodeId);
    if (!existing) return;
    let row = existing;
    if (input.outcome === 'interrupted') {
      row = await PotcastsRecordingRepository.markInterrupted(row.id);
    }
    if (!row.egressId) {
      if (
        input.outcome === 'interrupted' &&
        row.processingStatus === PotcastsRecordingProcessingStatus.PENDING
      ) {
        await PotcastsRecordingRepository.commitEvent({
          recordingId: row.id,
          eventId: `interrupt:${row.id}`,
          kind: 'session_interrupted',
          next: {
            processingStatus: PotcastsRecordingProcessingStatus.ABORTED,
            failureReason: 'Session interrupted',
            completedAt: null,
          },
        });
      }
      return;
    }
    try {
      const stopped = await potcastsEgressGateway().stop(row.egressId);
      await this.applySnapshot(row, stopped, `stop:${row.egressId}:${stopped.status}`);
    } catch (error) {
      await PotcastsRecordingRepository.markStopping(row.id);
      if (row.processingStatus !== PotcastsRecordingProcessingStatus.COMPLETE) {
        await PotcastsRecordingRepository.markFailed(row.id, failureMessage(error));
      }
    }
  }

  static async retry(actor: Actor, episodeId: string): Promise<RecordingView> {
    this.requireAdmin(actor);
    const row = await this.requireRow(episodeId);
    if (row.interrupted || row.session.status === 'INTERRUPTED') {
      throw new ConflictError('An interrupted recording cannot be retried');
    }
    if (row.processingStatus !== PotcastsRecordingProcessingStatus.FAILED) {
      throw new ConflictError('Only a failed recording can be retried');
    }
    if (
      row.session.status !== 'LIVE' ||
      !row.session.livekitRoomName?.startsWith('pc_')
    ) {
      throw new ConflictError('Recording can only be retried while the session is live');
    }
    const roomName = row.session.livekitRoomName;
    const claimed = await PotcastsRecordingRepository.claimRetry(row.id);
    if (claimed.count !== 1) {
      throw new ConflictError('Recording retry is already in progress');
    }
    const attempt = row.attemptCount + 1;
    const objectKey = potcastsRecordingObjectKey(row.sessionId, attempt);
    await PotcastsRecordingRepository.setObjectKey(row.id, objectKey);
    const jobs = await this.listRoom(roomName);
    const active = jobs.filter((job) => ACTIVE.includes(job.status));
    if (active.length > 0) {
      await this.adopt({ ...row, objectKey }, active[0]);
      return this.requireView(episodeId);
    }
    try {
      const started = await potcastsEgressGateway().startRoomComposite({
        roomName,
        filepath: objectKey,
        webhookUrl: potcastsEgressWebhookUrl(),
      });
      await PotcastsRecordingRepository.saveEgress(
        row.id,
        started.egressId,
        PotcastsRecordingProcessingStatus.STARTING,
      );
    } catch (error) {
      await PotcastsRecordingRepository.markFailed(row.id, failureMessage(error));
    }
    return this.requireView(episodeId);
  }

  static async reconcile(actor: Actor, episodeId: string): Promise<RecordingView> {
    this.requireAdmin(actor);
    const row = await this.requireRow(episodeId);
    await this.applyRemote(row);
    return this.requireView(episodeId);
  }

  static async publish(actor: Actor, episodeId: string): Promise<RecordingView> {
    this.requireAdmin(actor);
    const row = await this.requireRow(episodeId);
    if (row.interrupted || row.session.status === 'INTERRUPTED') {
      throw new ConflictError('An interrupted recording cannot be published');
    }
    if (
      row.processingStatus !== PotcastsRecordingProcessingStatus.COMPLETE ||
      !row.objectKey
    ) {
      throw new ConflictError('Recording processing has not succeeded');
    }
    const updated = await PotcastsRecordingRepository.setPublication({
      id: row.id,
      publication: PotcastsReplayPublication.PUBLIC,
      publishedById: actor.id,
      publishedAt: new Date(),
    });
    return toView(updated);
  }

  static async unpublish(actor: Actor, episodeId: string): Promise<RecordingView> {
    return this.setPublication(actor, episodeId, PotcastsReplayPublication.UNPUBLISHED);
  }

  static async restrict(actor: Actor, episodeId: string): Promise<RecordingView> {
    return this.setPublication(actor, episodeId, PotcastsReplayPublication.RESTRICTED);
  }

  static async publicReplay(episodeId: string): Promise<{
    url: string;
    expiresInSeconds: number;
    viewerStatus: 'READY';
    title: string | null;
  }> {
    const row = await PotcastsRecordingRepository.findByEpisode(episodeId);
    const availability = replayAvailability(
      row
        ? {
            interrupted: row.interrupted,
            processingStatus: row.processingStatus,
            publication: row.publication,
            objectKey: row.objectKey,
            sessionStatus: row.session.status,
          }
        : null,
    );
    const title = row && 'episode' in row ? (row.episode?.title ?? null) : null;
    if (availability.status !== 'READY' || !row?.objectKey) {
      throw new NotFoundError(availability.message, {
        viewerStatus: availability.status,
        title,
      });
    }
    const signed = await recordingDeliverySigner().sign(row.objectKey);
    return { ...signed, viewerStatus: 'READY' as const, title };
  }

  static async receiveWebhook(body: string, authorization: string | undefined) {
    let event: VerifiedEgressEvent | null;
    try {
      event = await potcastsEgressGateway().verifyWebhook(body, authorization);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new UnauthorizedError('Invalid LiveKit webhook signature');
    }
    if (!event || !event.roomName.startsWith('pc_')) return { ignored: true };
    const row = await PotcastsRecordingRepository.findByEgressId(event.egressId);
    if (!row) return { ignored: true };
    const result = await this.applySnapshot(row, event, event.eventId, event.kind);
    return {
      ignored: false,
      duplicate: result === 'duplicate',
      processingStatus: (await this.requireRow(row.episodeId)).processingStatus,
    };
  }

  private static requireAdmin(actor: Actor) {
    if (actor.role !== Role.ADMIN) {
      throw new ForbiddenError('You cannot manage this recording');
    }
  }

  private static async requireRow(episodeId: string): Promise<RecordingRow> {
    const row = await PotcastsRecordingRepository.findByEpisode(episodeId);
    if (!row) throw new NotFoundError('Recording not found');
    return row;
  }

  private static async requireView(episodeId: string): Promise<RecordingView> {
    return toView(await this.requireRow(episodeId));
  }

  private static async setPublication(
    actor: Actor,
    episodeId: string,
    publication: PotcastsReplayPublication,
  ): Promise<RecordingView> {
    this.requireAdmin(actor);
    const row = await this.requireRow(episodeId);
    const updated = await PotcastsRecordingRepository.setPublication({
      id: row.id,
      publication,
      publishedById:
        publication === PotcastsReplayPublication.PUBLIC ? actor.id : row.publishedById,
      publishedAt: publication === PotcastsReplayPublication.PUBLIC ? new Date() : null,
    });
    return toView(updated);
  }

  private static async listRoom(roomName: string): Promise<EgressJobSnapshot[]> {
    try {
      return await potcastsEgressGateway().list({ roomName });
    } catch {
      return [];
    }
  }

  private static async applyRemote(row: RecordingRow): Promise<void> {
    let jobs: EgressJobSnapshot[] = [];
    try {
      if (row.egressId) {
        jobs = await potcastsEgressGateway().list({ egressId: row.egressId });
      } else if (row.session.livekitRoomName?.startsWith('pc_')) {
        jobs = await potcastsEgressGateway().list({
          roomName: row.session.livekitRoomName,
        });
        if (jobs.length === 1 && !row.egressId) {
          row = await this.adopt(row, jobs[0]);
          return;
        }
        if (jobs.length > 1 && !row.egressId) {
          await PotcastsRecordingRepository.markFailed(
            row.id,
            'More than one egress job exists for this room',
          );
          return;
        }
      }
    } catch {
      return;
    }
    const job = jobs[0];
    if (!job) return;
    await this.applySnapshot(
      row,
      job,
      `reconcile:${job.egressId}:${job.status}:${job.fileName}`,
    );
  }

  private static async adopt(
    row: RecordingRow,
    job: EgressJobSnapshot,
  ): Promise<RecordingRow> {
    const status =
      job.status === 'ACTIVE'
        ? PotcastsRecordingProcessingStatus.RECORDING
        : job.status === 'ENDING'
          ? PotcastsRecordingProcessingStatus.STOPPING
          : PotcastsRecordingProcessingStatus.STARTING;
    const saved = await PotcastsRecordingRepository.saveEgress(
      row.id,
      job.egressId,
      status,
    );
    await this.applySnapshot(
      saved,
      job,
      `adopt:${job.egressId}:${job.status}:${job.fileName}`,
    );
    return (await PotcastsRecordingRepository.findBySession(row.sessionId)) ?? saved;
  }

  private static async applySnapshot(
    row: RecordingRow,
    job: EgressJobSnapshot,
    eventId: string,
    kind = 'egress_status',
  ): Promise<'duplicate' | 'applied'> {
    const next = decideProcessingUpdate(row, job);
    return PotcastsRecordingRepository.commitEvent({
      recordingId: row.id,
      eventId,
      kind,
      next,
    });
  }
}
