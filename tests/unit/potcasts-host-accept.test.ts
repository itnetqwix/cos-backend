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
    setPotcastsInvitationTokenFactory(() => `session-${'e'.repeat(24)}`);

    const accepted = await PotcastsInvitationService.acceptHostToken(token, null, undefined);
    assert.equal(accepted.join.displayName, 'Outside Host');
    assert.equal(accepted.join.status, 'WAITING');
    assert.equal(JSON.stringify(accepted).includes(token), false);

    await assert.rejects(
      () => PotcastsInvitationService.acceptHostToken(token, null, 'Again'),
      /already used/,
    );
    invitation = { ...invitation, acceptedAt: null, tokenHash: hashInvitationToken('rotated') };
    await assert.rejects(
      () => PotcastsInvitationService.acceptHostToken(token, null, 'Again'),
      /not found/,
    );
    setPotcastsInvitationTokenFactory(null);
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
