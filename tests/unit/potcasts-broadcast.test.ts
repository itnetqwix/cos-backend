import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PotcastsBroadcastStatus, Role } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { PotcastsBroadcastRepository } from '../../src/repositories/potcasts-broadcast.repository.js';
import { PotcastsRecordingRepository } from '../../src/repositories/potcasts-recording.repository.js';
import {
  setPotcastsBroadcastGateway,
  type BroadcastJobSnapshot,
  type VerifiedBroadcastEvent,
} from '../../src/services/potcasts-broadcast-egress.js';
import { PotcastsBroadcastService } from '../../src/services/potcasts-broadcast.service.js';
import { POTCASTS_ROOM_PARTICIPANT_CAP } from '../../src/services/potcasts-livekit.js';
import {
  createCloudFrontGrant,
  setLiveGrantSigner,
  sharedCookieDomain,
} from '../../src/services/potcasts-live-grant.js';
import { participantVideoGrant } from '../../src/services/zooteer-livekit.js';

const EPISODE = '11111111-1111-4111-8111-111111111111';
const SESSION = '33333333-3333-4333-8333-333333333333';
const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CREATOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PLAYLIST = `potcasts/live/${SESSION}/1/live.m3u8`;

describe('PC-M06 grant and isolation', () => {
  it('signs a short-lived cookie for the broadcast prefix only', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const before = Math.floor(Date.now() / 1000);
    const grant = createCloudFrontGrant({
      cdnHost: 'live.ripskis.com',
      keyPairId: 'APKAEXAMPLE',
      privateKey: pem,
      expiresInSeconds: 120,
      sessionId: SESSION,
      attempt: 1,
    });
    assert.equal(grant.expiresInSeconds, 120);
    assert.equal(grant.path, `/potcasts/live/${SESSION}/1/`);
    assert.equal(grant.playlistUrl, `https://live.ripskis.com/potcasts/live/${SESSION}/1/live.m3u8`);
    assert.equal(JSON.stringify(grant).includes('.mp4'), false);
    assert.equal(JSON.stringify(grant).includes('potcasts/recordings'), false);
    assert.equal(JSON.stringify(grant).toLowerCase().includes('livekit'), false);
    const policyJson = Buffer.from(
      grant.cookies['CloudFront-Policy'].replace(/-/g, '+').replace(/_/g, '=').replace(/~/g, '/'),
      'base64',
    ).toString('utf8');
    const policy = JSON.parse(policyJson) as {
      Statement: { Resource: string; Condition: { DateLessThan: { 'AWS:EpochTime': number } } }[];
    };
    assert.equal(policy.Statement[0].Resource, `https://live.ripskis.com/potcasts/live/${SESSION}/1/*`);
    const expiry = policy.Statement[0].Condition.DateLessThan['AWS:EpochTime'];
    assert.ok(expiry >= before + 120 && expiry <= before + 125);
    const signature = Buffer.from(
      grant.cookies['CloudFront-Signature'].replace(/-/g, '+').replace(/_/g, '=').replace(/~/g, '/'),
      'base64',
    );
    assert.equal(
      createVerify('RSA-SHA1').update(policyJson).verify(publicKey, signature),
      true,
    );
    assert.equal(sharedCookieDomain('api.ripskis.com', 'live.ripskis.com'), 'ripskis.com');
    assert.equal(sharedCookieDomain('api.ripskis.com', 'cdn.other.com'), null);
    const grantSource = readFileSync('src/services/potcasts-live-grant.ts', 'utf8');
    assert.equal(grantSource.includes('MEDIA_CDN_BASE_URL'), false);
    const broadcastSource = readFileSync('src/services/potcasts-broadcast.service.ts', 'utf8');
    assert.equal(broadcastSource.includes('PotcastsRecording'), false);
    assert.equal(broadcastSource.includes('participantVideoGrant'), false);
    assert.equal(broadcastSource.includes('zooteer-media'), false);
    assert.equal(readFileSync('src/services/zooteer-livekit.ts', 'utf8').includes('potcasts'), false);
    assert.equal(POTCASTS_ROOM_PARTICIPANT_CAP, 2);
    assert.equal(participantVideoGrant('pz_room').roomRecord, false);
  });
});

