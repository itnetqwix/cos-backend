import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PotcastsLiveSessionStatus, Role } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { PotcastsGuestRepository } from '../../src/repositories/potcasts-guest.repository.js';
import { PotcastsSessionRepository } from '../../src/repositories/potcasts-session.repository.js';
import { participantVideoGrant } from '../../src/services/zooteer-livekit.js';
import {
  potcastsPublishGrant,
  setPotcastsRoomGateway,
  type PotcastsRoomGateway,
} from '../../src/services/potcasts-livekit.js';
import { PotcastsRecordingRepository } from '../../src/repositories/potcasts-recording.repository.js';
import { setPotcastsEgressGateway } from '../../src/services/potcasts-egress.js';
import { PotcastsBroadcastRepository } from '../../src/repositories/potcasts-broadcast.repository.js';
import { setPotcastsBroadcastGateway } from '../../src/services/potcasts-broadcast-egress.js';
import { hashInvitationToken } from '../../src/services/zooteer-invitation-token.js';

const HOST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const REGISTERED = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const EPISODE = '11111111-1111-4111-8111-111111111111';
const GUEST_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_RAW = 'external-guest-session-token-value';

describe('PC-M04 grants stay off the Zooteer grant', () => {
  it('does not turn on Zooteer recording', () => {
    const zooteer = participantVideoGrant('pz_room');
    const potcasts = potcastsPublishGrant('pc_room');
    assert.equal(zooteer.roomRecord, false);
    assert.equal(zooteer.recorder, false);
    assert.equal(potcasts.roomRecord, false);
    assert.equal(potcasts.recorder, false);
    assert.equal(potcasts.room, 'pc_room');
    assert.equal(zooteer.room, 'pz_room');
  });
});

