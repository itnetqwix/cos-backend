import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AccountStatus, TesterStatus } from '@prisma/client';
import { PotcastsInvitationRepository } from '../../src/repositories/potcasts-invitation.repository.js';
import { PotcastsGuestRepository } from '../../src/repositories/potcasts-guest.repository.js';
import {
  PotcastsInvitationService,
  setPotcastsInvitationTokenFactory,
} from '../../src/services/potcasts-invitation.service.js';
import { hashInvitationToken } from '../../src/services/zooteer-invitation-token.js';

const HOST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EPISODE = '11111111-1111-4111-8111-111111111111';

describe('REV-3 host acceptance', () => {
  it('accepts an external host, keeps the display name, and rejects a rotated secret', async () => {
    const token = `host-secret-${'d'.repeat(24)}`;
    const tokenHash = hashInvitationToken(token);
    let invitation = {
      id: 'host-inv',
      episodeId: EPISODE,
      boundUserId: null,
      inviteEmail: 'outside@example.com',
      displayName: 'Outside Host',
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null as Date | null,
      revokedAt: null as Date | null,
    };
    PotcastsInvitationRepository.findHostByHash = async (hash) =>
      (hash === invitation.tokenHash ? invitation : null) as never;
    PotcastsGuestRepository.findEpisode = async () =>
      ({ id: EPISODE, title: 'Pilot', status: 'SCHEDULED', hostUserId: null }) as never;
    PotcastsInvitationRepository.occupants = async () => [];
    PotcastsInvitationRepository.enterHostWaiting = async (input) => {
      invitation = { ...invitation, acceptedAt: new Date() };
      return {
        id: 'join-1',
        episodeId: input.episodeId,
        status: 'WAITING',
        hostIdentity: { displayName: input.displayName },
        episode: { title: 'Pilot' },
      } as never;
    };
    let entered = 0;
    const originalEnter = PotcastsInvitationRepository.enterHostWaiting;
    PotcastsInvitationRepository.enterHostWaiting = async (input) => {
      entered += 1;
      return originalEnter(input);
    };
    PotcastsInvitationRepository.findHostJoinByInvitation = async () =>
      ({
        id: 'join-1',
        episodeId: EPISODE,
        status: 'WAITING',
        hostIdentityId: 'ident-1',
        hostIdentity: { displayName: 'Outside Host' },
        episode: { title: 'Pilot', scheduledAt: new Date('2026-12-05T18:00:00.000Z') },
      }) as never;
    PotcastsInvitationRepository.replaceHostSession = async () => ({}) as never;
    let issued = 0;
    setPotcastsInvitationTokenFactory(() => `session-${issued++}-${'e'.repeat(20)}`);

    const accepted = await PotcastsInvitationService.acceptHostToken(token, null, undefined);
    assert.equal(accepted.join.displayName, 'Outside Host');
    assert.equal(accepted.join.status, 'WAITING');
    assert.equal(JSON.stringify(accepted).includes(token), false);

    const again = await PotcastsInvitationService.acceptHostToken(token, null, 'Different Name');
    assert.equal(again.join.id, 'join-1');
    assert.equal(again.join.displayName, 'Outside Host');
    assert.equal(entered, 1);
    assert.notEqual(again.sessionToken, accepted.sessionToken);
    invitation = { ...invitation, acceptedAt: null, tokenHash: hashInvitationToken('rotated') };
    await assert.rejects(
      () => PotcastsInvitationService.acceptHostToken(token, null, 'Again'),
      /not found/,
    );
    setPotcastsInvitationTokenFactory(null);
  });

  it('accepts an internal host only as the invited user', async () => {
    const token = `internal-${'a'.repeat(24)}`;
    const invitation = {
      id: 'host-internal',
      episodeId: EPISODE,
      boundUserId: HOST,
      inviteEmail: 'host@example.com',
      displayName: null,
      tokenHash: hashInvitationToken(token),
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null as Date | null,
      revokedAt: null as Date | null,
    };
    let entered = 0;
    PotcastsInvitationRepository.findHostByHash = async () => invitation as never;
    PotcastsInvitationRepository.findUserById = async () =>
      ({
        id: HOST,
        name: 'Host',
        email: 'host@example.com',
        accountStatus: AccountStatus.ACTIVE,
        testerStatus: TesterStatus.NOT_VERIFIED,
      }) as never;
    PotcastsGuestRepository.findEpisode = async () =>
      ({ id: EPISODE, title: 'Pilot', status: 'SCHEDULED', hostUserId: null }) as never;
    PotcastsInvitationRepository.occupants = async () => [];
    PotcastsInvitationRepository.enterHostWaiting = async (input) => {
      entered += 1;
      assert.equal(input.userId, HOST);
      assert.equal(input.kind, 'REGISTERED');
      assert.equal(input.displayName, 'Host');
      invitation.acceptedAt = new Date();
      return {
        id: 'join-internal',
        episodeId: EPISODE,
        status: 'WAITING',
        hostIdentity: { displayName: 'Host' },
        episode: { title: 'Pilot' },
      } as never;
    };
    PotcastsInvitationRepository.findHostJoinByInvitation = async () =>
      ({
        id: 'join-internal',
        episodeId: EPISODE,
        status: 'WAITING',
        hostIdentityId: 'ident-internal',
        hostIdentity: { displayName: 'Host' },
        episode: { title: 'Pilot' },
      }) as never;
    PotcastsInvitationRepository.replaceHostSession = async () => ({}) as never;
    setPotcastsInvitationTokenFactory(() => `session-${entered}-${'b'.repeat(20)}`);
    await assert.rejects(
      () => PotcastsInvitationService.acceptHostToken(token, null, 'Host'),
      /Sign in as the invited host/,
    );
    const accepted = await PotcastsInvitationService.acceptHostToken(
      token,
      { id: HOST, role: 'CREATOR' },
      'Not the account name',
    );
    const refreshed = await PotcastsInvitationService.acceptHostToken(
      token,
      { id: HOST, role: 'CREATOR' },
      'Again',
    );
    assert.equal(accepted.join.displayName, 'Host');
    assert.equal(refreshed.join.id, accepted.join.id);
    assert.equal(entered, 1);
    setPotcastsInvitationTokenFactory(null);
  });

  it('loads a host invitation and a host assignment list without a token', async () => {
    const token = `preview-${'c'.repeat(24)}`;
    const tokenHash = hashInvitationToken(token);
    PotcastsInvitationRepository.findHostPreview = async (hash) =>
      (hash === tokenHash
        ? {
            id: 'preview-inv',
            tokenHash,
            boundUserId: null,
            displayName: 'Outside Host',
            expiresAt: new Date(Date.now() + 60_000),
            acceptedAt: null,
            revokedAt: null,
            episode: {
              id: EPISODE,
              title: 'Pilot',
              scheduledAt: new Date('2026-12-05T18:00:00.000Z'),
              status: 'SCHEDULED',
            },
            joinRequest: null,
          }
        : null) as never;
    PotcastsGuestRepository.findInvitationPreview = async () => null;
    const view = await PotcastsInvitationService.preview(token);
    assert.equal(view.seat, 'HOST');
    assert.equal(view.episode.title, 'Pilot');
    assert.equal(view.accountRequired, false);
    assert.equal(JSON.stringify(view).includes(token), false);

    PotcastsInvitationRepository.listHostAssignments = async () =>
      [
        {
          id: 'preview-inv',
          episodeId: EPISODE,
          displayName: 'Outside Host',
          expiresAt: new Date(Date.now() + 60_000),
          acceptedAt: null,
          revokedAt: null,
          episode: {
            id: EPISODE,
            title: 'Pilot',
            scheduledAt: new Date('2026-12-05T18:00:00.000Z'),
            status: 'SCHEDULED',
          },
          joinRequest: null,
        },
      ] as never;
    PotcastsInvitationRepository.listLegacyHostEpisodes = async () => [];
    const assignments = await PotcastsInvitationService.hostAssignments(HOST);
    assert.equal(assignments.items[0]?.invitationStatus, 'open');
    assert.equal(assignments.items[0]?.title, 'Pilot');
    assert.equal(JSON.stringify(assignments).includes(token), false);
  });

  it('lets only an admin decide a waiting host, and only once', async () => {
    let waiting = true;
    PotcastsInvitationRepository.decideHost = async (input) => {
      if (!waiting) return null;
      waiting = false;
      return {
        id: input.joinId,
        episodeId: EPISODE,
        status: input.status,
        hostIdentity: { displayName: 'Host' },
      } as never;
    };
    await assert.rejects(
      () => PotcastsInvitationService.decideHost({ id: HOST, role: 'CREATOR' }, 'join-1', 'APPROVE'),
      /admin must approve/,
    );
    const approved = await PotcastsInvitationService.decideHost(
      { id: 'admin-1', role: 'ADMIN' },
      'join-1',
      'APPROVE',
    );
    assert.equal(approved.status, 'APPROVED');
    await assert.rejects(
      () => PotcastsInvitationService.decideHost({ id: 'admin-1', role: 'ADMIN' }, 'join-1', 'APPROVE'),
      /no longer waiting/,
    );
    waiting = true;
    await assert.rejects(
      () => PotcastsInvitationService.decideHost({ id: 'admin-1', role: 'ADMIN' }, 'join-1', 'REJECT'),
      /rejection reason/,
    );
    const rejected = await PotcastsInvitationService.decideHost(
      { id: 'admin-1', role: 'ADMIN' },
      'join-1',
      'REJECT',
      'Not a fit',
    );
    assert.equal(rejected.status, 'REJECTED');
    assert.equal(waiting, false);
  });

  it('does not accept a host invitation after the episode is cancelled', async () => {
    const token = `cancelled-${'b'.repeat(24)}`;
    const invitation = {
      id: 'host-cancelled',
      episodeId: EPISODE,
      boundUserId: null,
      inviteEmail: 'outside@example.com',
      displayName: 'Outside Host',
      tokenHash: hashInvitationToken(token),
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null as Date | null,
      revokedAt: null as Date | null,
    };
    PotcastsInvitationRepository.findHostByHash = async () => invitation as never;
    PotcastsGuestRepository.findEpisode = async () =>
      ({ id: EPISODE, title: 'www', status: 'CANCELLED', hostUserId: null }) as never;
    PotcastsInvitationRepository.enterHostWaiting = async () => {
      throw new Error('cancelled episode must not create a join');
    };
    await assert.rejects(
      () => PotcastsInvitationService.acceptHostToken(token, null, null),
      /cancelled/,
    );
    assert.equal(invitation.acceptedAt, null);
    PotcastsGuestRepository.findEpisode = async () =>
      ({ id: EPISODE, title: 'Pilot', status: 'SCHEDULED', hostUserId: null }) as never;
  });

  it('rejects a blocked internal host and a person who is already the guest', async () => {
    const token = `blocked-${'f'.repeat(24)}`;
    const invitation = {
      id: 'host-inv-2',
      episodeId: EPISODE,
      boundUserId: HOST,
      inviteEmail: 'host@example.com',
      displayName: null,
      tokenHash: hashInvitationToken(token),
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null,
      revokedAt: null,
    };
    PotcastsInvitationRepository.findHostByHash = async () => invitation as never;
    PotcastsInvitationRepository.findUserById = async () =>
      ({
        id: HOST,
        name: 'Host',
        email: 'host@example.com',
        accountStatus: AccountStatus.BLOCKED,
        testerStatus: TesterStatus.NOT_VERIFIED,
      }) as never;
    await assert.rejects(
      () => PotcastsInvitationService.acceptHostToken(token, { id: HOST, role: 'CREATOR' }, null),
      /blocked or suspended/,
    );

    PotcastsInvitationRepository.findUserById = async () =>
      ({
        id: HOST,
        name: 'Host',
        email: 'host@example.com',
        accountStatus: AccountStatus.ACTIVE,
        testerStatus: TesterStatus.SUSPENDED,
      }) as never;
    await assert.rejects(
      () => PotcastsInvitationService.acceptHostToken(token, { id: HOST, role: 'CREATOR' }, null),
      /blocked or suspended/,
    );

    PotcastsInvitationRepository.findUserById = async () =>
      ({
        id: HOST,
        name: 'Host',
        email: 'host@example.com',
        accountStatus: AccountStatus.ACTIVE,
        testerStatus: TesterStatus.NOT_VERIFIED,
      }) as never;
    PotcastsInvitationRepository.occupants = async () => [
      { seat: 'GUEST', userId: HOST, email: 'host@example.com', source: 'active-join' },
    ];
    await assert.rejects(
      () => PotcastsInvitationService.acceptHostToken(token, { id: HOST, role: 'CREATOR' }, null),
      /same person/,
    );
  });
});
