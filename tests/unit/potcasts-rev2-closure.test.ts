import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NotificationType } from '@prisma/client';
import { NotificationRepository } from '../../src/repositories/notification.repository.js';
import { PotcastsInvitationRepository, keepExistingInviteNotice } from '../../src/repositories/potcasts-invitation.repository.js';
import { potcastsWaitingDisplayName } from '../../src/repositories/potcasts-guest.repository.js';
import { NotificationService } from '../../src/services/notification.service.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sql = readFileSync(
  path.join(root, 'prisma/migrations/20261203223000_potcasts_invitee_display_name/migration.sql'),
  'utf8',
);

describe('REV-2 closure notices and names', () => {
  it('adds display-name columns without deleting rows', () => {
    const statements = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n')
      .toLowerCase();
    assert.match(statements, /alter table "potcasts_invitations" add column "displayname" text/);
    assert.match(statements, /alter table "potcasts_host_invitations" add column "displayname" text/);
    assert.equal(statements.includes('drop table'), false);
    assert.equal(statements.includes('delete from'), false);
    assert.match(statements, /potcasts_episode_notices_one_invite/);
  });

  it('keeps a stored external name when the guest accepts', () => {
    assert.equal(potcastsWaitingDisplayName('Ada Guest', 'Someone else'), 'Ada Guest');
    assert.equal(potcastsWaitingDisplayName(null, 'Typed at the door'), 'Typed at the door');
    assert.equal(potcastsWaitingDisplayName('  ', 'Typed at the door'), 'Typed at the door');
  });

  it('lists only the caller’s episode notice and does not repeat an invite', async () => {
    const owner = '11111111-1111-4111-8111-111111111111';
    const other = '22222222-2222-4222-8222-222222222222';
    const episodeId = '33333333-3333-4333-8333-333333333333';
    const contest = {
      id: '44444444-4444-4444-8444-444444444444',
      userId: owner,
      type: NotificationType.SUBMISSION_APPROVED,
      title: 'Video approved',
      body: 'Approved',
      submissionId: '55555555-5555-4555-8555-555555555555',
      readAt: null,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    };
    const notices = [
      {
        id: '66666666-6666-4666-8666-666666666666',
        userId: owner,
        episodeId,
        kind: 'HOST_INVITED',
        message: 'You are invited to "Pilot" as the host. Sign in to respond.',
        readAt: null,
        createdAt: new Date('2026-12-02T00:00:00.000Z'),
      },
    ];
    NotificationRepository.listForUser = async (userId) =>
      (userId === owner ? [contest] : []) as never;
    NotificationRepository.countUnread = async (userId) => (userId === owner ? 1 : 0);
    NotificationRepository.markRead = async () => ({ count: 0 }) as never;
    NotificationRepository.exists = async () => false;
    NotificationRepository.markAllRead = async () => ({ count: 1 }) as never;
    PotcastsInvitationRepository.listNotices = async (userId) =>
      notices.filter((row) => row.userId === userId) as never;
    PotcastsInvitationRepository.countUnreadNotices = async (userId) =>
      notices.filter((row) => row.userId === userId && !row.readAt).length;
    PotcastsInvitationRepository.markNoticeRead = async (userId, id) => {
      const row = notices.find((item) => item.id === id && item.userId === userId);
      if (!row || row.readAt) return { count: 0 } as never;
      row.readAt = new Date();
      return { count: 1 } as never;
    };
    PotcastsInvitationRepository.findNotice = async (userId, id) =>
      (notices.find((item) => item.id === id && item.userId === userId) ?? null) as never;

    const listed = await NotificationService.list(owner);
    assert.equal(listed.unreadCount, 2);
    assert.equal(listed.items[0]?.type, 'HOST_INVITED');
    assert.equal(listed.items[0]?.episodeId, episodeId);
    assert.equal(listed.items[1]?.type, NotificationType.SUBMISSION_APPROVED);
    assert.equal(JSON.stringify(listed).includes('token'), false);
    const hidden = await NotificationService.list(other);
    assert.equal(hidden.items.length, 0);
    assert.equal(hidden.unreadCount, 0);

    await NotificationService.markRead(owner, notices[0].id);
    assert.ok(notices[0].readAt);
    await assert.rejects(
      () => NotificationService.markRead(other, notices[0].id),
      /Notification not found/,
    );

    const existing = notices[0];
    assert.equal(keepExistingInviteNotice(existing, 'HOST_INVITED'), existing);
    assert.equal(keepExistingInviteNotice(null, 'HOST_INVITED'), null);
    assert.equal(keepExistingInviteNotice(existing, 'ASSIGNED'), null);
  });
});
