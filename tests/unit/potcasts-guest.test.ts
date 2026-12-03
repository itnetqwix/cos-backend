import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AccountStatus, Role, TesterStatus } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { PotcastsGuestRepository } from '../../src/repositories/potcasts-guest.repository.js';
import { PotcastsInvitationRepository } from '../../src/repositories/potcasts-invitation.repository.js';
import { EmailService } from '../../src/services/email/email.service.js';
import { setPotcastsInvitationTokenFactory } from '../../src/services/potcasts-invitation.service.js';
import { ConflictError } from '../../src/utils/response.js';

const ADMIN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HOST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const REGISTERED = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const EPISODE = '11111111-1111-4111-8111-111111111111';

describe('PC-M03 guest join', { concurrency: 1 }, () => {
  let app: FastifyInstance;
  let episodeStatus = 'SCHEDULED';
  const users = new Map<
    string,
    {
      id: string;
      name: string;
      email: string;
      role: Role;
      accountStatus: AccountStatus;
      testerStatus: TesterStatus;
    }
  >([
    [
      REGISTERED,
      {
        id: REGISTERED,
        name: 'Reg',
        email: 'reg@example.com',
        role: Role.CREATOR,
        accountStatus: AccountStatus.ACTIVE,
        testerStatus: TesterStatus.NOT_VERIFIED,
      },
    ],
  ]);
  const invitations: Record<string, unknown>[] = [];
  const joins: Record<string, unknown>[] = [];
  const issued: string[] = [];
  const sent: string[] = [];
  let userInserts = 0;

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-secret-key-1234567890-cos-auth';
    PotcastsGuestRepository.findEpisode = async () =>
      ({ id: EPISODE, title: 'Pilot', status: episodeStatus, hostUserId: HOST }) as never;
    PotcastsGuestRepository.findUser = async (id) => users.get(id) ?? null;
    PotcastsGuestRepository.findOpenInvitation = async () =>
      (invitations.find((row) => !row.acceptedAt && !row.revokedAt) ?? null) as never;
    PotcastsGuestRepository.findActiveJoin = async () =>
      (joins.find((row) => row.status === 'WAITING' || row.status === 'APPROVED') ?? null) as never;
    PotcastsGuestRepository.createInvitation = async (input) => {
      const row = { id: `inv-${invitations.length + 1}`, createdAt: new Date(), acceptedAt: null, revokedAt: null, ...input };
      invitations.push(row);
      return row as never;
    };
    PotcastsGuestRepository.revokeInvitation = async (id) => {
      const row = invitations.find((item) => item.id === id);
      if (!row) throw new Error('missing');
      row.revokedAt = new Date();
      return row as never;
    };
    PotcastsGuestRepository.findInvitationByHash = async (tokenHash) =>
      (invitations.find((row) => row.tokenHash === tokenHash) ?? null) as never;
    PotcastsGuestRepository.findInvitationById = async (id) =>
      (invitations.find((row) => row.id === id) ?? null) as never;
    PotcastsGuestRepository.findGuestJoinByInvitation = async (invitationId) =>
      (joins.find(
        (row) =>
          (row.guestIdentity as { invitationId?: string } | undefined)?.invitationId ===
          invitationId,
      ) ?? null) as never;
    PotcastsGuestRepository.listForEpisode = async () =>
      invitations.map((row) => ({ ...row })) as never;
    PotcastsGuestRepository.enterWaiting = async (input) => {
      const active = joins.find((row) => row.status === 'WAITING' || row.status === 'APPROVED');
      if (active) throw new ConflictError('This episode already has a guest');
      const invite = invitations.find((row) => row.id === input.invitationId);
      if (!invite || invite.acceptedAt || invite.revokedAt) {
        throw new ConflictError('This invitation can no longer be used');
      }
      invite.acceptedAt = new Date();
      const storedName = typeof invite.displayName === 'string' ? invite.displayName.trim() : '';
      const identity = {
        id: `guest-${joins.length + 1}`,
        ...input,
        displayName: storedName || input.displayName,
        userInserts,
      };
      const join = {
        id: `join-${joins.length + 1}`,
        status: 'WAITING',
        episodeId: input.episodeId,
        guestIdentity: identity,
        approverUserId: null,
        approverKind: null,
      };
      joins.push(join);
      invite.sessionHash = input.sessionHash;
      return join as never;
    };
    PotcastsGuestRepository.findJoinBySession = async (tokenHash) => {
      const invite = invitations.find((row) => row.sessionHash === tokenHash);
      if (!invite) return null;
      const join = joins.find((row) => row.guestIdentity && (row.guestIdentity as { invitationId: string }).invitationId === invite.id);
      return { tokenHash, expiresAt: new Date(Date.now() + 60_000), guestIdentity: { joinRequest: join } } as never;
    };
    PotcastsGuestRepository.findJoinById = async (id) => {
      const join = joins.find((row) => row.id === id);
      if (!join) return null;
      return { ...join, episode: { id: EPISODE, status: episodeStatus, hostUserId: HOST, title: 'Pilot' } } as never;
    };
    PotcastsGuestRepository.decide = async (input) => {
      const join = joins.find((row) => row.id === input.joinId);
      if (!join || join.status !== 'WAITING') throw new ConflictError('This guest is no longer waiting');
      join.status = input.status;
      join.approverUserId = input.approverUserId;
      join.approverKind = input.approverKind;
      join.reason = input.reason;
      return join as never;
    };
    PotcastsGuestRepository.listHostWaiting = async (hostUserId) =>
      (hostUserId === HOST ? joins.filter((row) => row.status === 'WAITING') : []) as never;
    PotcastsInvitationRepository.findUserById = async (id) => users.get(id) ?? null;
    PotcastsInvitationRepository.findUsersByEmail = async (email) =>
      [...users.values()].filter((user) => user.email.toLowerCase() === email);
    PotcastsInvitationRepository.occupants = async () => [
      { seat: 'HOST', userId: HOST, email: 'host@example.com', source: 'legacy-host' },
    ];
    PotcastsInvitationRepository.recordNotice = async () => undefined;
    PotcastsInvitationRepository.findHostByHash = async () => null;
    setPotcastsInvitationTokenFactory(() => {
      const value = `guest-token-${issued.length + 1}-${'b'.repeat(24)}`;
      issued.push(value);
      return value;
    });
    EmailService.setProvider({
      name: 'test',
      isConfigured: () => true,
      async sendEmail(options) {
        sent.push(options.text);
        return { delivered: true, provider: 'test' };
      },
    });
    app = await buildApp();
  });

  after(async () => {
    setPotcastsInvitationTokenFactory(null);
    EmailService.setProvider(null);
    await app.close();
  });

  function token(id: string, role: Role) {
    return app.jwt.sign({ id, email: `${id.slice(0, 8)}@example.com`, role });
  }

  it('shares one join path for external and registered guests', async () => {
    const admin = token(ADMIN, Role.ADMIN);
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: { authorization: `Bearer ${token(OTHER, Role.CREATOR)}` },
      payload: { displayName: 'Ada', email: 'ada@example.com' },
    });
    assert.equal(created.statusCode, 403);

    const external = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { displayName: 'Ada', email: 'ada@example.com' },
    });
    assert.equal(external.statusCode, 201);
    const externalToken = issued.at(-1) as string;
    assert.equal(external.json().data.token, undefined);
    assert.equal(external.json().data.joinPath, undefined);
    assert.equal(JSON.stringify(external.json()).includes(externalToken), false);
    assert.equal(sent.at(-1)?.includes(externalToken), true);

    const expired = invitations[0];
    expired.expiresAt = new Date(Date.now() - 1000);
    const tooLate = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      payload: { token: externalToken, displayName: 'Ada' },
    });
    assert.equal(tooLate.statusCode, 409);
    expired.expiresAt = new Date(Date.now() + 60_000);

    await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations/${expired.id}/revoke`,
      headers: { authorization: `Bearer ${admin}` },
    });
    const revoked = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      payload: { token: externalToken, displayName: 'Ada' },
    });
    assert.equal(revoked.statusCode, 409);
    expired.revokedAt = null;

    const joined = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      payload: { token: externalToken, displayName: 'Ada', contactEmail: 'ada@example.com' },
    });
    assert.equal(joined.statusCode, 201);
    assert.equal(joined.json().data.join.status, 'WAITING');
    assert.equal(joined.json().data.join.guestIdentity.displayName, 'Ada');
    assert.equal(invitations[0]?.displayName, 'Ada');
    const session = joined.json().data.sessionToken as string;
    assert.equal(userInserts, 0);

    const reused = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      payload: { token: externalToken, displayName: 'Ada' },
    });
    assert.equal(reused.statusCode, 409);

    const status = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/guest/join',
      headers: { 'x-potcasts-guest-session': session },
    });
    assert.equal(status.statusCode, 200);
    const stranger = await app.inject({
      method: 'GET',
      url: '/api/v1/potcasts/guest/join',
      headers: { 'x-potcasts-guest-session': `${session}other` },
    });
    assert.equal(stranger.statusCode, 404);

    const duplicateInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { displayName: 'Ada', email: 'ada@example.com' },
    });
    assert.equal(duplicateInvite.statusCode, 409);

    const joinId = joined.json().data.join.id as string;
    const strangerDecision = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/guest/join-requests/${joinId}/decision`,
      headers: { authorization: `Bearer ${token(OTHER, Role.CREATOR)}` },
      payload: { decision: 'APPROVE' },
    });
    assert.equal(strangerDecision.statusCode, 403);

    const [first, second] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/potcasts/guest/join-requests/${joinId}/decision`,
        headers: { authorization: `Bearer ${token(HOST, Role.CREATOR)}` },
        payload: { decision: 'APPROVE' },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/potcasts/guest/join-requests/${joinId}/decision`,
        headers: { authorization: `Bearer ${admin}` },
        payload: { decision: 'APPROVE' },
      }),
    ]);
    const codes = [first.statusCode, second.statusCode].sort();
    assert.deepEqual(codes, [200, 409]);
    assert.equal(joins.filter((row) => row.status === 'APPROVED').length, 1);
  });

  it('requires the bound user for a registered invitation and blocks a cancelled episode', async () => {
    invitations.length = 0;
    joins.length = 0;
    episodeStatus = 'SCHEDULED';
    const admin = token(ADMIN, Role.ADMIN);
    const registered = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { userId: REGISTERED },
    });
    assert.equal(registered.statusCode, 201);
    const raw = issued.at(-1) as string;
    assert.equal(JSON.stringify(registered.json()).includes(raw), false);
    const anon = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      payload: { token: raw, displayName: 'Reg' },
    });
    assert.equal(anon.statusCode, 403);
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      headers: { authorization: `Bearer ${token(OTHER, Role.CREATOR)}` },
      payload: { token: raw, displayName: 'Reg' },
    });
    assert.equal(wrong.statusCode, 403);
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      headers: { authorization: `Bearer ${token(REGISTERED, Role.CREATOR)}` },
      payload: { token: raw, displayName: 'Reg' },
    });
    assert.equal(ok.statusCode, 201);
    assert.equal(userInserts, 0);

    joins.length = 0;
    invitations.length = 0;
    episodeStatus = 'CANCELLED';
    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { displayName: 'Ada', email: 'ada@example.com' },
    });
    assert.equal(blocked.statusCode, 409);
    assert.match(blocked.json().message, /cancelled/);
    assert.equal(invitations.length, 0);
  });

  it('accepts an internal guest by user id and does not accept a cancelled episode', async () => {
    invitations.length = 0;
    joins.length = 0;
    episodeStatus = 'SCHEDULED';
    const admin = token(ADMIN, Role.ADMIN);
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { userId: REGISTERED },
    });
    assert.equal(created.statusCode, 201);
    const invitationId = created.json().data.id as string;
    assert.equal(invitations.at(-1)?.boundUserId, REGISTERED);
    const accepted = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/guest/invitations/${invitationId}/accept`,
      headers: { authorization: `Bearer ${token(REGISTERED, Role.CREATOR)}` },
    });
    assert.equal(accepted.statusCode, 201);
    assert.equal(accepted.json().data.join.status, 'WAITING');
    assert.equal(accepted.json().data.join.displayName, 'Reg');
    assert.equal(accepted.json().data.join.userId, undefined);
    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/guest/invitations/${invitationId}/accept`,
      headers: { authorization: `Bearer ${token(REGISTERED, Role.CREATOR)}` },
    });
    assert.equal(again.statusCode, 201);
    assert.equal(joins.length, 1);

    invitations.length = 0;
    joins.length = 0;
    PotcastsInvitationRepository.occupants = async () => [
      { seat: 'HOST', userId: REGISTERED, email: 'reg@example.com', source: 'legacy-host' },
    ];
    const same = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: { authorization: `Bearer ${admin}` },
      payload: { userId: REGISTERED },
    });
    assert.equal(same.statusCode, 409);
    PotcastsInvitationRepository.occupants = async () => [
      { seat: 'HOST', userId: HOST, email: 'host@example.com', source: 'legacy-host' },
    ];

    invitations.push({
      id: 'inv-cancelled',
      episodeId: EPISODE,
      boundUserId: REGISTERED,
      inviteEmail: 'reg@example.com',
      displayName: null,
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null,
      revokedAt: null,
    });
    episodeStatus = 'CANCELLED';
    const denied = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/invitations/inv-cancelled/accept',
      headers: { authorization: `Bearer ${token(REGISTERED, Role.CREATOR)}` },
    });
    assert.equal(denied.statusCode, 409);
    assert.match(denied.json().message, /cancelled/);
    assert.equal(invitations[0]?.acceptedAt, null);
    assert.equal(joins.length, 0);
    episodeStatus = 'SCHEDULED';
  });

  it('approves and rejects a waiting guest once', async () => {
    joins.length = 0;
    episodeStatus = 'SCHEDULED';
    joins.push({
      id: 'join-review',
      status: 'WAITING',
      episodeId: EPISODE,
      guestIdentity: { displayName: 'Reg', kind: 'REGISTERED', contactEmail: 'reg@example.com' },
      approverUserId: null,
      approverKind: null,
    });
    const admin = { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` };
    const denied = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join-requests/join-review/decision',
      headers: { authorization: `Bearer ${token(OTHER, Role.CREATOR)}` },
      payload: { decision: 'APPROVE' },
    });
    assert.equal(denied.statusCode, 403);
    const approved = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join-requests/join-review/decision',
      headers: admin,
      payload: { decision: 'APPROVE' },
    });
    assert.equal(approved.statusCode, 200);
    assert.equal(approved.json().data.status, 'APPROVED');
    const again = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join-requests/join-review/decision',
      headers: admin,
      payload: { decision: 'APPROVE' },
    });
    assert.equal(again.statusCode, 409);
    joins[0].status = 'WAITING';
    const missingReason = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join-requests/join-review/decision',
      headers: admin,
      payload: { decision: 'REJECT' },
    });
    assert.equal(missingReason.statusCode, 400);
    const rejected = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join-requests/join-review/decision',
      headers: admin,
      payload: { decision: 'REJECT', reason: 'Not a fit' },
    });
    assert.equal(rejected.statusCode, 200);
    assert.equal(rejected.json().data.status, 'REJECTED');
    const repeated = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join-requests/join-review/decision',
      headers: admin,
      payload: { decision: 'REJECT', reason: 'Again' },
    });
    assert.equal(repeated.statusCode, 409);
  });
});
