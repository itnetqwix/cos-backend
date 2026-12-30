import { env } from '../config/env.js';
import { DatingProfileRepository } from '../repositories/dating-profile.repository.js';
import { ForbiddenError, ValidationError } from '../utils/response.js';
import { requireDatingProfile } from './dating-access.js';
import {
  DATING_BILLING_DURATIONS,
  DATING_PLAN_PRICES,
  DATING_TIERS,
  DatingBillingDuration,
  DatingTier,
  effectiveDatingTier,
  getEntitlements,
  membershipExpiry,
} from './dating-entitlements.js';

export function membershipTestModeEnabled() {
  if (env.DATING_MEMBERSHIP_TEST_MODE === true) return true;
  if (env.DATING_MEMBERSHIP_TEST_MODE === false) return false;
  return env.NODE_ENV !== 'production';
}

export class DatingMembershipService {
  static catalog() {
    return {
      testMode: membershipTestModeEnabled(),
      tiers: DATING_TIERS,
      durations: DATING_BILLING_DURATIONS,
      prices: DATING_PLAN_PRICES,
      entitlements: Object.fromEntries(
        DATING_TIERS.map((tier) => [tier, getEntitlements(tier)]),
      ),
    };
  }

  static async mine(userId: string) {
    const profile = await requireDatingProfile(userId, { allowBanned: true });
    const tier = effectiveDatingTier(profile);
    return {
      tier,
      storedTier: profile.membershipTier ?? 'FREE',
      expiresAt: profile.membershipExpiresAt
        ? new Date(profile.membershipExpiresAt).toISOString()
        : null,
      entitlements: getEntitlements(tier),
      testMode: membershipTestModeEnabled(),
    };
  }

  static async activate(
    userId: string,
    input: { tier: DatingTier; duration: DatingBillingDuration },
  ) {
    if (!membershipTestModeEnabled()) {
      throw new ForbiddenError(
        'Plan checkout is in test mode until a payment gateway is configured',
      );
    }
    if (input.tier === 'FREE' || !DATING_TIERS.includes(input.tier)) {
      throw new ValidationError('Choose GROOVE, BLOOM, or COSMIC');
    }
    if (!DATING_BILLING_DURATIONS.includes(input.duration)) {
      throw new ValidationError('Choose a billing duration');
    }
    const profile = await requireDatingProfile(userId);
    const expiresAt = membershipExpiry(input.duration);
    await DatingProfileRepository.update(profile.id, {
      membershipTier: input.tier,
      membershipExpiresAt: expiresAt,
      membershipDuration: input.duration,
    });
    return this.mine(userId);
  }
}
