import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DatingVerificationSession } from '@prisma/client';
import { DatingVerificationRepository } from '../../src/repositories/dating-onboarding.repository.js';
import { DatingProfileRepository } from '../../src/repositories/dating-profile.repository.js';
import { DatingLivenessService } from '../../src/services/dating-liveness.service.js';
import { S3StorageAdapter } from '../../src/services/s3-storage.adapter.js';
import {
  buildDatingVerificationClipKey,
  buildDatingVerificationPhotoKey,
  isSignableObjectKey,
  setStorageService,
  signedDatingVerificationUrl,
} from '../../src/services/storage.service.js';
import { ValidationError } from '../../src/utils/response.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROFILE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const NOW = new Date('2026-11-29T12:00:00.000Z');

let session: DatingVerificationSession;
let uploaded: Map<string, { contentLength: number; contentType: string }>;
let headCalls: string[];

function pendingSession(): DatingVerificationSession {
  return {
    id: 'sess-1',
    profileId: PROFILE,
    status: 'PENDING',
    channel: 'DESKTOP',
    provider: 'manual',
    providerReference: null,
    challenge: 'TURN_LEFT',
    selfieObjectKey: null,
    clipObjectKey: null,
    failureReason: null,
    consentedAt: NOW,
    handoffEmail: null,
    handoffCodeHash: null,
    handoffCodeExpiresAt: null,
    handoffAttempts: 0,
    handoffTokenHash: null,
    handoffTokenExpiresAt: null,
    submittedAt: null,
    completedAt: null,
    expiresAt: new Date(NOW.getTime() + 30 * 60 * 1000),
    createdAt: NOW,
    updatedAt: NOW,
  } as DatingVerificationSession;
}

function s3Adapter() {
  return new S3StorageAdapter({
    region: 'us-east-2',
    bucket: 'cos-test-bucket',
    signPutObject: async ({ key }) => `https://cos-test-bucket.s3.us-east-2.amazonaws.com/${key}?sig=put`,
    signGetObject: async ({ key }) => `https://cos-test-bucket.s3.us-east-2.amazonaws.com/${key}?sig=get`,
    headObject: async ({ bucket, key }) => {
      assert.equal(bucket, 'cos-test-bucket');
      headCalls.push(key);
      return uploaded.get(key) ?? null;
    },
  });
}

const originals = {
  findByUserId: DatingProfileRepository.findByUserId,
  updateVerification: DatingProfileRepository.updateVerification,
  findById: DatingVerificationRepository.findById,
  update: DatingVerificationRepository.update,
};

beforeEach(() => {
  session = pendingSession();
  uploaded = new Map();
  headCalls = [];
  setStorageService(s3Adapter());
  DatingProfileRepository.findByUserId = async () => ({ id: PROFILE, status: 'DRAFT' }) as never;
  DatingProfileRepository.updateVerification = async () => ({}) as never;
  DatingVerificationRepository.findById = async () => session;
  DatingVerificationRepository.update = async (_id, data) => {
    session = { ...session, ...(data as Partial<DatingVerificationSession>) };
    return session;
  };
});

after(() => {
  DatingProfileRepository.findByUserId = originals.findByUserId;
  DatingProfileRepository.updateVerification = originals.updateVerification;
  DatingVerificationRepository.findById = originals.findById;
  DatingVerificationRepository.update = originals.update;
  setStorageService(null);
});

async function presignBoth() {
  const selfie = await DatingLivenessService.presign(
    USER,
    session.id,
    { kind: 'selfie', contentType: 'image/jpeg', fileSizeBytes: 120_000 },
    NOW,
  );
  const clip = await DatingLivenessService.presign(
    USER,
    session.id,
    { kind: 'clip', contentType: 'video/webm', fileSizeBytes: 900_000 },
    NOW,
  );
  return { selfie, clip };
}

