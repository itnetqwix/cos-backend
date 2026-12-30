import { AppError, ForbiddenError } from '../utils/response.js';
import { HTTP_STATUS } from '../config/constants.js';

export const DATING_TIERS = ['FREE', 'GROOVE', 'BLOOM', 'COSMIC'] as const;
export type DatingTier = (typeof DATING_TIERS)[number];

export const DATING_BILLING_DURATIONS = ['1w', '1m', '3m', '6m'] as const;
export const FOUNDING_BILLING_DURATIONS = ['1m', '1y'] as const;
export type DatingBillingDuration =
  (typeof DATING_BILLING_DURATIONS)[number] | (typeof FOUNDING_BILLING_DURATIONS)[number];

export type DatingFeature =
  | 'advancedFilters'
  | 'signalsFilter'
  | 'saveProfiles'
  | 'updateLocation'
  | 'customizeDatingArea'
  | 'rewind'
  | 'seeIncomingLikes'
  | 'sortIncomingLikes'
  | 'priorityLikes'
  | 'compatibleSooner'
  | 'seenByMore'
  | 'tailoredProfiles';

export interface DatingEntitlements {
  tier: DatingTier;
  dailySwipes: number | null;
  dailyLikes: number | null;
  weeklySaves: number | null;
  advancedFilters: boolean;
  signalsFilter: boolean;
  saveProfiles: boolean;
  updateLocation: boolean;
  customizeDatingArea: boolean;
  rewind: boolean;
  seeIncomingLikes: boolean;
  sortIncomingLikes: boolean;
  priorityLikes: boolean;
  compatibleSooner: boolean;
  seenByMore: boolean;
  tailoredProfiles: boolean;
}

const GROOVE_FEATURES: DatingFeature[] = [
  'advancedFilters',
  'signalsFilter',
  'saveProfiles',
  'updateLocation',
  'customizeDatingArea',
  'rewind',
];
const BLOOM_FEATURES: DatingFeature[] = ['seeIncomingLikes', 'sortIncomingLikes'];
const COSMIC_FEATURES: DatingFeature[] = [
  'priorityLikes',
  'compatibleSooner',
  'seenByMore',
  'tailoredProfiles',
];

export function isDatingTier(value: unknown): value is DatingTier {
  return typeof value === 'string' && DATING_TIERS.includes(value as DatingTier);
}

export function effectiveDatingTier(profile: {
  membershipTier?: string | null;
  membershipExpiresAt?: Date | string | null;
}): DatingTier {
  const tier = DATING_TIERS.includes(profile.membershipTier as DatingTier)
    ? (profile.membershipTier as DatingTier)
    : 'FREE';
  if (tier === 'FREE') return 'FREE';
  if (!profile.membershipExpiresAt) return tier;
  const expires = new Date(profile.membershipExpiresAt).getTime();
  if (Number.isNaN(expires) || expires <= Date.now()) return 'FREE';
  return tier;
}

export function getEntitlements(
  tier: DatingTier | string | null | undefined,
): DatingEntitlements {
  const resolved = DATING_TIERS.includes(tier as DatingTier)
    ? (tier as DatingTier)
    : 'FREE';
  const paid = resolved !== 'FREE';
  const bloom = resolved === 'BLOOM' || resolved === 'COSMIC';
  const cosmic = resolved === 'COSMIC';
  return {
    tier: resolved,
    dailySwipes: resolved === 'FREE' ? 30 : null,
    dailyLikes: resolved === 'FREE' || resolved === 'GROOVE' ? 10 : null,
    weeklySaves: paid ? 10 : 0,
    advancedFilters: paid,
    signalsFilter: paid,
    saveProfiles: paid,
    updateLocation: paid,
    customizeDatingArea: paid,
    rewind: paid,
    seeIncomingLikes: bloom,
    sortIncomingLikes: bloom,
    priorityLikes: cosmic,
    compatibleSooner: cosmic,
    seenByMore: cosmic,
    tailoredProfiles: cosmic,
  };
}

export function requiredTierFor(feature: DatingFeature): DatingTier {
  if (COSMIC_FEATURES.includes(feature)) return 'COSMIC';
  if (BLOOM_FEATURES.includes(feature)) return 'BLOOM';
  if (GROOVE_FEATURES.includes(feature)) return 'GROOVE';
  return 'GROOVE';
}

export function utcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function utcWeekKey(now = new Date()): string {
  const date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function membershipExpiry(
  duration: DatingBillingDuration,
  now = new Date(),
): Date {
  const expires = new Date(now);
  if (duration === '1w') expires.setUTCDate(expires.getUTCDate() + 7);
  if (duration === '1m') expires.setUTCMonth(expires.getUTCMonth() + 1);
  if (duration === '3m') expires.setUTCMonth(expires.getUTCMonth() + 3);
  if (duration === '6m') expires.setUTCMonth(expires.getUTCMonth() + 6);
  if (duration === '1y') expires.setUTCFullYear(expires.getUTCFullYear() + 1);
  return expires;
}

/** Launch paywall maps Founding Premium onto BLOOM entitlements. */
export const FOUNDING_PREMIUM_TIER: DatingTier = 'BLOOM';

export function foundingPremiumEntitlements() {
  return getEntitlements(FOUNDING_PREMIUM_TIER);
}

export const DATING_PLAN_PRICES: Record<
  Exclude<DatingTier, 'FREE'>,
  Record<
    (typeof DATING_BILLING_DURATIONS)[number],
    { perMonthInr: number; totalInr: number; savePercent: number | null }
  >
> = {
  GROOVE: {
    '1w': { perMonthInr: 299, totalInr: 299, savePercent: null },
    '1m': { perMonthInr: 719, totalInr: 719, savePercent: 44 },
    '3m': { perMonthInr: 439.66, totalInr: 1319, savePercent: 66 },
    '6m': { perMonthInr: 358.16, totalInr: 2148.96, savePercent: 72 },
  },
  BLOOM: {
    '1w': { perMonthInr: 549, totalInr: 549, savePercent: null },
    '1m': { perMonthInr: 1299, totalInr: 1299, savePercent: 45 },
    '3m': { perMonthInr: 833, totalInr: 2499, savePercent: 65 },
    '6m': { perMonthInr: 666.5, totalInr: 3999, savePercent: 72 },
  },
  COSMIC: {
    '1w': { perMonthInr: 799, totalInr: 799, savePercent: null },
    '1m': { perMonthInr: 1599, totalInr: 1599, savePercent: 53 },
    '3m': { perMonthInr: 866.33, totalInr: 2599, savePercent: 75 },
    '6m': { perMonthInr: 766.5, totalInr: 4599, savePercent: 78 },
  },
};

export function entitlementError(
  code: string,
  message: string,
  requiredTier: DatingTier,
  status: number = HTTP_STATUS.FORBIDDEN,
) {
  return new AppError(message, status, { code, requiredTier });
}

export function assertFeature(
  profile: { membershipTier?: string | null; membershipExpiresAt?: Date | string | null },
  feature: DatingFeature,
  message: string,
) {
  const entitlements = getEntitlements(effectiveDatingTier(profile));
  if (!entitlements[feature]) {
    throw entitlementError('FEATURE_LOCKED', message, requiredTierFor(feature));
  }
  return entitlements;
}

export function assertPaidFeature(
  profile: { membershipTier?: string | null; membershipExpiresAt?: Date | string | null },
  allowed: boolean,
  feature: DatingFeature,
  message: string,
) {
  if (!allowed) throw new ForbiddenError(message);
  return assertFeature(profile, feature, message);
}
