import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  episodeWorkflowStatus,
  isEpisodeExpired,
  joinAllowed,
  participantWorkflow,
} from '../../src/services/potcasts-workflow.js';
import { joinReadyTargets } from '../../src/services/potcasts-join-window.service.js';

const now = new Date('2026-12-06T18:00:00.000Z');
const later = new Date('2026-12-06T18:30:00.000Z');
const yesterday = new Date('2026-12-05T18:00:00.000Z');

describe('POTCasts participant workflow', () => {
  it('keeps an approved participant waiting until five minutes before the start', () => {
    const status = participantWorkflow({
      invitationStatus: 'accepted',
      joinStatus: 'APPROVED',
      episodeStatus: 'SCHEDULED',
      scheduledAt: later,
      sessionStatus: null,
      now,
    });
    assert.equal(status, 'APPROVED_WAITING_TO_JOIN');
    assert.equal(joinAllowed(status), false);
  });

  it('opens on the five-minute boundary and stays closed one millisecond before it', () => {
    const start = new Date('2026-12-06T18:05:00.000Z');
    const open = new Date('2026-12-06T18:00:00.000Z');
    const closed = new Date(open.getTime() - 1);
    const base = {
      invitationStatus: 'accepted',
      joinStatus: 'APPROVED',
      episodeStatus: 'SCHEDULED',
      scheduledAt: start,
      sessionStatus: null,
    };
    assert.equal(participantWorkflow({ ...base, now: open }), 'READY_TO_JOIN');
    assert.equal(participantWorkflow({ ...base, now: closed }), 'APPROVED_WAITING_TO_JOIN');
    assert.equal(
      participantWorkflow({ ...base, now: new Date('2026-12-06T18:30:00.000Z'), sessionStatus: 'LIVE' }),
      'LIVE',
    );
  });

  it('opens joining inside the window and keeps a live session open after the start time', () => {
    const ready = participantWorkflow({
      invitationStatus: 'accepted',
      joinStatus: 'APPROVED',
      episodeStatus: 'SCHEDULED',
      scheduledAt: new Date('2026-12-06T18:04:00.000Z'),
      sessionStatus: null,
      now,
    });
    assert.equal(ready, 'READY_TO_JOIN');
    const live = participantWorkflow({
      invitationStatus: 'accepted',
      joinStatus: 'APPROVED',
      episodeStatus: 'SCHEDULED',
      scheduledAt: yesterday,
      sessionStatus: 'LIVE',
      now,
    });
    assert.equal(live, 'LIVE');
    assert.equal(joinAllowed(live), true);
    assert.equal(
      isEpisodeExpired({ scheduledAt: yesterday, now, sessionStatus: 'LIVE' }),
      false,
    );
  });

  it('expires a missed day and completes only a properly ended session', () => {
    assert.equal(
      participantWorkflow({
        invitationStatus: 'accepted',
        joinStatus: 'APPROVED',
        episodeStatus: 'SCHEDULED',
        scheduledAt: yesterday,
        sessionStatus: null,
        now,
      }),
      'EXPIRED',
    );
    assert.equal(
      participantWorkflow({
        invitationStatus: 'accepted',
        joinStatus: 'APPROVED',
        episodeStatus: 'SCHEDULED',
        scheduledAt: yesterday,
        sessionStatus: 'ENDED',
        now,
      }),
      'COMPLETED',
    );
    assert.equal(
      episodeWorkflowStatus({
        episodeStatus: 'SCHEDULED',
        scheduledAt: later,
        sessionStatus: 'LIVE',
        now,
      }),
      'LIVE',
    );
  });

  it('does not notify rejected, revoked, or unaccepted seats', () => {
    const targets = joinReadyTargets({
      hostUserId: 'host-user',
      host: { id: 'host-user', email: 'host@example.com', name: 'Host' },
      hostJoins: [
        {
          hostIdentity: {
            userId: 'host-user',
            displayName: 'Host',
            contactEmail: null,
            user: { id: 'host-user', email: 'host@example.com', name: 'Host' },
          },
          invitation: {
            acceptedAt: null,
            revokedAt: new Date(),
            inviteEmail: 'host@example.com',
            boundUserId: 'host-user',
          },
        },
      ],
      guestJoins: [
        {
          guestIdentity: {
            userId: null,
            displayName: 'Guest',
            contactEmail: 'guest@example.com',
            user: null,
          },
          invitation: {
            acceptedAt: new Date(),
            revokedAt: null,
            inviteEmail: 'guest@example.com',
            boundUserId: null,
          },
        },
      ],
    });
    assert.deepEqual(targets, [
      {
        seat: 'GUEST',
        email: 'guest@example.com',
        userId: null,
        name: 'Guest',
      },
    ]);
  });
});
