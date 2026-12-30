import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  effectiveDatingTier,
  getEntitlements,
  requiredTierFor,
  utcDayKey,
} from '../../src/services/dating-entitlements.js';
import { DatingQuotaService } from '../../src/services/dating-quota.service.js';
import { DatingUsageRepository } from '../../src/repositories/dating-usage.repository.js';
import { DatingMatchService } from '../../src/services/dating-match.service.js';
import { DatingMatchRepository } from '../../src/repositories/dating-match.repository.js';
import { DatingChatRepository } from '../../src/repositories/dating-chat.repository.js';
import { DatingProfileRepository } from '../../src/repositories/dating-profile.repository.js';
import { AppError } from '../../src/utils/response.js';

describe('Hippie Mates entitlements', () => {
  it('maps FREE, GROOVE, BLOOM, and COSMIC limits', () => {
    assert.equal(getEntitlements('FREE').dailySwipes, 30);
    assert.equal(getEntitlements('FREE').dailyLikes, 10);
    assert.equal(getEntitlements('GROOVE').dailySwipes, null);
    assert.equal(getEntitlements('GROOVE').dailyLikes, 10);
    assert.equal(getEntitlements('BLOOM').dailyLikes, null);
    assert.equal(getEntitlements('FREE').advancedFilters, false);
    assert.equal(getEntitlements('GROOVE').rewind, true);
    assert.equal(getEntitlements('GROOVE').seeIncomingLikes, false);
    assert.equal(getEntitlements('BLOOM').seeIncomingLikes, true);
    assert.equal(getEntitlements('BLOOM').priorityLikes, false);
    assert.equal(getEntitlements('COSMIC').priorityLikes, true);
    assert.equal(requiredTierFor('seeIncomingLikes'), 'BLOOM');
    assert.equal(requiredTierFor('tailoredProfiles'), 'COSMIC');
  });

  it('treats an expired paid tier as FREE', () => {
    assert.equal(
      effectiveDatingTier({
        membershipTier: 'COSMIC',
        membershipExpiresAt: new Date(Date.now() - 1000),
      }),
      'FREE',
    );
  });

  it('uses a UTC day key', () => {
    assert.equal(utcDayKey(new Date('2026-12-30T23:15:00.000Z')), '2026-12-30');
  });

  it('returns SWIPE_LIMIT_REACHED and LIKE_LIMIT_REACHED at the FREE caps', async () => {
    const original = DatingUsageRepository.getDaily;
    DatingUsageRepository.getDaily = async () => ({ swipesUsed: 30, likesUsed: 4 });
    await assert.rejects(
      () => DatingQuotaService.assertSwipe({ id: 'p1', membershipTier: 'FREE' }, false),
      (error: unknown) =>
        error instanceof AppError &&
        error.statusCode === 429 &&
        (error.errors as { code: string }).code === 'SWIPE_LIMIT_REACHED',
    );
    DatingUsageRepository.getDaily = async () => ({ swipesUsed: 12, likesUsed: 10 });
    await assert.rejects(
      () => DatingQuotaService.assertSwipe({ id: 'p1', membershipTier: 'FREE' }, true),
      (error: unknown) =>
        error instanceof AppError &&
        (error.errors as { code: string }).code === 'LIKE_LIMIT_REACHED',
    );
    DatingUsageRepository.getDaily = original;
  });

  it('deletes conversation documents when a match is unmatched', async () => {
    const originalFindUser = DatingProfileRepository.findByUserId;
    const originalFindMatch = DatingMatchRepository.findById;
    const originalUnmatch = DatingMatchRepository.unmatch;
    const originalDelete = DatingChatRepository.deleteByMatchId;
    let deletedMatchId: string | null = null;
    DatingProfileRepository.findByUserId = async () =>
      ({ id: 'profile-a', status: 'ACTIVE' }) as never;
    DatingMatchRepository.findById = async () =>
      ({
        id: 'match-1',
        profileLowId: 'profile-a',
        profileHighId: 'profile-b',
        isActive: true,
      }) as never;
    DatingMatchRepository.unmatch = async () =>
      ({ id: 'match-1', isActive: false, unmatchedAt: new Date() }) as never;
    DatingChatRepository.deleteByMatchId = async (matchId) => {
      deletedMatchId = matchId;
      return { deletedMessages: 3, deletedConversations: 1 };
    };
    const result = await DatingMatchService.unmatch('acct-a', 'match-1');
    assert.equal(result.isActive, false);
    assert.equal(deletedMatchId, 'match-1');
    DatingProfileRepository.findByUserId = originalFindUser;
    DatingMatchRepository.findById = originalFindMatch;
    DatingMatchRepository.unmatch = originalUnmatch;
    DatingChatRepository.deleteByMatchId = originalDelete;
  });
});
