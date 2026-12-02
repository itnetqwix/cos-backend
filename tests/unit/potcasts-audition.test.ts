import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AccountStatus, PotcastsAuditionStatus, Role } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { UserRepository } from '../../src/repositories/user.repository.js';
import { PotcastsAuditionRepository } from '../../src/repositories/potcasts-audition.repository.js';
import { setStorageService, type StorageService } from '../../src/services/storage.service.js';
import { winnerCreatorIds } from '../../src/services/potcasts-winner-slots.js';
import { qualifyingContests } from '../../src/services/potcasts-audition.service.js';

const CREATOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ADMIN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CONTEST_A = '11111111-1111-4111-8111-111111111111';
const CONTEST_B = '22222222-2222-4222-8222-222222222222';
const APP_ID = '33333333-3333-4333-8333-333333333333';

function snapshot(creatorId: string, extra?: Record<string, unknown>) {
  return {
    overall: { winners: [{ creatorId, submissionId: 's1' }] },
    categories: [{ winners: [{ creatorId }] }],
    tiedCandidates: [{ creatorId: OTHER }],
    revisions: [{ previous: { overall: { winners: [{ creatorId: OTHER }] } } }],
    ...extra,
  };
}

describe('PC-M01 winner slots', () => {
  it('reads current winner slots and ignores ties and revisions', () => {
    const ids = winnerCreatorIds(snapshot(CREATOR));
    assert.deepEqual(ids, [CREATOR]);
  });

  it('drops an unfinalized contest even if the creator is listed', () => {
    const rows = qualifyingContests(CREATOR, [
      {
        id: CONTEST_A,
        title: 'Open',
        isWinnersFinalized: false,
        winnersFinalizedAt: null,
        winnersData: snapshot(CREATOR),
      },
    ]);
    assert.equal(rows.length, 0);
  });
});

