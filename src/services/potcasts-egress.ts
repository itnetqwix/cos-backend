import { S3Client } from '@aws-sdk/client-s3';
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts';
import {
  EgressClient,
  EgressInfo,
  EgressStatus,
  EncodedFileOutput,
  EncodedFileType,
  S3Upload,
  WebhookConfig,
  WebhookReceiver,
} from 'livekit-server-sdk';
import { env } from '../config/env.js';
import { liveKitNotConfigured, liveKitSettings } from './zooteer-livekit.js';

export type EgressJobStatus =
  'STARTING' | 'ACTIVE' | 'ENDING' | 'COMPLETE' | 'FAILED' | 'ABORTED' | 'LIMIT_REACHED';

export interface EgressJobSnapshot {
  egressId: string;
  roomName: string;
  status: EgressJobStatus;
  error: string;
  fileName: string;
  fileLocation: string;
}

export interface VerifiedEgressEvent extends EgressJobSnapshot {
  eventId: string;
  kind: 'egress_started' | 'egress_updated' | 'egress_ended';
}

export interface PotcastsEgressGateway {
  startRoomComposite(input: {
    roomName: string;
    filepath: string;
    webhookUrl: string | null;
  }): Promise<{ egressId: string }>;
  stop(egressId: string): Promise<EgressJobSnapshot>;
  list(input: { roomName?: string; egressId?: string }): Promise<EgressJobSnapshot[]>;
  verifyWebhook(
    body: string,
    authorization: string | undefined,
  ): Promise<VerifiedEgressEvent | null>;
}

/**
 * Per-egress callback. Empty when the API origin is not a public https host.
 * The project webhook URL is not read or changed.
 */
export function potcastsEgressWebhookUrl(): string | null {
  const origin = env.API_PUBLIC_ORIGIN.trim().replace(/\/$/, '');
  if (!origin.startsWith('https://')) return null;
  if (/localhost|127\.0\.0\.1/i.test(origin)) return null;
  return `${origin}/api/v1/potcasts/livekit/egress-webhook`;
}

export function awsDestinationReady(input: {
  region?: string | null;
  bucket?: string | null;
  accessKeyId?: string | null;
  secretAccessKey?: string | null;
}): boolean {
  return Boolean(
    input.region?.trim() &&
    input.bucket?.trim() &&
    input.accessKeyId?.trim() &&
    input.secretAccessKey?.trim(),
  );
}

export function potcastsEgressRoleArn(): string {
  return (process.env.POTCASTS_EGRESS_ROLE_ARN || '').trim();
}

/** Static keys or a role the API can assume. The role is for LiveKit Cloud, not an EC2 profile by itself. */
export function potcastsS3Configured(): boolean {
  const region = env.AWS_REGION.trim();
  const bucket = env.AWS_S3_BUCKET.trim();
  if (!region || !bucket) return false;
  return (
    awsDestinationReady({
      region,
      bucket,
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    }) || Boolean(potcastsEgressRoleArn())
  );
}

export function recordingDestinationConfigured(): boolean {
  return potcastsS3Configured();
}

export async function potcastsS3Upload(): Promise<S3Upload> {
  const region = env.AWS_REGION.trim();
  const bucket = env.AWS_S3_BUCKET.trim();
  if (!region || !bucket) throw new Error('S3 recording destination is not configured');
  const roleArn = potcastsEgressRoleArn();
  if (
    !roleArn &&
    awsDestinationReady({
      region,
      bucket,
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    })
  ) {
    return new S3Upload({
      accessKey: env.AWS_ACCESS_KEY_ID,
      secret: env.AWS_SECRET_ACCESS_KEY,
      sessionToken: process.env.AWS_SESSION_TOKEN || '',
      region,
      bucket,
    });
  }
  if (!roleArn) throw new Error('S3 recording destination is not configured');
  const base = new S3Client({ region });
  const provider = base.config.credentials;
  if (!provider) throw new Error('S3 recording destination is not configured');
  const current = await provider();
  const assumed = await new STSClient({ region, credentials: current }).send(
    new AssumeRoleCommand({
      RoleArn: roleArn,
      RoleSessionName: 'potcasts-egress',
      DurationSeconds: 14400,
    }),
  );
  const creds = assumed.Credentials;
  if (!creds?.AccessKeyId || !creds.SecretAccessKey || !creds.SessionToken) {
    throw new Error('S3 recording destination is not configured');
  }
  return new S3Upload({
    accessKey: creds.AccessKeyId,
    secret: creds.SecretAccessKey,
    sessionToken: creds.SessionToken,
    region,
    bucket,
  });
}

function httpHost(url: string): string {
  return url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:');
}

function statusName(status: EgressStatus): EgressJobStatus {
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

function snapshotFromInfo(info: EgressInfo): EgressJobSnapshot {
  const file = info.fileResults[0];
  const legacy = info.result.case === 'file' ? info.result.value : undefined;
  return {
    egressId: info.egressId,
    roomName: info.roomName,
    status: statusName(info.status),
    error: info.error ?? '',
    fileName: file?.filename || legacy?.filename || '',
    fileLocation: file?.location || legacy?.location || '',
  };
}

class ServerPotcastsEgressGateway implements PotcastsEgressGateway {
  private client(): EgressClient {
    const settings = liveKitSettings();
    if (!settings) throw liveKitNotConfigured();
    return new EgressClient(httpHost(settings.url), settings.apiKey, settings.apiSecret);
  }

  async startRoomComposite(input: {
    roomName: string;
    filepath: string;
    webhookUrl: string | null;
  }): Promise<{ egressId: string }> {
    const settings = liveKitSettings();
    if (!settings) throw liveKitNotConfigured();
    if (!recordingDestinationConfigured()) {
      throw new Error('S3 recording destination is not configured');
    }
    const output = new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: input.filepath,
      disableManifest: true,
      output: {
        case: 's3',
        value: await potcastsS3Upload(),
      },
    });
    const webhooks = input.webhookUrl
      ? [new WebhookConfig({ url: input.webhookUrl })]
      : [];
    const info = await this.client().startRoomCompositeEgress(input.roomName, output, {
      webhooks,
    });
    if (!info.egressId) {
      throw new Error('Egress start did not return an id');
    }
    return { egressId: info.egressId };
  }

  async stop(egressId: string): Promise<EgressJobSnapshot> {
    return snapshotFromInfo(await this.client().stopEgress(egressId));
  }

  async list(input: {
    roomName?: string;
    egressId?: string;
  }): Promise<EgressJobSnapshot[]> {
    const rows = await this.client().listEgress({
      roomName: input.roomName,
      egressId: input.egressId,
    });
    return rows.map((row) => snapshotFromInfo(row));
  }

  async verifyWebhook(
    body: string,
    authorization: string | undefined,
  ): Promise<VerifiedEgressEvent | null> {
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

let override: PotcastsEgressGateway | null = null;

export function setPotcastsEgressGateway(next: PotcastsEgressGateway | null): void {
  override = next;
}

export function potcastsEgressUsesOverride(): boolean {
  return override !== null;
}

export function potcastsEgressGateway(): PotcastsEgressGateway {
  if (override) return override;
  return new ServerPotcastsEgressGateway();
}
