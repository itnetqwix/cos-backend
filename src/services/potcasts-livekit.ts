import { randomBytes } from 'node:crypto';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import {
  activeLiveKitGateway,
  liveKitNotConfigured,
  liveKitSettings,
} from './zooteer-livekit.js';

/** POTCasts publish grant. Recording and egress stays off. Not the Zooteer grant. */
export function potcastsPublishGrant(room: string) {
  return {
    roomJoin: true,
    room,
    roomCreate: false,
    roomList: false,
    roomRecord: false,
    roomAdmin: false,
    canPublish: true,
    canSubscribe: true,
    canPublishData: false,
    canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
    canUpdateOwnMetadata: false,
    recorder: false,
  };
}

/** Host plus guest. Do not raise this for egress without a recorded production result. */
export const POTCASTS_ROOM_PARTICIPANT_CAP = 2;

export function generatePotcastsRoomName(): string {
  return `pc_${randomBytes(18).toString('base64url')}`;
}

export interface PotcastsRoomGateway {
  url: string;
  createRoom(name: string, maxParticipants: number): Promise<void>;
  deleteRoom(name: string): Promise<void>;
  issueToken(input: { identity: string; name: string; room: string }): Promise<string>;
}

class ServerPotcastsRoomGateway implements PotcastsRoomGateway {
  constructor(readonly url: string) {}

  createRoom(name: string, maxParticipants: number): Promise<void> {
    return activeLiveKitGateway().createRoom(name, maxParticipants);
  }

  deleteRoom(name: string): Promise<void> {
    return activeLiveKitGateway().deleteRoom(name);
  }

  async issueToken(input: {
    identity: string;
    name: string;
    room: string;
  }): Promise<string> {
    const settings = liveKitSettings();
    if (!settings) throw liveKitNotConfigured();
    const token = new AccessToken(settings.apiKey, settings.apiSecret, {
      identity: input.identity,
      name: input.name,
      ttl: settings.ttlSeconds,
    });
    token.addGrant(potcastsPublishGrant(input.room));
    return token.toJwt();
  }
}

let override: PotcastsRoomGateway | null = null;

export function setPotcastsRoomGateway(next: PotcastsRoomGateway | null): void {
  override = next;
}

export function potcastsRoomGateway(): PotcastsRoomGateway {
  if (override) return override;
  const settings = liveKitSettings();
  if (!settings) throw liveKitNotConfigured();
  return new ServerPotcastsRoomGateway(settings.url);
}
