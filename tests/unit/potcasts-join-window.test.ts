import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EmailService } from '../../src/services/email/email.service.js';
import { PotcastsJoinWindowRepository } from '../../src/repositories/potcasts-join-window.repository.js';
import { PotcastsInvitationRepository } from '../../src/repositories/potcasts-invitation.repository.js';
import { PotcastsJoinWindowService } from '../../src/services/potcasts-join-window.service.js';
import type { EmailProvider, SendEmailResult } from '../../src/services/email/email-provider.interface.js';

describe('POTCasts join-window notices', () => {
  const sent: string[] = [];
  const notices: string[] = [];
  const claims = new Set<string>();

  before(() => {
    const provider: EmailProvider = {
      name: 'test',
      isConfigured: () => true,
      async sendEmail(options): Promise<SendEmailResult> {
        sent.push(options.to);
        return { delivered: true, provider: 'test' };
      },
    };
    EmailService.setProvider(provider);
    PotcastsJoinWindowRepository.listDue = async () =>
      [
        {
          id: 'episode-1',
          title: 'Pilot',
          scheduledAt: new Date(),
          status: 'SCHEDULED',
          hostUserId: 'host-1',
          host: { id: 'host-1', email: 'host@example.com', name: 'Host' },
          liveSession: null,
          hostJoinRequests: [
            {
              hostIdentity: {
                userId: 'host-1',
                displayName: 'Host',
                contactEmail: null,
                user: { id: 'host-1', email: 'host@example.com', name: 'Host' },
              },
              invitation: {
                acceptedAt: new Date(),
                revokedAt: null,
                inviteEmail: 'host@example.com',
                boundUserId: 'host-1',
              },
            },
          ],
          joinRequests: [
            {
              guestIdentity: {
                userId: 'guest-1',
                displayName: 'Guest',
                contactEmail: null,
                user: { id: 'guest-1', email: 'guest@example.com', name: 'Guest' },
              },
              invitation: {
                acceptedAt: new Date(),
                revokedAt: null,
                inviteEmail: 'guest@example.com',
                boundUserId: 'guest-1',
              },
            },
          ],
        },
      ] as never;
    PotcastsJoinWindowRepository.claim = async (input) => {
      const key = `${input.episodeId}:${input.seat}:${input.channel}:${input.recipientKey}`;
      if (claims.has(key)) return false;
      claims.add(key);
      return true;
    };
    PotcastsJoinWindowRepository.release = async () => ({ count: 1 }) as never;
    PotcastsInvitationRepository.recordNotice = async (input) => {
      notices.push(`${input.kind}:${input.userId}`);
      return input as never;
    };
  });

  after(() => {
    EmailService.setProvider(null);
  });

  it('sends one email and one in-app notice per approved seat, then skips repeats', async () => {
    const first = await PotcastsJoinWindowService.run(new Date());
    const second = await PotcastsJoinWindowService.run(new Date());
    assert.equal(first.sent, 2);
    assert.equal(second.sent, 0);
    assert.deepEqual(sent.sort(), ['guest@example.com', 'host@example.com']);
    assert.deepEqual(notices.sort(), ['GUEST_JOIN_READY:guest-1', 'HOST_JOIN_READY:host-1']);
  });
});
