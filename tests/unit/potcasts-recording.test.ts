import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PotcastsRecordingProcessingStatus,
  PotcastsReplayPublication,
  Role,
} from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { PotcastsRecordingRepository } from '../../src/repositories/potcasts-recording.repository.js';
import {
  setPotcastsEgressGateway,
  type EgressJobSnapshot,
  type VerifiedEgressEvent,
} from '../../src/services/potcasts-egress.js';
import { setRecordingDeliverySigner } from '../../src/services/potcasts-recording-delivery.js';
import { awsDestinationReady, potcastsS3Configured } from '../../src/services/potcasts-egress.js';
import {
  decideProcessingUpdate,
  PotcastsRecordingService,
  recordingFileMatches,
  replayAvailability,
} from '../../src/services/potcasts-recording.service.js';
import { participantVideoGrant } from '../../src/services/zooteer-livekit.js';

const EPISODE = '11111111-1111-4111-8111-111111111111';
const SESSION = '33333333-3333-4333-8333-333333333333';
const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CREATOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OBJECT_KEY = `potcasts/recordings/${SESSION}/1.mp4`;

describe('PC-M05 recording decisions', () => {
  it('requires the region, bucket, access key, and secret before an egress upload', () => {
    assert.equal(
      awsDestinationReady({ region: 'us-east-2', bucket: 'media', accessKeyId: '', secretAccessKey: 'secret' }),
      false,
    );
    assert.equal(
      awsDestinationReady({ region: 'us-east-2', bucket: 'media', accessKeyId: 'key', secretAccessKey: 'secret' }),
      true,
    );
    const previous = process.env.POTCASTS_EGRESS_ROLE_ARN;
    process.env.POTCASTS_EGRESS_ROLE_ARN = 'arn:aws:iam::449112696823:role/ripskis-potcasts-egress';
    try {
      assert.equal(potcastsS3Configured(), true);
    } finally {
      if (previous === undefined) delete process.env.POTCASTS_EGRESS_ROLE_ARN;
      else process.env.POTCASTS_EGRESS_ROLE_ARN = previous;
    }
  });

  it('does not treat an egress start state as a finished recording', () => {
    const next = decideProcessingUpdate(
      { processingStatus: PotcastsRecordingProcessingStatus.STARTING, objectKey: OBJECT_KEY },
      {
        egressId: 'eg',
        roomName: 'pc_room',
        status: 'STARTING',
        error: '',
        fileName: '',
        fileLocation: '',
      },
    );
    assert.equal(next?.processingStatus, 'STARTING');
    assert.equal(recordingFileMatches(OBJECT_KEY, '', ''), false);
    assert.equal(participantVideoGrant('pz_room').roomRecord, false);
  });

  it('rejects a completion that does not name the private object', () => {
    const next = decideProcessingUpdate(
      { processingStatus: PotcastsRecordingProcessingStatus.RECORDING, objectKey: OBJECT_KEY },
      {
        egressId: 'eg',
        roomName: 'pc_room',
        status: 'COMPLETE',
        error: '',
        fileName: 'other.mp4',
        fileLocation: 's3://bucket/other.mp4',
      },
    );
    assert.equal(next?.processingStatus, 'FAILED');
  });

  it('marks a verified file complete and keeps a failed egress failed', () => {
    const complete = decideProcessingUpdate(
      { processingStatus: PotcastsRecordingProcessingStatus.RECORDING, objectKey: OBJECT_KEY },
      {
        egressId: 'eg',
        roomName: 'pc_room',
        status: 'COMPLETE',
        error: '',
        fileName: OBJECT_KEY,
        fileLocation: `s3://bucket/${OBJECT_KEY}`,
      },
    );
    assert.equal(complete?.processingStatus, 'COMPLETE');
    const failed = decideProcessingUpdate(
      { processingStatus: PotcastsRecordingProcessingStatus.STARTING, objectKey: OBJECT_KEY },
      {
        egressId: 'eg',
        roomName: 'pc_room',
        status: 'FAILED',
        error: 'egress failed',
        fileName: '',
        fileLocation: '',
      },
    );
    assert.equal(failed?.processingStatus, 'FAILED');
    assert.equal(failed?.failureReason, 'egress failed');
  });

  it('issues a playable replay only after a published completed recording', () => {
    const base = {
      interrupted: false,
      processingStatus: 'COMPLETE',
      publication: 'PUBLIC',
      objectKey: OBJECT_KEY,
      sessionStatus: 'ENDED',
    };
    assert.equal(replayAvailability(base).status, 'READY');
    assert.equal(replayAvailability({ ...base, publication: 'UNPUBLISHED' }).status, 'UNPUBLISHED');
    assert.equal(replayAvailability({ ...base, processingStatus: 'RECORDING' }).status, 'PROCESSING');
    assert.equal(replayAvailability({ ...base, processingStatus: 'FAILED' }).status, 'FAILED');
    assert.equal(replayAvailability({ ...base, objectKey: null }).status, 'UNAVAILABLE');
    assert.equal(replayAvailability(null).status, 'UNAVAILABLE');
  });
});

