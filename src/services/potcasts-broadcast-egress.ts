import {
  EgressClient,
  EgressInfo,
  EgressStatus,
  S3Upload,
  SegmentedFileOutput,
  SegmentedFileProtocol,
  WebhookConfig,
  WebhookReceiver,
} from 'livekit-server-sdk';
import { env } from '../config/env.js';
import { awsDestinationReady } from './potcasts-egress.js';
import { liveKitNotConfigured, liveKitSettings } from './zooteer-livekit.js';

export type BroadcastJobStatus =
  'STARTING' | 'ACTIVE' | 'ENDING' | 'COMPLETE' | 'FAILED' | 'ABORTED' | 'LIMIT_REACHED';

export interface BroadcastJobSnapshot {
  egressId: string;
  roomName: string;
  status: BroadcastJobStatus;
  error: string;
  playlistName: string;
}

export interface VerifiedBroadcastEvent extends BroadcastJobSnapshot {
  eventId: string;
  kind: 'egress_started' | 'egress_updated' | 'egress_ended';
}

export interface PotcastsBroadcastGateway {
  startHls(input: {
    roomName: string;
    filenamePrefix: string;
    playlistName: string;
    webhookUrl: string | null;
  }): Promise<{ egressId: string }>;
  stop(egressId: string): Promise<BroadcastJobSnapshot>;
  list(input: { roomName?: string; egressId?: string }): Promise<BroadcastJobSnapshot[]>;
  verifyWebhook(
    body: string,
    authorization: string | undefined,
  ): Promise<VerifiedBroadcastEvent | null>;
}

/** Proposed HLS segment length from LiveKit's own example. Not a frozen product rule. Not LL-HLS. */
export const POTCASTS_HLS_SEGMENT_SECONDS = 2;

export function potcastsBroadcastWebhookUrl(): string | null {
  const origin = env.API_PUBLIC_ORIGIN.trim().replace(/\/$/, '');
  if (!origin.startsWith('https://')) return null;
  if (/localhost|127\.0\.0\.1/i.test(origin)) return null;
  return `${origin}/api/v1/potcasts/livekit/broadcast-webhook`;
}

export function broadcastDestinationConfigured(): boolean {
  return awsDestinationReady({
    region: env.AWS_REGION,
    bucket: env.AWS_S3_BUCKET,
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  });
}

export function broadcastPlaylistKey(sessionId: string, attempt: number): string {
  return `potcasts/live/${sessionId}/${attempt}/live.m3u8`;
}

export function broadcastSegmentPrefix(sessionId: string, attempt: number): string {
  return `potcasts/live/${sessionId}/${attempt}/seg`;
}

function httpHost(url: string): string {
  return url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
}

function statusName(status: EgressStatus): BroadcastJobStatus {
  switch (status) {
    case EgressStatus.EGRESS_STARTING:
      return 'STARTING';
    case EgressStatus.EGRESS_ACTIVE:
      return 'ACTIVE';
    case EgressStatus.EGRESS_ENDING:
      return 'ENDING';
    case EgressStatus.EGRESS_COMPLETE:
      return 'COMPLETE';
    case EgressStatus.EGRESS_ABORTED:
      return 'ABORTED';
    case EgressStatus.EGRESS_LIMIT_REACHED:
      return 'LIMIT_REACHED';
    default:
      return 'FAILED';
  }
}

function snapshotFromInfo(info: EgressInfo): BroadcastJobSnapshot {
  const segments = info.segmentResults[0];
  return {
    egressId: info.egressId,
    roomName: info.roomName,
    status: statusName(info.status),
    error: info.error ?? '',
    playlistName: segments?.livePlaylistName || segments?.playlistName || '',
  };
}

class ServerPotcastsBroadcastGateway implements PotcastsBroadcastGateway {
  private client(): EgressClient {
    const settings = liveKitSettings();
    if (!settings) throw liveKitNotConfigured();
    return new EgressClient(httpHost(settings.url), settings.apiKey, settings.apiSecret);
  }

  async startHls(input: {
    roomName: string;
    filenamePrefix: string;
    playlistName: string;
    webhookUrl: string | null;
  }): Promise<{ egressId: string }> {
    const settings = liveKitSettings();
    if (!settings) throw liveKitNotConfigured();
    if (!broadcastDestinationConfigured()) {
      throw new Error('S3 broadcast destination is not configured');
    }
    const output = new SegmentedFileOutput({
      protocol: SegmentedFileProtocol.HLS_PROTOCOL,
      filenamePrefix: input.filenamePrefix,
      playlistName: input.playlistName,
      livePlaylistName: input.playlistName,
      segmentDuration: POTCASTS_HLS_SEGMENT_SECONDS,
      disableManifest: true,
      output: {
        case: 's3',
        value: new S3Upload({
          accessKey: env.AWS_ACCESS_KEY_ID,
          secret: env.AWS_SECRET_ACCESS_KEY,
          region: env.AWS_REGION,
          bucket: env.AWS_S3_BUCKET,
        }),
      },
    });
    const webhooks = input.webhookUrl
      ? [new WebhookConfig({ url: input.webhookUrl })]
      : [];
    const info = await this.client().startRoomCompositeEgress(input.roomName, output, {
      webhooks,
    });
    if (!info.egressId) throw new Error('Egress start did not return an id');
    return { egressId: info.egressId };
  }

  async stop(egressId: string): Promise<BroadcastJobSnapshot> {
    return snapshotFromInfo(await this.client().stopEgress(egressId));
  }

  async list(input: {
    roomName?: string;
    egressId?: string;
  }): Promise<BroadcastJobSnapshot[]> {
    const rows = await this.client().listEgress({
      roomName: input.roomName,
      egressId: input.egressId,
    });
    return rows.map((row) => snapshotFromInfo(row));
  }

  async verifyWebhook(
    body: string,
    authorization: string | undefined,
  ): Promise<VerifiedBroadcastEvent | null> {
    const settings = liveKitSettings();
    if (!settings) throw liveKitNotConfigured();
    const receiver = new WebhookReceiver(settings.apiKey, settings.apiSecret);
    const event = await receiver.receive(body, authorization);
    if (
      event.event !== 'egress_started' &&
      event.event !== 'egress_updated' &&
      event.event !== 'egress_ended'
    ) {
      return null;
    }
    if (!event.egressInfo?.egressId) return null;
    const job = snapshotFromInfo(event.egressInfo);
    const eventId =
      event.id ||
      `${job.egressId}:${event.event}:${job.status}:${event.egressInfo.endedAt.toString()}`;
    return { ...job, eventId, kind: event.event };
  }
}

let override: PotcastsBroadcastGateway | null = null;

export function setPotcastsBroadcastGateway(next: PotcastsBroadcastGateway | null): void {
  override = next;
}

export function potcastsBroadcastUsesOverride(): boolean {
  return override !== null;
}

export function potcastsBroadcastGateway(): PotcastsBroadcastGateway {
  if (override) return override;
  return new ServerPotcastsBroadcastGateway();
}