describe('PC-M04 session and consent', { concurrency: 1 }, () => {
  let app: FastifyInstance;
  let episodeStatus = 'SCHEDULED';
  let guestKind: 'EXTERNAL' | 'REGISTERED' = 'EXTERNAL';
  let session: Record<string, unknown> | null = null;
  const rooms: string[] = [];
  const issued: { identity: string; room: string }[] = [];

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-secret-key-1234567890-cos-auth';
    process.env.POTCASTS_CONSENT_VERSION = 'pending-1';
    process.env.POTCASTS_CONSENT_TEXT = 'Test fixture wording, not legal copy.';
    const gateway: PotcastsRoomGateway = {
      url: 'wss://livekit.example',
      async createRoom(name, maxParticipants) {
        assert.equal(maxParticipants, 2);
        assert.match(name, /^pc_/);
        rooms.push(name);
      },
      async deleteRoom() {
        return undefined;
      },
      async issueToken(input) {
        issued.push(input);
        return `token-for-${input.identity}`;
      },
    };
    setPotcastsRoomGateway(gateway);
    let recording: Record<string, unknown> | null = null;
    const seenEvents = new Set<string>();
    const recordingRow = () =>
      recording
        ? {
            ...recording,
            session: {
              status: (session?.status as string) ?? 'PREPARING',
              livekitRoomName: (session?.livekitRoomName as string | null) ?? null,
            },
          }
        : null;
    PotcastsRecordingRepository.findBySession = async (sessionId) =>
      (recording?.sessionId === sessionId ? recordingRow() : null) as never;
    PotcastsRecordingRepository.findByEpisode = async (episodeId) =>
      (recording?.episodeId === episodeId ? recordingRow() : null) as never;
    PotcastsRecordingRepository.findByEgressId = async (egressId) =>
      (recording?.egressId === egressId ? recordingRow() : null) as never;
    PotcastsRecordingRepository.createPending = async (input) => {
      if (!recording) {
        recording = {
          id: 'rec-session',
          ...input,
          processingStatus: 'PENDING',
          publication: 'UNPUBLISHED',
          egressId: null,
          objectKey: null,
          failureReason: null,
          attemptCount: 0,
          interrupted: false,
          startedAt: null,
          completedAt: null,
          publishedAt: null,
          publishedById: null,
        };
      }
      return recordingRow() as never;
    };
    PotcastsRecordingRepository.claimFirstAttempt = async (id, objectKey) => {
      if (!recording || recording.id !== id || recording.attemptCount !== 0 || recording.egressId) {
        return { count: 0 } as never;
      }
      recording.attemptCount = 1;
      recording.objectKey = objectKey;
      recording.processingStatus = 'STARTING';
      return { count: 1 } as never;
    };
    PotcastsRecordingRepository.claimRetry = async () => ({ count: 0 }) as never;
    PotcastsRecordingRepository.setObjectKey = async (_id, objectKey) => {
      if (recording) recording.objectKey = objectKey;
      return recordingRow() as never;
    };
    PotcastsRecordingRepository.saveEgress = async (_id, egressId, status) => {
      if (recording) {
        recording.egressId = egressId;
        recording.processingStatus = status;
      }
      return recordingRow() as never;
    };
    PotcastsRecordingRepository.markFailed = async (_id, reason) => {
      if (recording && recording.processingStatus !== 'COMPLETE') {
        recording.processingStatus = 'FAILED';
        recording.failureReason = reason;
      }
      return { count: 1 } as never;
    };
    PotcastsRecordingRepository.markStopping = async () => ({ count: 1 }) as never;
    PotcastsRecordingRepository.markInterrupted = async () => {
      if (recording) {
        recording.interrupted = true;
        recording.publication = 'UNPUBLISHED';
      }
      return recordingRow() as never;
    };
    PotcastsRecordingRepository.setPublication = async (input) => {
      if (recording) recording.publication = input.publication;
      return recordingRow() as never;
    };
    PotcastsRecordingRepository.commitEvent = async (input) => {
      if (seenEvents.has(input.eventId)) return 'duplicate' as never;
      seenEvents.add(input.eventId);
      if (recording && input.next && recording.processingStatus !== 'COMPLETE') {
        recording.processingStatus = input.next.processingStatus;
        recording.failureReason = input.next.failureReason;
        recording.completedAt = input.next.completedAt;
      }
      return 'applied' as never;
    };
    let broadcast: Record<string, unknown> | null = null;
    const broadcastEvents = new Set<string>();
    const broadcastRow = () =>
      broadcast
        ? {
            ...broadcast,
            session: {
              status: (session?.status as string) ?? 'PREPARING',
              livekitRoomName: (session?.livekitRoomName as string | null) ?? null,
            },
            episode: { status: episodeStatus },
          }
        : null;
    PotcastsBroadcastRepository.findBySession = async (sessionId) =>
      (broadcast?.sessionId === sessionId ? broadcastRow() : null) as never;
    PotcastsBroadcastRepository.findByEpisode = async (episodeId) =>
      (broadcast?.episodeId === episodeId ? broadcastRow() : null) as never;
    PotcastsBroadcastRepository.findByEgressId = async (egressId) =>
      (broadcast?.egressId === egressId ? broadcastRow() : null) as never;
    PotcastsBroadcastRepository.createPending = async (input) => {
      if (!broadcast) {
        broadcast = {
          id: 'cast-session',
          ...input,
          status: 'PENDING',
          egressId: null,
          playlistKey: null,
          failureReason: null,
          attemptCount: 0,
          startedAt: null,
          endedAt: null,
        };
      }
      return broadcastRow() as never;
    };
    PotcastsBroadcastRepository.claimFirstAttempt = async (id, playlistKey) => {
      if (!broadcast || broadcast.id !== id || broadcast.attemptCount !== 0 || broadcast.egressId) {
        return { count: 0 } as never;
      }
      broadcast.attemptCount = 1;
      broadcast.playlistKey = playlistKey;
      broadcast.status = 'STARTING';
      return { count: 1 } as never;
    };
    PotcastsBroadcastRepository.claimFrom = async () => ({ count: 0 }) as never;
    PotcastsBroadcastRepository.saveEgress = async (_id, egressId, status) => {
      if (broadcast) {
        broadcast.egressId = egressId;
        broadcast.status = status;
      }
      return broadcastRow() as never;
    };
    PotcastsBroadcastRepository.markFailed = async (_id, reason) => {
      if (broadcast && broadcast.status !== 'INTERRUPTED' && broadcast.status !== 'ENDED') {
        broadcast.status = 'FAILED';
        broadcast.failureReason = reason;
      }
      return { count: 1 } as never;
    };
    PotcastsBroadcastRepository.markStopping = async () => {
      if (broadcast && ['PENDING', 'STARTING', 'LIVE'].includes(String(broadcast.status))) {
        broadcast.status = 'STOPPING';
      }
      return { count: 1 } as never;
    };
    PotcastsBroadcastRepository.markInterrupted = async () => {
      if (broadcast) {
        broadcast.status = 'INTERRUPTED';
        broadcast.endedAt = new Date();
      }
      return broadcastRow() as never;
    };
    PotcastsBroadcastRepository.commitEvent = async (input) => {
      if (broadcastEvents.has(input.eventId)) return 'duplicate' as never;
      broadcastEvents.add(input.eventId);
      if (broadcast && input.next && broadcast.status !== 'INTERRUPTED' && broadcast.status !== 'ENDED') {
        broadcast.status = input.next.status;
        broadcast.failureReason = input.next.failureReason;
      }
      return 'applied' as never;
    };
    setPotcastsBroadcastGateway({
      async startHls() {
        return { egressId: 'hls-session' };
      },
      async stop(egressId) {
        return {
          egressId,
          roomName: 'pc_session',
          status: 'ENDING',
          error: '',
          playlistName: '',
        };
      },
      async list() {
        return [];
      },
      async verifyWebhook() {
        return null;
      },
    });
    setPotcastsEgressGateway({
      async startRoomComposite() {
        return { egressId: 'eg-session' };
      },
      async stop(egressId) {
        return {
          egressId,
          roomName: 'pc_session',
          status: 'ENDING',
          error: '',
          fileName: '',
          fileLocation: '',
        };
      },
      async list() {
        return [];
      },
      async verifyWebhook() {
        return null;
      },
    });
    PotcastsSessionRepository.findEpisode = async () =>
      ({
        id: EPISODE,
        title: 'Pilot',
        status: episodeStatus,
        hostUserId: HOST,
        scheduledAt: new Date(Date.now() + 60 * 60 * 1000),
      }) as never;
    PotcastsSessionRepository.findApprovedHost = async () => null;
    PotcastsSessionRepository.findPendingHost = async () => null;
    PotcastsSessionRepository.findApprovedGuest = async () =>
      ({
        guestIdentityId: GUEST_ID,
        guestIdentity: {
          id: GUEST_ID,
          kind: guestKind,
          userId: guestKind === 'REGISTERED' ? REGISTERED : null,
          displayName: 'Ada',
        },
      }) as never;
    PotcastsSessionRepository.findByEpisode = async () => session as never;
    PotcastsSessionRepository.create = async () => {
      session = { id: 'sess-1', episodeId: EPISODE, status: PotcastsLiveSessionStatus.PREPARING, livekitRoomName: null, consents: [] };
      return session as never;
    };
    PotcastsSessionRepository.acceptConsent = async (input) => {
      const consents = session?.consents as { participantKey: string; consentVersion: string }[];
      if (!consents.some((row) => row.participantKey === input.participantKey && row.consentVersion === input.consentVersion)) {
        consents.push({ participantKey: input.participantKey, consentVersion: input.consentVersion });
      }
      return input as never;
    };
    PotcastsSessionRepository.markSeatEnded = async (_episodeId, seat) => {
      if (!session) return { count: 0 } as never;
      const field = seat === 'host' ? 'hostEndedAt' : 'guestEndedAt';
      if (session[field]) return { count: 0 } as never;
      session[field] = new Date();
      return { count: 1 } as never;
    };
    PotcastsSessionRepository.setStatus = async (input) => {
      if (!session || !(input.from as string[]).includes(session.status as string)) return { count: 0 } as never;
      session.status = input.status;
      if (input.livekitRoomName !== undefined) session.livekitRoomName = input.livekitRoomName;
      return { count: 1 } as never;
    };
    PotcastsGuestRepository.findJoinBySession = async (tokenHash) => {
      if (tokenHash !== hashInvitationToken(SESSION_RAW)) return null;
      return {
        tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
        guestIdentity: { id: GUEST_ID, kind: guestKind, displayName: 'Ada', userId: guestKind === 'REGISTERED' ? REGISTERED : null },
      } as never;
    };
    app = await buildApp();
  });

  after(async () => {
    setPotcastsRoomGateway(null);
    setPotcastsEgressGateway(null);
    setPotcastsBroadcastGateway(null);
    delete process.env.POTCASTS_CONSENT_TEXT;
    await app.close();
  });

  function bearer(id: string, role: Role) {
    return app.jwt.sign({ id, email: `${id.slice(0, 8)}@example.com`, role });
  }

  it('joins an approved host and guest in the window without a consent record', async () => {
    const host = bearer(HOST, Role.CREATOR);
    const stranger = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/prepare`,
      headers: { authorization: `Bearer ${bearer(OTHER, Role.CREATOR)}` },
    });
    assert.equal(stranger.statusCode, 403);

    const prepared = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/prepare`,
      headers: { authorization: `Bearer ${host}` },
    });
    assert.equal(prepared.statusCode, 201);
    assert.equal(prepared.json().data.status, 'PREPARING');

    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${host}` },
    });
    assert.equal(blocked.statusCode, 409);

    PotcastsSessionRepository.findEpisode = async () =>
      ({
        id: EPISODE,
        title: 'Pilot',
        status: episodeStatus,
        hostUserId: HOST,
        scheduledAt: new Date(),
      }) as never;

    const early = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${host}` },
    });
    assert.equal(early.statusCode, 200);
    assert.match(early.json().data.room, /^pc_/);
    assert.equal(rooms.length, 1);

    const wrongVersion = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/consent`,
      headers: { authorization: `Bearer ${host}` },
      payload: { version: 'old-version' },
    });
    assert.equal(wrongVersion.statusCode, 400);

    const hostConsent = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/consent`,
      headers: { authorization: `Bearer ${host}` },
      payload: { version: 'pending-1' },
    });
    assert.equal(hostConsent.statusCode, 200);
    const guestConsent = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/consent`,
      headers: { 'x-potcasts-guest-session': SESSION_RAW },
      payload: { version: 'pending-1' },
    });
    assert.equal(guestConsent.statusCode, 200);

    const hostToken = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${host}` },
    });
    assert.equal(hostToken.statusCode, 200);
    assert.equal(hostToken.json().data.room, rooms[0]);
    assert.equal(issued[0].identity, `host:${HOST}`);
    assert.equal(rooms.length, 1);

    const guestToken = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { 'x-potcasts-guest-session': SESSION_RAW },
    });
    assert.equal(guestToken.statusCode, 200);
    assert.equal(issued[2].identity, `guest:${GUEST_ID}`);
    assert.equal(issued[2].room, rooms[0]);

    const outsider = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${bearer(OTHER, Role.CREATOR)}` },
    });
    assert.equal(outsider.statusCode, 403);

    const hostEnd = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/end`,
      headers: { authorization: `Bearer ${host}` },
    });
    assert.equal(hostEnd.statusCode, 200);
    assert.equal(hostEnd.json().data.status, 'LIVE');
    const hostAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/end`,
      headers: { authorization: `Bearer ${host}` },
    });
    assert.equal(hostAgain.statusCode, 200);
    assert.equal(hostAgain.json().data.status, 'LIVE');
    const guestEnd = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/end`,
      headers: { 'x-potcasts-guest-session': SESSION_RAW },
    });
    assert.equal(guestEnd.statusCode, 200);
    assert.equal(guestEnd.json().data.status, 'ENDED');
    const after = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${host}` },
    });
    assert.equal(after.statusCode, 409);
  });

  it('accepts a registered guest by user id and rejects a missing approved guest', async () => {
    guestKind = 'REGISTERED';
    session = { id: 'sess-2', episodeId: EPISODE, status: PotcastsLiveSessionStatus.PREPARING, livekitRoomName: null, consents: [] };
    const accepted = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/consent`,
      headers: { authorization: `Bearer ${bearer(REGISTERED, Role.CREATOR)}` },
      payload: { version: 'pending-1' },
    });
    assert.equal(accepted.statusCode, 200);
    PotcastsSessionRepository.findApprovedGuest = async () => null as never;
    const missing = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/start`,
      headers: { authorization: `Bearer ${bearer(HOST, Role.CREATOR)}` },
    });
    assert.equal(missing.statusCode, 409);
  });

  it('reports the default version and refuses acceptance when consent wording is empty', async () => {
    const previous = process.env.POTCASTS_CONSENT_TEXT;
    process.env.POTCASTS_CONSENT_TEXT = '';
    try {
      const text = await app.inject({ method: 'GET', url: '/api/v1/potcasts/consent' });
      assert.equal(text.statusCode, 200);
      assert.equal(text.json().data.version, 'pending-1');
      assert.equal(text.json().data.supplied, false);
      assert.equal(text.json().data.text, '');
      const denied = await app.inject({
        method: 'POST',
        url: `/api/v1/potcasts/sessions/${EPISODE}/consent`,
        headers: { authorization: `Bearer ${bearer(HOST, Role.CREATOR)}` },
        payload: { version: 'pending-1' },
      });
      assert.equal(denied.statusCode, 400);
      assert.match(denied.json().message, /pending-1/);
    } finally {
      process.env.POTCASTS_CONSENT_TEXT = previous;
    }
  });

  it('refuses live preparation while the host seat is still waiting', async () => {
    PotcastsSessionRepository.findPendingHost = async () => ({ id: 'waiting-host' }) as never;
    PotcastsSessionRepository.findApprovedHost = async () => null;
    const waiting = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/prepare`,
      headers: { authorization: `Bearer ${bearer(HOST, Role.CREATOR)}` },
    });
    assert.equal(waiting.statusCode, 409);
    assert.match(waiting.json().message, /not been approved/);
    const tokenAttempt = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${bearer(HOST, Role.CREATOR)}` },
    });
    assert.equal(tokenAttempt.statusCode, 409);
    PotcastsSessionRepository.findPendingHost = async () => null;
  });

  it('reuses the live room when token generation fails and when the room already exists', async () => {
    session = {
      id: 'sess-live',
      episodeId: EPISODE,
      status: PotcastsLiveSessionStatus.LIVE,
      livekitRoomName: 'pc_existing',
      consents: [],
      hostEndedAt: null,
      guestEndedAt: null,
    };
    PotcastsSessionRepository.findPendingHost = async () => null;
    PotcastsSessionRepository.findApprovedHost = async () =>
      ({ hostIdentity: { id: 'host-id', userId: HOST, displayName: 'Host' } }) as never;
    PotcastsSessionRepository.findApprovedGuest = async () =>
      ({
        guestIdentityId: GUEST_ID,
        guestIdentity: { id: GUEST_ID, kind: 'EXTERNAL', userId: null, displayName: 'Ada' },
      }) as never;
    PotcastsSessionRepository.findEpisode = async () =>
      ({
        id: EPISODE,
        title: 'Pilot',
        status: 'SCHEDULED',
        hostUserId: HOST,
        scheduledAt: new Date(Date.now() - 60_000),
      }) as never;
    const before = rooms.length;
    setPotcastsRoomGateway({
      url: 'wss://livekit.example',
      async createRoom() {
        throw new Error('room create should not run');
      },
      async deleteRoom() {
        return undefined;
      },
      async issueToken() {
        throw new Error('secret jwt leak');
      },
    });
    const failed = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${bearer(HOST, Role.CREATOR)}` },
    });
    assert.equal(failed.statusCode, 503);
    assert.equal(failed.json().message, 'The studio room could not be opened. Try Rejoin.');
    assert.equal(failed.json().errors, null);
    assert.equal(rooms.length, before);
    assert.equal(JSON.stringify(failed.json()).includes('jwt'), false);

    session = {
      id: 'sess-live',
      episodeId: EPISODE,
      status: PotcastsLiveSessionStatus.PREPARING,
      livekitRoomName: null,
      consents: [],
    };
    setPotcastsRoomGateway({
      url: 'wss://livekit.example',
      async createRoom(name) {
        assert.match(name, /^pc_/);
        throw new Error('room already exists');
      },
      async deleteRoom() {
        return undefined;
      },
      async issueToken(input) {
        issued.push(input);
        return `token-for-${input.identity}`;
      },
    });
    const rejoined = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${bearer(HOST, Role.CREATOR)}` },
    });
    assert.equal(rejoined.statusCode, 200);
    assert.match(rejoined.json().data.room, /^pc_/);
    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/sessions/${EPISODE}/token`,
      headers: { authorization: `Bearer ${bearer(HOST, Role.CREATOR)}` },
    });
    assert.equal(duplicate.statusCode, 200);
    assert.equal(duplicate.json().data.room, rejoined.json().data.room);
  });
});
