import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const migrationsDir = path.join(root, 'prisma/migrations');
const migrationName = '20261203183000_potcasts_host_seat';
const sql = readFileSync(
  path.join(migrationsDir, migrationName, 'migration.sql'),
  'utf8',
);

const earlier = [
  '20261201183000_potcasts_audition',
  '20261202010000_potcasts_episode',
  '20261202020000_potcasts_guest_join',
  '20261202030000_potcasts_live_session',
  '20261202120000_potcasts_recording',
  '20261202140000_potcasts_broadcast',
];

function statements(source: string): string[] {
  return source
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

describe('REV-1 host seat migration', () => {
  it('sorts after the six existing POTCasts migrations and does not edit them', () => {
    const names = readdirSync(migrationsDir).filter((name) =>
      earlier.concat(migrationName).includes(name),
    );
    assert.deepEqual(names.sort(), earlier.concat(migrationName).sort());
    assert.equal(names.sort().at(-1), migrationName);
    for (const name of earlier) {
      const previous = readFileSync(path.join(migrationsDir, name, 'migration.sql'), 'utf8');
      assert.equal(previous.includes('potcasts_host_invitations'), false);
      assert.equal(previous.includes('potcasts_retired_invitation_secrets'), false);
    }
  });

  it('does not drop tables, delete rows, or rewrite host assignments', () => {
    const destructive = statements(sql).filter((statement) =>
      /^(drop table|delete from|truncate|drop index|update\s+"?potcasts_episodes)/i.test(
        statement,
      ),
    );
    assert.deepEqual(destructive, []);
    assert.equal(sql.toLowerCase().includes('drop column'), false);
    assert.equal(sql.includes('potcasts_join_requests_one_active_guest'), false);
    assert.equal(sql.toLowerCase().includes('zooteer'), false);
  });

  it('keeps guest secrets on potcasts_invitations and archives a replaced hash', () => {
    assert.match(sql, /ADD COLUMN "inviteEmail" TEXT/);
    assert.match(sql, /ADD COLUMN "rotatedAt" TIMESTAMP\(3\)/);
    assert.match(sql, /CREATE TABLE "potcasts_host_invitations"/);
    assert.match(sql, /CREATE TABLE "potcasts_host_identities"/);
    assert.match(sql, /CREATE TABLE "potcasts_host_join_requests"/);
    assert.match(sql, /CREATE TABLE "potcasts_host_sessions"/);
    assert.match(sql, /CREATE TABLE "potcasts_retired_invitation_secrets"/);
    assert.match(
      sql,
      /CREATE UNIQUE INDEX "potcasts_host_invitations_one_open"[\s\S]*WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL/,
    );
    assert.match(
      sql,
      /CREATE UNIQUE INDEX "potcasts_host_join_requests_one_active_host"[\s\S]*WHERE status IN \('WAITING', 'APPROVED'\)/,
    );
    const archive = sql.slice(
      sql.indexOf('FUNCTION potcasts_archive_invitation_secret'),
      sql.indexOf('CREATE TRIGGER "potcasts_guest_invite_archive_secret"'),
    );
    assert.match(archive, /INSERT INTO "potcasts_retired_invitation_secrets"/);
    assert.match(archive, /OLD\."tokenHash"/);
    assert.equal(archive.includes('revokedAt" :='), false);
    assert.match(archive, /only an open invitation secret can be rotated/);
    assert.match(archive, /invitation secret was retired/);
  });

  it('rejects a blocked or suspended invitee and the same person on both seats', () => {
    assert.match(sql, /account_status = 'BLOCKED' OR tester_status = 'SUSPENDED'/);
    assert.match(sql, /blocked or suspended accounts cannot be invited/);
    assert.match(sql, /the same person cannot occupy both seats/);
    assert.match(sql, /episode already has a host/);
    assert.match(sql, /BEFORE UPDATE OF "hostUserId" ON "potcasts_episodes"/);
    assert.match(sql, /potcasts_normalize_email/);
    const guestGuard = sql.slice(
      sql.indexOf('FUNCTION potcasts_guard_guest_invitation'),
      sql.indexOf('FUNCTION potcasts_guard_host_invitation'),
    );
    assert.match(guestGuard, /NEW\."tokenHash" IS NOT DISTINCT FROM OLD\."tokenHash"/);
  });
});
