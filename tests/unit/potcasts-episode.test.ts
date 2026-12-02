import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PotcastsEpisodeStatus, Role } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { PotcastsEpisodeRepository } from '../../src/repositories/potcasts-episode.repository.js';

const ADMIN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CREATOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const HOST_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const HOST_B = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const EPISODE = '11111111-1111-4111-8111-111111111111';

describe('PC-M02 episode API', { concurrency: 1 }, () => {
  let app: FastifyInstance;
  const episodes = new Map<string, Record<string, unknown>>();
  const eligible = new Set<string>([HOST_A, HOST_B]);
  const audits: Record<string, unknown>[] = [];
  const notices: Record<string, unknown>[] = [];
  let eligibilityReads = 0;

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-secret-key-1234567890-cos-auth';

    PotcastsEpisodeRepository.list = async () => [...episodes.values()] as never;
    PotcastsEpisodeRepository.findById = async (id) => (episodes.get(id) ?? null) as never;
    PotcastsEpisodeRepository.listEligibleHosts = async () =>
      [...eligible].map((id) => ({ userId: id, user: { id, name: id, email: `${id.slice(0, 8)}@example.com` } })) as never;
    PotcastsEpisodeRepository.findEligibility = async (userId) => {
      eligibilityReads += 1;
      return eligible.has(userId) ? ({ userId } as never) : null;
    };
    PotcastsEpisodeRepository.create = async (input) => {
      const row = {
        id: EPISODE,
        ...input,
        status: PotcastsEpisodeStatus.SCHEDULED,
        hostUserId: null,
        host: null,
        cancelledAt: null,
        audits: [],
      };
      episodes.set(EPISODE, row);
      audits.push({ action: 'CREATE', actorUserId: input.createdById });
      return row as never;
    };
    PotcastsEpisodeRepository.update = async (input) => {
      const row = episodes.get(input.episodeId);
      if (!row) throw new Error('missing');
      Object.assign(row, {
        title: input.title,
        description: input.description,
        scheduledAt: input.scheduledAt,
        durationMinutes: input.durationMinutes,
      });
      audits.push({ action: 'UPDATE', actorUserId: input.actorUserId });
      return row as never;
    };
    PotcastsEpisodeRepository.cancel = async (input) => {
      const row = episodes.get(input.episodeId);
      if (!row) throw new Error('missing');
      row.status = PotcastsEpisodeStatus.CANCELLED;
      row.cancelledAt = new Date();
      audits.push({
        action: 'CANCEL',
        actorUserId: input.actorUserId,
        previousStatus: 'SCHEDULED',
        newStatus: 'CANCELLED',
        reason: input.reason,
      });
      if (input.hostUserId) {
        notices.push({ userId: input.hostUserId, kind: 'CANCELLED' });
      }
      return row as never;
    };
    PotcastsEpisodeRepository.assignHost = async (input) => {
      const row = episodes.get(input.episodeId);
      if (!row) throw new Error('missing');
      row.hostUserId = input.hostUserId;
      row.host = { id: input.hostUserId };
      audits.push({
        action: 'ASSIGN_HOST',
        actorUserId: input.actorUserId,
        hostUserId: input.hostUserId,
        previousHostUserId: input.previousHostUserId,
      });
      notices.push({ userId: input.hostUserId, kind: 'ASSIGNED' });
      return row as never;
    };
    app = await buildApp();
  });

  after(async () => {
    await app.close();
  });

  function token(id: string, role: Role) {
    return app.jwt.sign({ id, email: `${id.slice(0, 8)}@example.com`, role });
  }

  const when = '2026-12-20T15:00:00.000Z';

  it('creates, updates, assigns only eligible hosts, and cancels once', async () => {
    const admin = token(ADMIN, Role.ADMIN);
    const creator = token(CREATOR, Role.CREATOR);

    const noToken = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/admin/episodes',
    });
    assert.equal(noToken.statusCode, 401);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/admin/episodes/99999999-9999-4999-8999-999999999999',
      headers: { authorization: `Bearer ${admin}` },
    });
    assert.equal(missing.statusCode, 404);

    const denied = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/admin/episodes',
      headers: { authorization: `Bearer ${creator}` },
      payload: { title: 'Show', scheduledAt: when, durationMinutes: 45 },
    });
    assert.equal(denied.statusCode, 403);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/admin/episodes',
      headers: { authorization: `Bearer ${admin}` },
      payload: { title: '  ', scheduledAt: 'not-a-date', durationMinutes: 0 },
    });
    assert.equal(bad.statusCode, 400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/admin/episodes',
      headers: { authorization: `Bearer ${admin}` },
      payload: { title: 'Pilot', description: 'First show', scheduledAt: when, durationMinutes: 45 },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().data.status, 'SCHEDULED');
    assert.equal(created.json().data.hostUserId, null);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/admin/episodes',
      headers: { authorization: `Bearer ${admin}` },
    });
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.json().data.length, 1);

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { title: 'Pilot two', scheduledAt: when, durationMinutes: 60 },
    });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().data.title, 'Pilot two');

    const ineligible = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { hostUserId: CREATOR },
    });
    assert.equal(ineligible.statusCode, 403);
    assert.equal(episodes.get(EPISODE)?.hostUserId, null);
    assert.ok(eligibilityReads >= 1);

    const tooLong = await app.inject({
      method: 'PATCH',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { title: 'Pilot two', scheduledAt: when, durationMinutes: 1441 },
    });
    assert.equal(tooLong.statusCode, 400);
    assert.equal(episodes.get(EPISODE)?.durationMinutes, 60);

    const offset = await app.inject({
      method: 'PATCH',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}`,
      headers: { authorization: `Bearer ${admin}` },
      payload: {
        title: 'Pilot two',
        scheduledAt: '2026-12-20T20:30:00.000+05:30',
        durationMinutes: 60,
      },
    });
    assert.equal(offset.statusCode, 200);
    assert.equal(
      new Date(episodes.get(EPISODE)?.scheduledAt as string | Date).toISOString(),
      '2026-12-20T15:00:00.000Z',
    );

    const blankCancel = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/cancel`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { reason: '   ' },
    });
    assert.equal(blankCancel.statusCode, 400);
    assert.equal(episodes.get(EPISODE)?.status, 'SCHEDULED');

    const assigned = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { hostUserId: HOST_A },
    });
    assert.equal(assigned.statusCode, 200);
    assert.equal(assigned.json().data.hostUserId, HOST_A);

    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { hostUserId: HOST_A },
    });
    assert.equal(again.statusCode, 200);
    assert.equal(audits.filter((row) => row.action === 'ASSIGN_HOST').length, 1);

    const replaced = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { hostUserId: HOST_B },
    });
    assert.equal(replaced.statusCode, 200);
    assert.equal(replaced.json().data.hostUserId, HOST_B);
    assert.equal(notices.filter((row) => row.kind === 'ASSIGNED').length, 2);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}`,
      headers: { authorization: `Bearer ${admin}` },
    });
    assert.equal(detail.statusCode, 200);

    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/cancel`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { reason: 'Schedule conflict' },
    });
    assert.equal(cancelled.statusCode, 200);
    assert.equal(cancelled.json().data.status, 'CANCELLED');
    const cancelAudit = audits.find((row) => row.action === 'CANCEL');
    assert.equal(cancelAudit?.previousStatus, 'SCHEDULED');
    assert.equal(cancelAudit?.newStatus, 'CANCELLED');
    assert.equal(notices.some((row) => row.kind === 'CANCELLED' && row.userId === HOST_B), true);

    const afterCancel = await app.inject({
      method: 'PATCH',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { title: 'Nope', scheduledAt: when, durationMinutes: 30 },
    });
    assert.equal(afterCancel.statusCode, 409);

    const assignAfter = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { hostUserId: HOST_A },
    });
    assert.equal(assignAfter.statusCode, 409);

    const cancelAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/cancel`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { reason: 'Again' },
    });
    assert.equal(cancelAgain.statusCode, 409);
  });
});