describe('PC-M05 recording and replay', { concurrency: 1 }, () => {
  let app: FastifyInstance;
  let recording: Record<string, unknown> | null = null;
  const events = new Set<string>();
  const jobs: EgressJobSnapshot[] = [];
  let starts = 0;
  let failStart = false;
  let webhookEvent: VerifiedEgressEvent | null = null;
  let webhookError: Error | null = null;

  function row() {
    if (!recording) return null;
    return {
      ...recording,
      session: {
        status: (recording.sessionStatus as string) ?? 'LIVE',
        livekitRoomName: 'pc_room',
      },
    };
  }

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-secret-key-1234567890-cos-auth';
    PotcastsRecordingRepository.findBySession = async (sessionId) =>
      (recording?.sessionId === sessionId ? row() : null) as never;
    PotcastsRecordingRepository.findByEpisode = async (episodeId) =>
      (recording?.episodeId === episodeId ? row() : null) as never;
    PotcastsRecordingRepository.findByEgressId = async (egressId) =>
      (recording?.egressId === egressId ? row() : null) as never;
    PotcastsRecordingRepository.createPending = async (input) => {
      if (!recording) {
        recording = {
          id: '44444444-4444-4444-8444-444444444444',
          ...input,
          processingStatus: PotcastsRecordingProcessingStatus.PENDING,
          publication: PotcastsReplayPublication.UNPUBLISHED,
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
      return row() as never;
    };
    PotcastsRecordingRepository.claimFirstAttempt = async (id, objectKey) => {
      if (!recording || recording.id !== id || recording.attemptCount !== 0 || recording.egressId) {
        return { count: 0 } as never;
      }
      recording.attemptCount = 1;
      recording.objectKey = objectKey;
      recording.processingStatus = PotcastsRecordingProcessingStatus.STARTING;
      return { count: 1 } as never;
    };
    PotcastsRecordingRepository.claimRetry = async (id) => {
      if (!recording || recording.id !== id || recording.processingStatus !== 'FAILED' || recording.interrupted) {
        return { count: 0 } as never;
      }
      recording.attemptCount = Number(recording.attemptCount) + 1;
      recording.processingStatus = PotcastsRecordingProcessingStatus.STARTING;
      recording.failureReason = null;
      recording.egressId = null;
      return { count: 1 } as never;
    };
    PotcastsRecordingRepository.setObjectKey = async (_id, objectKey) => {
      if (recording) recording.objectKey = objectKey;
      return row() as never;
    };
    PotcastsRecordingRepository.saveEgress = async (_id, egressId, status) => {
      if (recording) {
        recording.egressId = egressId;
        recording.processingStatus = status;
        recording.startedAt = new Date();
      }
      return row() as never;
    };
    PotcastsRecordingRepository.markFailed = async (_id, reason) => {
      if (recording && recording.processingStatus !== 'COMPLETE') {
        recording.processingStatus = PotcastsRecordingProcessingStatus.FAILED;
        recording.failureReason = reason;
      }
      return { count: 1 } as never;
    };
    PotcastsRecordingRepository.markStopping = async () => ({ count: 1 }) as never;
    PotcastsRecordingRepository.markInterrupted = async () => {
      if (recording) {
        recording.interrupted = true;
        recording.publication = PotcastsReplayPublication.UNPUBLISHED;
        recording.publishedAt = null;
      }
      return row() as never;
    };
    PotcastsRecordingRepository.setPublication = async (input) => {
      if (recording) {
        recording.publication = input.publication;
        recording.publishedAt = input.publishedAt;
        recording.publishedById = input.publishedById;
      }
      return row() as never;
    };
    PotcastsRecordingRepository.commitEvent = async (input) => {
      if (events.has(input.eventId)) return 'duplicate' as never;
      events.add(input.eventId);
      if (recording && input.next && recording.processingStatus !== 'COMPLETE') {
        recording.processingStatus = input.next.processingStatus;
        recording.failureReason = input.next.failureReason;
        recording.completedAt = input.next.completedAt;
      }
      return 'applied' as never;
    };
    setPotcastsEgressGateway({
      async startRoomComposite(input) {
        starts += 1;
        if (failStart) throw new Error('egress down');
        const job: EgressJobSnapshot = {
          egressId: `eg-${starts}`,
          roomName: input.roomName,
          status: 'STARTING',
          error: '',
          fileName: '',
          fileLocation: '',
        };
        jobs.push(job);
        return { egressId: job.egressId };
      },
      async stop(egressId) {
        const job = jobs.find((item) => item.egressId === egressId);
        return (
          job ?? {
            egressId,
            roomName: 'pc_room',
            status: 'ENDING',
            error: '',
            fileName: '',
            fileLocation: '',
          }
        );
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
    setRecordingDeliverySigner({
      async sign() {
        return { url: 'https://playback.example/replay', expiresInSeconds: 900 };
      },
    });
    app = await buildApp();
  });

  after(async () => {
    setPotcastsEgressGateway(null);
    setRecordingDeliverySigner(null);
    await app.close();
  });

  function bearer(id: string, role: Role) {
    return app.jwt.sign({ id, email: `${id.slice(0, 8)}@example.com`, role });
  }

  it('returns null when an episode has no recording and still rejects a creator', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/recording`,
      headers: { authorization: `Bearer ${bearer(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().data, null);
    const denied = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/recording`,
      headers: { authorization: `Bearer ${bearer(CREATOR, Role.CREATOR)}` },
    });
    assert.equal(denied.statusCode, 403);
  });

  it('starts one egress job when the session goes live and does not start another', async () => {
    const first = await PotcastsRecordingService.onSessionLive({
      sessionId: SESSION,
      episodeId: EPISODE,
      roomName: 'pc_room',
    });
    assert.equal(starts, 1);
    assert.equal(first.processingStatus, 'STARTING');
    assert.equal(first.publication, 'UNPUBLISHED');
    assert.equal(Object.hasOwn(first, 'objectKey'), false);
    const again = await PotcastsRecordingService.onSessionLive({
      sessionId: SESSION,
      episodeId: EPISODE,
      roomName: 'pc_room',
    });
    assert.equal(starts, 1);
    assert.equal(again.egressId, 'eg-1');
    assert.equal(again.processingStatus, 'STARTING');
  });

  it('keeps a processed recording private until an admin publishes it', async () => {
    const hidden = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/replay`,
    });
    assert.equal(hidden.statusCode, 404);

    const early = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/replay/publish`,
      headers: { authorization: `Bearer ${bearer(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(early.statusCode, 409);

    webhookEvent = {
      eventId: 'evt-complete',
      kind: 'egress_ended',
      egressId: 'eg-1',
      roomName: 'pc_room',
      status: 'COMPLETE',
      error: '',
      fileName: OBJECT_KEY,
      fileLocation: `s3://private/${OBJECT_KEY}`,
    };
    const ended = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/egress-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{"event":"egress_ended"}',
    });
    assert.equal(ended.statusCode, 200);
    assert.equal(ended.json().data.duplicate, false);
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/egress-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{"event":"egress_ended"}',
    });
    assert.equal(duplicate.json().data.duplicate, true);
    assert.equal(recording?.processingStatus, 'COMPLETE');
    assert.equal(recording?.publication, 'UNPUBLISHED');

    const stillHidden = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/replay`,
    });
    assert.equal(stillHidden.statusCode, 404);

    const creator = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/replay/publish`,
      headers: { authorization: `Bearer ${bearer(CREATOR, Role.CREATOR)}` },
    });
    assert.equal(creator.statusCode, 403);

    const published = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/replay/publish`,
      headers: { authorization: `Bearer ${bearer(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(published.statusCode, 200);
    assert.equal(published.json().data.publication, 'PUBLIC');
    assert.equal(JSON.stringify(published.json()).includes(OBJECT_KEY), false);
    assert.equal(Object.hasOwn(published.json().data, 'objectKey'), false);

    const unfinished = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/replay`,
    });
    assert.equal(unfinished.statusCode, 404);
    if (recording) recording.sessionStatus = 'ENDED';

    const replay = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/replay`,
    });
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.json().data.url, 'https://playback.example/replay');
    assert.equal(JSON.stringify(replay.json()).includes(OBJECT_KEY), false);
    assert.equal(Object.hasOwn(replay.json().data, 'objectKey'), false);

    const unpublished = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/replay/unpublish`,
      headers: { authorization: `Bearer ${bearer(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(unpublished.statusCode, 200);
    const afterUnpublish = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/replay`,
    });
    assert.equal(afterUnpublish.statusCode, 404);

    const republished = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/replay/publish`,
      headers: { authorization: `Bearer ${bearer(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(republished.statusCode, 200);
    const restricted = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/replay/restrict`,
      headers: { authorization: `Bearer ${bearer(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(restricted.statusCode, 200);
    assert.equal(restricted.json().data.publication, 'RESTRICTED');
    const afterRestrict = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/replay`,
    });
    assert.equal(afterRestrict.statusCode, 404);
  });

  it('does not publish an interrupted recording', async () => {
    await PotcastsRecordingService.onSessionClosed({
      episodeId: EPISODE,
      outcome: 'interrupted',
    });
    assert.equal(recording?.interrupted, true);
    assert.notEqual(recording?.publication, 'PUBLIC');
    const publish = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/replay/publish`,
      headers: { authorization: `Bearer ${bearer(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(publish.statusCode, 409);
    const replay = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/episodes/${EPISODE}/replay`,
    });
    assert.equal(replay.statusCode, 404);
  });

  it('records a failed egress start without a second job', async () => {
    recording = null;
    events.clear();
    jobs.length = 0;
    starts = 0;
    failStart = true;
    const failed = await PotcastsRecordingService.onSessionLive({
      sessionId: SESSION,
      episodeId: EPISODE,
      roomName: 'pc_failed',
    });
    assert.equal(starts, 1);
    assert.equal(failed.processingStatus, 'FAILED');
    assert.equal(failed.publication, 'UNPUBLISHED');
    const again = await PotcastsRecordingService.onSessionLive({
      sessionId: SESSION,
      episodeId: EPISODE,
      roomName: 'pc_failed',
    });
    assert.equal(starts, 1);
    assert.equal(again.processingStatus, 'FAILED');
    failStart = false;
    const retry = await PotcastsRecordingService.retry(
      { id: ADMIN, role: Role.ADMIN },
      EPISODE,
    );
    assert.equal(starts, 2);
    assert.equal(retry.processingStatus, 'STARTING');
  });

  it('rejects a bad webhook signature', async () => {
    webhookError = new Error('bad signature');
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/egress-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{}',
    });
    assert.equal(response.statusCode, 401);
    webhookError = null;
    webhookEvent = {
      eventId: 'evt-zooteer',
      kind: 'egress_ended',
      egressId: 'eg-zooteer',
      roomName: 'pz_room',
      status: 'COMPLETE',
      error: '',
      fileName: OBJECT_KEY,
      fileLocation: OBJECT_KEY,
    };
    const ignored = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/livekit/egress-webhook',
      headers: { 'content-type': 'application/webhook+json' },
      payload: '{}',
    });
    assert.equal(ignored.statusCode, 200);
    assert.equal(ignored.json().data.ignored, true);
  });
});