describe('PC-M06 broadcast', { concurrency: 1 }, () => {
  let app: FastifyInstance;
  let broadcast: Record<string, unknown> | null = null;
  let episodeStatus = 'SCHEDULED';
  let sessionStatus = 'LIVE';
  const events = new Set<string>();
  const jobs: BroadcastJobSnapshot[] = [];
  let starts = 0;
  let failStart = false;
  let webhookEvent: VerifiedBroadcastEvent | null = null;
  let webhookError: Error | null = null;
  let recordingTouched = false;

  function row() {
    if (!broadcast) return null;
    return {
      ...broadcast,
      session: { status: sessionStatus, livekitRoomName: 'pc_room' },
      episode: { status: episodeStatus },
    };
  }

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-secret-key-1234567890-cos-auth';
    PotcastsRecordingRepository.markFailed = async () => {
      recordingTouched = true;
      return { count: 1 } as never;
    };
    PotcastsBroadcastRepository.findBySession = async (sessionId) =>
      (broadcast?.sessionId === sessionId ? row() : null) as never;
    PotcastsBroadcastRepository.findByEpisode = async (episodeId) =>
      (broadcast?.episodeId === episodeId ? row() : null) as never;
    PotcastsBroadcastRepository.findByEgressId = async (egressId) =>
      (broadcast?.egressId === egressId ? row() : null) as never;
    PotcastsBroadcastRepository.createPending = async (input) => {
      if (!broadcast) {
        broadcast = {
          id: '44444444-4444-4444-8444-444444444444',
          ...input,
          status: PotcastsBroadcastStatus.PENDING,
          egressId: null,
          playlistKey: null,
          failureReason: null,
          attemptCount: 0,
          startedAt: null,
          endedAt: null,
        };
      }
      return row() as never;
    };
    PotcastsBroadcastRepository.claimFirstAttempt = async (id, playlistKey) => {
      if (!broadcast || broadcast.id !== id || broadcast.attemptCount !== 0 || broadcast.egressId) {
        return { count: 0 } as never;
      }
      broadcast.attemptCount = 1;
      broadcast.playlistKey = playlistKey;
      broadcast.status = PotcastsBroadcastStatus.STARTING;
      return { count: 1 } as never;
    };
    PotcastsBroadcastRepository.claimFrom = async (id, _from, playlistKey, attempt) => {
      if (!broadcast || broadcast.id !== id) return { count: 0 } as never;
      broadcast.attemptCount = attempt;
      broadcast.playlistKey = playlistKey;
      broadcast.egressId = null;
      broadcast.status = PotcastsBroadcastStatus.STARTING;
      broadcast.failureReason = null;
      return { count: 1 } as never;
    };
    PotcastsBroadcastRepository.saveEgress = async (_id, egressId, status) => {
      if (broadcast) {
        broadcast.egressId = egressId;
        broadcast.status = status;
        broadcast.startedAt = new Date();
      }
      return row() as never;
    };
    PotcastsBroadcastRepository.markFailed = async (_id, reason) => {
      if (
        broadcast &&
        broadcast.status !== PotcastsBroadcastStatus.ENDED &&
        broadcast.status !== PotcastsBroadcastStatus.INTERRUPTED
      ) {
        broadcast.status = PotcastsBroadcastStatus.FAILED;
        broadcast.failureReason = reason;
      }
      return { count: 1 } as never;
    };
    PotcastsBroadcastRepository.markStopping = async () => {
      if (
        broadcast &&
        ['PENDING', 'STARTING', 'LIVE'].includes(String(broadcast.status))
      ) {
        broadcast.status = PotcastsBroadcastStatus.STOPPING;
      }
      return { count: 1 } as never;
    };
    PotcastsBroadcastRepository.markInterrupted = async () => {
      if (broadcast) {
        broadcast.status = PotcastsBroadcastStatus.INTERRUPTED;
        broadcast.endedAt = new Date();
      }
      return row() as never;
    };
    PotcastsBroadcastRepository.commitEvent = async (input) => {
      if (events.has(input.eventId)) return 'duplicate' as never;
      events.add(input.eventId);
      if (
        broadcast &&
        input.next &&
        broadcast.status !== PotcastsBroadcastStatus.ENDED &&
        broadcast.status !== PotcastsBroadcastStatus.INTERRUPTED
      ) {
        broadcast.status = input.next.status;
        broadcast.failureReason = input.next.failureReason;
        if (input.next.endedAt) broadcast.endedAt = input.next.endedAt;
      }
      return 'applied' as never;
    };
    setPotcastsBroadcastGateway({
      async startHls(input) {
        starts += 1;
        if (failStart) throw new Error('hls down');
        const job: BroadcastJobSnapshot = {
          egressId: `hls-${starts}`,
          roomName: input.roomName,
          status: 'STARTING',
          error: '',
          playlistName: input.playlistName,
        };
        jobs.push(job);
        return { egressId: job.egressId };
      },
      async stop(egressId) {
        const job = jobs.find((item) => item.egressId === egressId);
        return (
          job && { ...job, status: 'ENDING' as const }
        ) || {
          egressId,
          roomName: 'pc_room',
          status: 'ENDING' as const,
          error: '',
          playlistName: PLAYLIST,
        };
      },
      async list(input) {
        return jobs.filter((job) => {
          if (input.egressId && job.egressId !== input.egressId) return false;
          if (input.roomName && job.roomName !== input.roomName) return false;
          return true;
        });
      },
      async verifyWebhook() {
        if (webhookError) throw webhookError;
        return webhookEvent;
      },
    });
    setLiveGrantSigner({
      async sign() {
        return {
          playlistUrl: 'https://live.example.test/potcasts/live/playlist.m3u8',
          path: `/potcasts/live/${SESSION}/1/`,
          expiresInSeconds: 120,
          cookies: {
            'CloudFront-Policy': 'policy',
            'CloudFront-Signature': 'signature',
            'CloudFront-Key-Pair-Id': 'key',
          },
        };
      },
    });
    app = await buildApp();
  });

  after(async () => {
    setPotcastsBroadcastGateway(null);
    setLiveGrantSigner(null);
    await app.close();
  });

  function bearer(id: string, role: Role) {
    return app.jwt.sign({ id, email: `${id.slice(0, 8)}@example.com`, role });
  }

  it('returns null when an episode has no broadcast and still rejects a creator', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/broadcast`,
      headers: { authorization: `Bearer ${bearer(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().data, null);
    const denied = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/broadcast`,
      headers: { authorization: `Bearer ${bearer(CREATOR, Role.CREATOR)}` },
    });
    assert.equal(denied.statusCode, 403);
  });

  it('starts one HLS job as STARTING and does not start another', async () => {
    const first = await PotcastsBroadcastService.onSessionLive({
      sessionId: SESSION,
      episodeId: EPISODE,
      roomName: 'pc_room',
    });
    assert.equal(starts, 1);
    assert.equal(first.status, 'STARTING');
    assert.equal(recordingTouched, false);
    assert.equal(Object.hasOwn(first, 'playlistKey'), false);
    const again = await PotcastsBroadcastService.onSessionLive({
      sessionId: SESSION,
      episodeId: EPISODE,
      roomName: 'pc_room',
    });
    assert.equal(starts, 1);
    assert.equal(again.egressId, 'hls-1');
    assert.equal(again.status, 'STARTING');
    const hidden = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/live`,
    });
    assert.equal(hidden.statusCode, 404);
  });

  it('becomes playable only after a verified active event for this job and room', async () => {
    webhookEvent = {
      eventId: 'evt-active',
      kind: 'egress_started',
      egressId: 'hls-1',
      roomName: 'pc_room',
      status: 'ACTIVE',
      error: '',
      playlistName: PLAYLIST,
    };
    const active = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/broadcast-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{}',
    });
    assert.equal(active.statusCode, 200);
    assert.equal(active.json().data.status, 'LIVE');
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/broadcast-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{}',
    });
    assert.equal(duplicate.json().data.duplicate, true);
    const live = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/live`,
    });
    assert.equal(live.statusCode, 200);
    assert.equal(live.json().data.expiresInSeconds, 120);
    assert.equal(live.json().data.playlistUrl, 'https://live.example.test/potcasts/live/playlist.m3u8');
    const body = JSON.stringify(live.json());
    assert.equal(body.includes('.mp4'), false);
    assert.equal(body.includes('playlistKey'), false);
    assert.equal(body.toLowerCase().includes('token'), false);
    assert.equal(Object.hasOwn(live.json().data, 'cookies'), true);

    webhookEvent = {
      eventId: 'evt-wrong-room',
      kind: 'egress_ended',
      egressId: 'hls-1',
      roomName: 'pz_room',
      status: 'FAILED',
      error: 'nope',
      playlistName: PLAYLIST,
    };
    const wrongRoom = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/broadcast-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{}',
    });
    assert.equal(wrongRoom.json().data.ignored, true);
    assert.equal(broadcast?.status, 'LIVE');

    webhookEvent = {
      eventId: 'evt-wrong-job',
      kind: 'egress_ended',
      egressId: 'hls-other',
      roomName: 'pc_room',
      status: 'FAILED',
      error: 'nope',
      playlistName: PLAYLIST,
    };
    const wrongJob = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/broadcast-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{}',
    });
    assert.equal(wrongJob.json().data.ignored, true);
    assert.equal(broadcast?.status, 'LIVE');
  });

  it('hides a cancelled episode and an interrupted or ended session', async () => {
    episodeStatus = 'CANCELLED';
    const cancelled = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/live`,
    });
    assert.equal(cancelled.statusCode, 404);
    episodeStatus = 'SCHEDULED';

    await PotcastsBroadcastService.onSessionClosed({ episodeId: EPISODE, outcome: 'interrupted' });
    assert.equal(broadcast?.status, 'INTERRUPTED');
    const interrupted = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/live`,
    });
    assert.equal(interrupted.statusCode, 404);

    broadcast = {
      ...(broadcast as object),
      status: PotcastsBroadcastStatus.LIVE,
      egressId: 'hls-1',
    };
    sessionStatus = 'ENDED';
    const endedSession = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/live`,
    });
    assert.equal(endedSession.statusCode, 404);
    sessionStatus = 'LIVE';
    await PotcastsBroadcastService.onSessionClosed({ episodeId: EPISODE, outcome: 'ended' });
    assert.equal(broadcast?.status, 'STOPPING');
    webhookEvent = {
      eventId: 'evt-complete',
      kind: 'egress_ended',
      egressId: 'hls-1',
      roomName: 'pc_room',
      status: 'COMPLETE',
      error: '',
      playlistName: PLAYLIST,
    };
    const completed = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/broadcast-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{}',
    });
    assert.equal(completed.json().data.status, 'ENDED');
    const afterEnd = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/live`,
    });
    assert.equal(afterEnd.statusCode, 404);
  });

  it('records a failed start once and lets an admin retry only while live', async () => {
    broadcast = null;
    events.clear();
    jobs.length = 0;
    starts = 0;
    failStart = true;
    sessionStatus = 'LIVE';
    const failed = await PotcastsBroadcastService.onSessionLive({
      sessionId: SESSION,
      episodeId: EPISODE,
      roomName: 'pc_room',
    });
    assert.equal(starts, 1);
    assert.equal(failed.status, 'FAILED');
    const again = await PotcastsBroadcastService.onSessionLive({
      sessionId: SESSION,
      episodeId: EPISODE,
      roomName: 'pc_room',
    });
    assert.equal(starts, 1);
    assert.equal(again.status, 'FAILED');
    const creator = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/broadcast/retry`,
      headers: { authorization: `Bearer ${bearer(CREATOR, Role.CREATOR)}` },
    });
    assert.equal(creator.statusCode, 403);
    sessionStatus = 'ENDED';
    await assert.rejects(
      () => PotcastsBroadcastService.retry({ id: ADMIN, role: Role.ADMIN }, EPISODE),
      /while the session is live/,
    );
    sessionStatus = 'LIVE';
    failStart = false;
    const retried = await PotcastsBroadcastService.retry({ id: ADMIN, role: Role.ADMIN }, EPISODE);
    assert.equal(starts, 2);
    assert.equal(retried.status, 'STARTING');
    assert.equal(recordingTouched, false);
  });

  it('rejects a bad broadcast webhook signature', async () => {
    webhookError = new Error('bad signature');
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/broadcast-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{}',
    });
    assert.equal(response.statusCode, 401);
    webhookError = null;
  });
});