describe('Ripmates liveness S3 upload and submit', () => {
  it('treats verification clip keys as backend-issued so S3 HEAD runs on them', async () => {
    const clipKey = buildDatingVerificationClipKey({ profileId: PROFILE, contentType: 'video/webm' });
    assert.equal(isSignableObjectKey(clipKey), true);
    uploaded.set(clipKey, { contentLength: 10, contentType: 'video/webm' });
    assert.deepEqual(await s3Adapter().inspectUploadedObject(clipKey), {
      contentLength: 10,
      contentType: 'video/webm',
    });
    assert.match((await signedDatingVerificationUrl(clipKey)) ?? '', /clips\/.+\.webm\?sig=get$/);
  });

  it('submits a selfie and clip that were uploaded to the presigned keys', async () => {
    const { selfie, clip } = await presignBoth();
    assert.equal(selfie.headers['Content-Type'], 'image/jpeg');
    assert.equal(clip.headers['Content-Type'], 'video/webm');
    assert.ok(selfie.uploadUrl.includes(selfie.objectKey));
    uploaded.set(selfie.objectKey, { contentLength: 120_000, contentType: 'image/jpeg' });
    uploaded.set(clip.objectKey, { contentLength: 900_000, contentType: 'video/webm' });

    const result = await DatingLivenessService.submit(
      USER,
      session.id,
      { selfieObjectKey: selfie.objectKey, clipObjectKey: clip.objectKey },
      NOW,
    );
    assert.equal(result.session.status, 'PROCESSING');
    assert.deepEqual(headCalls, [selfie.objectKey, clip.objectKey]);
    assert.equal(session.clipObjectKey, clip.objectKey);
  });

  it('still refuses to submit when an object never reached S3, and names which one', async () => {
    const { selfie, clip } = await presignBoth();
    uploaded.set(selfie.objectKey, { contentLength: 120_000, contentType: 'image/jpeg' });
    await assert.rejects(
      () =>
        DatingLivenessService.submit(
          USER,
          session.id,
          { selfieObjectKey: selfie.objectKey, clipObjectKey: clip.objectKey },
          NOW,
        ),
      (error: unknown) => error instanceof ValidationError && /video upload did not finish/.test(error.message),
    );
    assert.equal(session.status, 'PENDING');

    uploaded.delete(selfie.objectKey);
    await assert.rejects(
      () => DatingLivenessService.submit(USER, session.id, { selfieObjectKey: selfie.objectKey }, NOW),
      /selfie upload did not finish/,
    );
  });

  it('allows a retry with the same keys once the upload lands', async () => {
    const { selfie, clip } = await presignBoth();
    const keys = { selfieObjectKey: selfie.objectKey, clipObjectKey: clip.objectKey };
    uploaded.set(selfie.objectKey, { contentLength: 120_000, contentType: 'image/jpeg' });
    await assert.rejects(() => DatingLivenessService.submit(USER, session.id, keys, NOW), ValidationError);
    uploaded.set(clip.objectKey, { contentLength: 900_000, contentType: 'video/webm' });
    const result = await DatingLivenessService.submit(USER, session.id, keys, NOW);
    assert.equal(result.session.status, 'PROCESSING');
  });

  it('rejects empty objects, foreign keys, and expired sessions', async () => {
    const { selfie } = await presignBoth();
    uploaded.set(selfie.objectKey, { contentLength: 0, contentType: 'image/jpeg' });
    await assert.rejects(
      () => DatingLivenessService.submit(USER, session.id, { selfieObjectKey: selfie.objectKey }, NOW),
      /selfie upload did not finish/,
    );

    const foreign = buildDatingVerificationPhotoKey({
      profileId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      contentType: 'image/jpeg',
    });
    uploaded.set(foreign, { contentLength: 5, contentType: 'image/jpeg' });
    await assert.rejects(
      () => DatingLivenessService.submit(USER, session.id, { selfieObjectKey: foreign }, NOW),
      /does not belong/,
    );

    uploaded.set(selfie.objectKey, { contentLength: 120_000, contentType: 'image/jpeg' });
    const late = new Date(session.expiresAt.getTime() + 1);
    await assert.rejects(
      () => DatingLivenessService.submit(USER, session.id, { selfieObjectKey: selfie.objectKey }, late),
      /expired/,
    );
    assert.equal(session.status, 'PENDING');
  });
});
