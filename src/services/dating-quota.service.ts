import { HTTP_STATUS } from '../config/constants.js';
import { DatingUsageRepository } from '../repositories/dating-usage.repository.js';
import {
  effectiveDatingTier,
  entitlementError,
  getEntitlements,
  utcDayKey,
} from './dating-entitlements.js';

type ProfileTier = {
  id: string;
  membershipTier?: string | null;
  membershipExpiresAt?: Date | string | null;
};

export class DatingQuotaService {
  static async assertSwipe(profile: ProfileTier, isLike: boolean) {
    const entitlements = getEntitlements(effectiveDatingTier(profile));
    const usage = await DatingUsageRepository.getDaily(profile.id, utcDayKey());
    if (
      entitlements.dailySwipes != null &&
      usage.swipesUsed >= entitlements.dailySwipes
    ) {
      throw entitlementError(
        'SWIPE_LIMIT_REACHED',
        'You have reached the daily Discover swipe limit',
        'GROOVE',
        HTTP_STATUS.TOO_MANY_REQUESTS,
      );
    }
    if (
      isLike &&
      entitlements.dailyLikes != null &&
      usage.likesUsed >= entitlements.dailyLikes
    ) {
      throw entitlementError(
        'LIKE_LIMIT_REACHED',
        'You have reached the daily like limit',
        'BLOOM',
        HTTP_STATUS.TOO_MANY_REQUESTS,
      );
    }
    return entitlements;
  }

  static async recordSwipe(profileId: string, isLike: boolean) {
    const dayKey = utcDayKey();
    await DatingUsageRepository.incrementDaily(profileId, dayKey, 'swipesUsed');
    if (isLike)
      await DatingUsageRepository.incrementDaily(profileId, dayKey, 'likesUsed');
  }
}
