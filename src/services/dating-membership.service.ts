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
  FOUNDING_PREMIUM_TIER,
  effectiveDatingTier,
  foundingPremiumEntitlements,
  getEntitlements,
  membershipExpiry,
} from './dating-entitlements.js';
import {
  DATING_USD_BASE,
  DATING_USD_RATES,
  foundingPriceQuote,
} from './dating-currency.js';

export function membershipTestModeEnabled() {
  if (env.DATING_MEMBERSHIP_TEST_MODE === true) return true;
  if (env.DATING_MEMBERSHIP_TEST_MODE === false) return false;
  return env.NODE_ENV !== 'production';
}

export class DatingMembershipService {
  static catalog(country?: string | null, locale?: string | null) {
    const quote = foundingPriceQuote(country, locale);
    return {
      testMode: membershipTestModeEnabled(),
      tiers: DATING_TIERS,
      durations: DATING_BILLING_DURATIONS,
      prices: DATING_PLAN_PRICES,
      entitlements: Object.fromEntries(
        DATING_TIERS.map((tier) => [tier, getEntitlements(tier)]),
      ),
      founding: {
        name: 'Founding Hippie Mates',
        tagline: 'Founding Hippie Mates Rate — Lock in early pricing for a limited time',
        entitlementTier: FOUNDING_PREMIUM_TIER,
        monthlyUsd: DATING_USD_BASE.monthly,
        yearlyUsd: DATING_USD_BASE.yearly,
        savePercent: DATING_USD_BASE.yearlySavePercent,
        rates: DATING_USD_RATES,
        quote,
        entitlements: foundingPremiumEntitlements(),
        boost: 'coming_soon',
      },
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
    input: { tier: DatingTier | 'FOUNDING'; duration: DatingBillingDuration },
  ) {
    if (!membershipTestModeEnabled()) {
      throw new ForbiddenError(
        'Plan checkout is in test mode until a payment gateway is configured',
      );
    }
    const tier =
      (input.tier as string) === 'FOUNDING' ? FOUNDING_PREMIUM_TIER : input.tier;
    if (tier === 'FREE' || !DATING_TIERS.includes(tier as DatingTier)) {
      throw new ValidationError('Choose GROOVE, BLOOM, COSMIC, or FOUNDING');
    }
    if (
      !(DATING_BILLING_DURATIONS as readonly string[]).includes(input.duration) &&
      input.duration !== '1y'
    ) {
      throw new ValidationError('Choose a billing duration');
    }
    const profile = await requireDatingProfile(userId);
    const expiresAt = membershipExpiry(input.duration);
    await DatingProfileRepository.update(profile.id, {
      membershipTier: tier as DatingTier,
      membershipExpiresAt: expiresAt,
      membershipDuration: input.duration,
    });
    return this.mine(userId);
  }
}
