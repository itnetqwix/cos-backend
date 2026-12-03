import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AccountStatus, Role, TesterStatus } from '@prisma/client';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { PotcastsGuestRepository } from '../../src/repositories/potcasts-guest.repository.js';
import {
  PotcastsInvitationRepository,
  SeatOccupant,
} from '../../src/repositories/potcasts-invitation.repository.js';
import { EmailService } from '../../src/services/email/email.service.js';
import { setPotcastsInvitationTokenFactory } from '../../src/services/potcasts-invitation.service.js';
import { hashInvitationToken } from '../../src/services/zooteer-invitation-token.js';

const ADMIN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HOST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BLOCKED = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SUSPENDED = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const EPISODE = '11111111-1111-4111-8111-111111111111';

describe('REV-2 invitation lookup', { concurrency: 1 }, () => {
  let app: FastifyInstance;
  const issued: string[] = [];
  const notices: { message: string }[] = [];
  const hostInvites: Record<string, unknown>[] = [];
  let occupants: SeatOccupant[] = [];

  const users = new Map([
    [
      HOST,
      {
        id: HOST,
        name: 'Host',
        email: 'host@example.com',
        accountStatus: AccountStatus.ACTIVE,
        testerStatus: TesterStatus.NOT_VERIFIED,
      },
    ],
    [
      BLOCKED,
      {
        id: BLOCKED,
        name: 'Blocked',
        email: 'blocked@example.com',
        accountStatus: AccountStatus.BLOCKED,
        testerStatus: TesterStatus.NOT_VERIFIED,
      },
    ],
    [
      SUSPENDED,
      {
        id: SUSPENDED,
        name: 'Suspended',
        email: 'suspended@example.com',
        accountStatus: AccountStatus.ACTIVE,
        testerStatus: TesterStatus.SUSPENDED,
      },
    ],
  ]);

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-secret-key-1234567890-cos-auth';
    PotcastsGuestRepository.findEpisode = async () =>
      ({
        id: EPISODE,
        title: 'Pilot',
        status: 'SCHEDULED',
        hostUserId: null,
        scheduledAt: new Date('2026-12-05T18:00:00.000Z'),
      }) as never;
    PotcastsGuestRepository.findOpenInvitation = async () => null;
    PotcastsGuestRepository.findActiveJoin = async () => null;
    PotcastsGuestRepository.findInvitationByHash = async () => null;
    PotcastsGuestRepository.createInvitation = async (input) =>
      ({
        id: `guest-${input.boundUserId ?? input.inviteEmail}`,
        acceptedAt: null,
        revokedAt: null,
        ...input,
      }) as never;
    PotcastsGuestRepository.findInvitationForEpisode = async (id) =>
      (hostInvites.find((row) => row.id === id) ?? null) as never;
    PotcastsGuestRepository.rotateInvitation = async (id, tokenHash, expiresAt) => {
      const row = hostInvites.find((item) => item.id === id);
      if (!row) throw new Error('missing');
      row.tokenHash = tokenHash;
      row.expiresAt = expiresAt;
      row.rotatedAt = new Date();
      return row as never;
    };
    PotcastsInvitationRepository.findUserById = async (id) => users.get(id) ?? null;
    PotcastsInvitationRepository.findUsersByEmail = async (email) =>
      [...users.values()].filter((user) => user.email === email);
    PotcastsInvitationRepository.occupants = async () => occupants;
    PotcastsInvitationRepository.recordNotice = async (input) => {
      notices.push(input);
    };
    PotcastsInvitationRepository.findHostByHash = async (tokenHash) =>
      (hostInvites.find((row) => row.tokenHash === tokenHash) ?? null) as never;
    PotcastsInvitationRepository.findHostForEpisode = async (id) =>
      (hostInvites.find((row) => row.id === id) ?? null) as never;
    PotcastsInvitationRepository.createHostInvitation = async (input) => {
      const row = {
        id: `host-${hostInvites.length + 1}`,
        acceptedAt: null,
        revokedAt: null,
        rotatedAt: null,
        ...input,
      };
      hostInvites.push(row);
      return row as never;
    };
    PotcastsInvitationRepository.rotateHostInvitation = async (id, tokenHash, expiresAt) => {
      const row = hostInvites.find((item) => item.id === id);
      if (!row) throw new Error('missing');
      row.tokenHash = tokenHash;
      row.expiresAt = expiresAt;
      row.rotatedAt = new Date();
      assert.equal(row.revokedAt, null);
      return row as never;
    };
    PotcastsInvitationRepository.revokeHostInvitation = async (id) => {
      const row = hostInvites.find((item) => item.id === id);
      if (!row) throw new Error('missing');
      row.revokedAt = new Date();
      return row as never;
    };
    setPotcastsInvitationTokenFactory(() => {
      const value = `host-token-${issued.length + 1}-${'c'.repeat(24)}`;
      issued.push(value);
      return value;
    });
    EmailService.setProvider({
      name: 'test',
      isConfigured: () => true,
      async sendEmail(options) {
        return { delivered: true, provider: 'test', messageId: options.to };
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

  it('looks up an admin-only normalized email without extra account fields', async () => {
    const admin = { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` };
    const denied = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/admin/participants/lookup',
      headers: { authorization: `Bearer ${token(HOST, Role.CREATOR)}` },
      payload: { email: 'host@example.com' },
    });
    assert.equal(denied.statusCode, 403);

    const internal = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/admin/participants/lookup',
      headers: admin,
      payload: { email: '  HOST@Example.com ' },
    });
    assert.equal(internal.statusCode, 200);
    assert.deepEqual(internal.json().data, {
      match: 'internal',
      user: { id: HOST, name: 'Host' },
    });

    const external = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/admin/participants/lookup',
      headers: admin,
      payload: { email: 'new.person@example.com' },
    });
    assert.deepEqual(external.json().data, { match: 'external' });
  });

  it('invites a host by user id, rotates the secret, and rejects that secret as a guest', async () => {
    occupants = [];
    const admin = { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` };
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host-invitations`,
      headers: admin,
      payload: { displayName: 'Outside Host', email: 'outside.host@example.com' },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(hostInvites.at(-1)?.displayName, 'Outside Host');
    assert.equal(hostInvites.at(-1)?.boundUserId, null);
    const secret = issued.at(-1) as string;
    const body = JSON.stringify(created.json());
    assert.equal(body.includes(secret), false);
    assert.equal(created.json().data.seat, 'HOST');
    assert.equal(created.json().data.delivery.delivered, true);
    assert.equal(notices.some((row) => row.message.includes(secret)), false);
    assert.equal(hostInvites.at(-1)?.boundUserId, null);

    const asGuest = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      payload: { token: secret, displayName: 'Host' },
    });
    assert.equal(asGuest.statusCode, 409);

    const previousHash = hostInvites.at(-1)?.tokenHash;
    const resent = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host-invitations/${created.json().data.id}/resend`,
      headers: admin,
    });
    assert.equal(resent.statusCode, 200);
    const nextSecret = issued.at(-1) as string;
    assert.notEqual(nextSecret, secret);
    assert.equal(JSON.stringify(resent.json()).includes(nextSecret), false);
    assert.equal(hostInvites.at(-1)?.revokedAt, null);
    assert.equal(hostInvites.at(-1)?.tokenHash, hashInvitationToken(nextSecret));
    assert.notEqual(hostInvites.at(-1)?.tokenHash, previousHash);
    assert.equal(hostInvites.at(-1)?.displayName, 'Outside Host');
    const stale = await app.inject({
      method: 'POST',
      url: '/api/v1/potcasts/guest/join',
      payload: { token: secret, displayName: 'Host' },
    });
    assert.equal(stale.statusCode, 404);
  });

  it('rejects a blocked account, a suspended account, and the same email on both seats', async () => {
    const admin = { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` };
    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host-invitations`,
      headers: admin,
      payload: { userId: BLOCKED },
    });
    assert.equal(blocked.statusCode, 403);
    const suspended = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: admin,
      payload: { userId: SUSPENDED },
    });
    assert.equal(suspended.statusCode, 403);

    occupants = [
      { seat: 'HOST', userId: null, email: 'visitor@example.com', source: 'open-invite' },
    ];
    const both = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: admin,
      payload: { displayName: 'Other', email: 'visitor@example.com' },
    });
    assert.equal(both.statusCode, 409);
    assert.match(both.json().message, /same person/);

    occupants = [
      { seat: 'GUEST', userId: HOST, email: 'host@example.com', source: 'active-join' },
    ];
    const sameUser = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/host-invitations`,
      headers: admin,
      payload: { userId: HOST },
    });
    assert.equal(sameUser.statusCode, 409);
    assert.match(sameUser.json().message, /same person/);
  });

  it('creates an internal guest invite by user id and an external guest invite by email', async () => {
    occupants = [];
    const admin = { authorization: `Bearer ${token(ADMIN, Role.ADMIN)}` };
    const internal = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: admin,
      payload: { userId: HOST },
    });
    assert.equal(internal.statusCode, 201);
    assert.equal(internal.json().data.seat, 'GUEST');
    assert.equal(JSON.stringify(internal.json()).includes('host@example.com'), false);
    const asEmail = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: admin,
      payload: { userId: 'guest@example.com' },
    });
    assert.equal(asEmail.statusCode, 400);
    const external = await app.inject({
      method: 'POST',
      url: `/api/v1/potcasts/admin/episodes/${EPISODE}/guest-invitations`,
      headers: admin,
      payload: { email: 'guest.person@example.com', displayName: 'Pat' },
    });
    assert.equal(external.statusCode, 201);
    assert.equal(external.json().data.delivery.delivered, true);
    assert.equal(JSON.stringify(external.json()).includes('token'), false);
  });
});