describe('PC-M01 audition API', { concurrency: 1 }, () => {
  let app: FastifyInstance;
  const contests = new Map<string, { id: string; title: string; isWinnersFinalized: boolean; winnersFinalizedAt: Date | null; winnersData: unknown }>();
  const applications = new Map<string, Record<string, unknown>>();
  const materials = new Map<string, Record<string, unknown>>();
  const audits: Record<string, unknown>[] = [];
  const notices: Record<string, unknown>[] = [];
  let eligibleUser: string | null = null;
  const originalGate = UserRepository.findAccountGate;

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-secret-key-1234567890-cos-auth';
    UserRepository.findAccountGate = async (id: string) => ({
      id,
      role: id === ADMIN ? Role.ADMIN : Role.CREATOR,
      accountStatus: AccountStatus.ACTIVE,
    });
    contests.set(CONTEST_A, {
      id: CONTEST_A,
      title: 'Pledge A',
      isWinnersFinalized: true,
      winnersFinalizedAt: new Date('2026-01-01T00:00:00.000Z'),
      winnersData: snapshot(CREATOR),
    });
    contests.set(CONTEST_B, {
      id: CONTEST_B,
      title: 'Pledge B',
      isWinnersFinalized: true,
      winnersFinalizedAt: new Date('2026-02-01T00:00:00.000Z'),
      winnersData: snapshot(CREATOR),
    });

    PotcastsAuditionRepository.listFinalizedContests = async () =>
      [...contests.values()].filter((row) => row.isWinnersFinalized) as never;
    PotcastsAuditionRepository.findByApplicantContest = async (applicantId, contestId) => {
      const found = [...applications.values()].find(
        (row) => row.applicantId === applicantId && row.contestId === contestId,
      );
      return (found ?? null) as never;
    };
    PotcastsAuditionRepository.findById = async (id) => (applications.get(id) ?? null) as never;
    PotcastsAuditionRepository.listForApplicant = async (applicantId) =>
      [...applications.values()].filter((row) => row.applicantId === applicantId) as never;
    PotcastsAuditionRepository.listNotices = async (userId) =>
      notices.filter((row) => row.userId === userId) as never;
    PotcastsAuditionRepository.listForAdmin = async (status) =>
      [...applications.values()].filter((row) => !status || row.status === status) as never;
    PotcastsAuditionRepository.hasEligibility = async (userId) => eligibleUser === userId;
    PotcastsAuditionRepository.create = async (input) => {
      const row = {
        id: APP_ID,
        ...input,
        status: PotcastsAuditionStatus.SUBMITTED,
        feedback: null,
        materials: [],
        audits: [],
        eligibility: null,
        applicant: { id: input.applicantId, name: 'Winner', email: 'winner@example.com' },
        contest: { id: input.contestId, title: contests.get(input.contestId)?.title ?? '' },
      };
      applications.set(APP_ID, row);
      return row as never;
    };
    PotcastsAuditionRepository.countMaterials = async (applicationId) =>
      [...materials.values()].filter((row) => row.applicationId === applicationId).length;
    PotcastsAuditionRepository.createMaterial = async (input) => {
      const row = { id: 'mat-1', ...input, byteSize: null, confirmedAt: null, application: { applicantId: CREATOR } };
      materials.set(String(input.objectKey), row);
      return row as never;
    };
    PotcastsAuditionRepository.findMaterialByKey = async (applicationId, objectKey) => {
      const row = materials.get(objectKey);
      if (!row || row.applicationId !== applicationId) return null;
      return row as never;
    };
    PotcastsAuditionRepository.findMaterialById = async (id) => {
      const row = [...materials.values()].find((item) => item.id === id);
      return (row ?? null) as never;
    };
    PotcastsAuditionRepository.confirmMaterial = async (id, byteSize) => {
      const row = [...materials.values()].find((item) => item.id === id);
      if (!row) throw new Error('missing');
      row.byteSize = byteSize;
      row.confirmedAt = new Date();
      return row as never;
    };
    PotcastsAuditionRepository.listForAdmin = async (status) =>
      [...applications.values()].filter((row) => !status || row.status === status) as never;
    PotcastsAuditionRepository.applyReview = async (input) => {
      const row = applications.get(input.applicationId);
      if (!row) throw new Error('missing');
      audits.push({
        actorUserId: input.actorUserId,
        previousStatus: input.previousStatus,
        newStatus: input.newStatus,
        reason: input.reason,
      });
      notices.push({
        userId: input.applicantId,
        applicationId: input.applicationId,
        kind: input.action,
        message: input.reason,
      });
      row.status = input.newStatus;
      row.feedback = input.reason;
      if (input.grantEligibility && !eligibleUser) {
        eligibleUser = input.applicantId;
        row.eligibility = { userId: input.applicantId };
      }
      return row as never;
    };
    PotcastsAuditionRepository.resubmit = async (input) => {
      const row = applications.get(input.applicationId);
      if (!row) throw new Error('missing');
      row.status = PotcastsAuditionStatus.SUBMITTED;
      row.statement = input.statement;
      return row as never;
    };

    const storage: StorageService = {
      async createPresignedUpload(request) {
        return {
          uploadUrl: `https://s3.example/upload/${request.objectKey}`,
          objectKey: request.objectKey,
          headers: { 'Content-Type': request.contentType },
          expiresInSeconds: 900,
          method: 'PUT',
        };
      },
      async inspectUploadedObject() {
        return { contentLength: 1024, contentType: 'video/mp4' };
      },
      async createPresignedDownload(objectKey) {
        return `https://s3.example/get/${objectKey}`;
      },
    };
    setStorageService(storage);
    app = await buildApp();
  });

  after(async () => {
    UserRepository.findAccountGate = originalGate;
    setStorageService(null);
    await app.close();
  });

  function token(id: string, role: Role) {
    return app.jwt.sign({ id, email: `${id.slice(0, 8)}@example.com`, role });
  }

  it('lets a finalized winner apply, blocks everyone else, and keeps one application per contest', async () => {
    const creator = token(CREATOR, Role.CREATOR);
    const eligibility = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/auditions/eligibility',
      headers: { authorization: `Bearer ${creator}` },
    });
    assert.equal(eligibility.statusCode, 200);
    const body = eligibility.json();
    assert.equal(body.success, true);
    assert.equal(body.data.eligible, true);
    assert.equal(body.data.hostEligible, false);
    assert.equal(body.data.contests.length, 2);

    const stranger = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/auditions',
      headers: { authorization: `Bearer ${token(OTHER, Role.CREATOR)}` },
      payload: { contestId: CONTEST_A, statement: 'I want to host' },
    });
    assert.equal(stranger.statusCode, 403);

    const missing = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/auditions',
      headers: { authorization: `Bearer ${creator}` },
      payload: { contestId: CONTEST_A, statement: '   ' },
    });
    assert.equal(missing.statusCode, 400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/auditions',
      headers: { authorization: `Bearer ${creator}` },
      payload: { contestId: CONTEST_A, statement: 'I want to host' },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().data.status, 'SUBMITTED');

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/auditions',
      headers: { authorization: `Bearer ${creator}` },
      payload: { contestId: CONTEST_A, statement: 'Again' },
    });
    assert.equal(duplicate.statusCode, 409);

    const badType = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/auditions/${APP_ID}/media/presign`,
      headers: { authorization: `Bearer ${creator}` },
      payload: { contentType: 'text/plain', byteSize: 10 },
    });
    assert.equal(badType.statusCode, 400);

    const presign = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/auditions/${APP_ID}/media/presign`,
      headers: { authorization: `Bearer ${creator}` },
      payload: { contentType: 'video/mp4', byteSize: 1024 },
    });
    assert.equal(presign.statusCode, 200);
    const objectKey = presign.json().data.objectKey as string;
    assert.match(objectKey, /^potcasts\/auditions\//);

    const confirmed = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/auditions/${APP_ID}/media/confirm`,
      headers: { authorization: `Bearer ${creator}` },
      payload: { objectKey },
    });
    assert.equal(confirmed.statusCode, 200);

    const stolen = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/auditions/media/mat-1/url',
      headers: { authorization: `Bearer ${token(OTHER, Role.CREATOR)}` },
    });
    assert.equal(stolen.statusCode, 403);

    const adminRead = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/auditions/media/mat-1/url',
      headers: { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(adminRead.statusCode, 200);
    assert.match(adminRead.json().data.url, /^https:\/\/s3\.example\/get\//);

    const creatorReview = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/auditions/${APP_ID}/review`,
      headers: { authorization: `Bearer ${creator}` },
      payload: { decision: 'APPROVE', feedback: 'no' },
    });
    assert.equal(creatorReview.statusCode, 403);

    const needsInfo = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/auditions/${APP_ID}/review`,
      headers: { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` },
      payload: { decision: 'REQUEST_INFORMATION', feedback: 'Add a clearer intro' },
    });
    assert.equal(needsInfo.statusCode, 200);
    assert.equal(needsInfo.json().data.status, 'NEEDS_INFORMATION');
    assert.equal(eligibleUser, null);
    assert.equal(audits.at(-1)?.previousStatus, 'SUBMITTED');
    assert.equal(audits.at(-1)?.newStatus, 'NEEDS_INFORMATION');

    const resubmit = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/auditions/${APP_ID}/resubmit`,
      headers: { authorization: `Bearer ${creator}` },
      payload: { statement: 'Clearer intro' },
    });
    assert.equal(resubmit.statusCode, 200);

    const rejected = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/auditions/${APP_ID}/review`,
      headers: { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` },
      payload: { decision: 'REJECT', feedback: 'Not this round' },
    });
    assert.equal(rejected.statusCode, 200);
    assert.equal(eligibleUser, null);

    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/auditions/${APP_ID}/review`,
      headers: { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` },
      payload: { decision: 'APPROVE', feedback: 'Too late' },
    });
    assert.equal(again.statusCode, 409);
  });

  it('grants host eligibility only on approval', async () => {
    applications.clear();
    audits.length = 0;
    notices.length = 0;
    eligibleUser = null;
    const creator = token(CREATOR, Role.CREATOR);
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/auditions',
      headers: { authorization: `Bearer ${creator}` },
      payload: { contestId: CONTEST_B, statement: 'Second contest' },
    });
    assert.equal(created.statusCode, 201);
    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/auditions/${APP_ID}/review`,
      headers: { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` },
      payload: { decision: 'APPROVE', feedback: 'You are eligible' },
    });
    assert.equal(approved.statusCode, 200);
    assert.equal(eligibleUser, CREATOR);
    const check = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/auditions/eligibility',
      headers: { authorization: `Bearer ${creator}` },
    });
    assert.equal(check.json().data.hostEligible, true);
    const note = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/auditions/notices',
      headers: { authorization: `Bearer ${creator}` },
    });
    assert.equal(Array.isArray(note.json().data), true);
    assert.equal(note.json().data[0].kind, 'APPROVE');
  });

  it('returns the admin audition list as an array and still rejects a creator', async () => {
    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/admin/auditions',
      headers: { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` },
    });
    assert.equal(listed.statusCode, 200);
    assert.equal(Array.isArray(listed.json().data), true);
    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/admin/auditions',
      headers: { authorization: `Bearer ${token(CREATOR, Role.CREATOR)}` },
    });
    assert.equal(denied.statusCode, 403);
  });
});
