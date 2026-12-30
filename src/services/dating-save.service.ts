import { DatingProfileStatus } from '@prisma/client';
import { DatingProfileRepository } from '../repositories/dating-profile.repository.js';
import { DatingSaveRepository } from '../repositories/dating-save.repository.js';
import { DatingUsageRepository } from '../repositories/dating-usage.repository.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/response.js';
import { requireDatingProfile } from './dating-access.js';
import { assertFeature, entitlementError, utcWeekKey } from './dating-entitlements.js';
import { presentPublicProfile } from './dating-profile.service.js';

export class DatingSaveService {
  static async list(userId: string) {
    const profile = await requireDatingProfile(userId);
    assertFeature(profile, 'saveProfiles', 'Upgrade to GROOVE to save profiles');
    const rows = await DatingSaveRepository.list(profile.id);
    return Promise.all(
      rows
        .filter((row) => row.profile)
        .map(async (row) => ({
          id: row.id,
          createdAt: row.createdAt.toISOString(),
          profile: await presentPublicProfile(row.profile, profile),
        })),
    );
  }

  static async save(userId: string, savedProfileId: string) {
    const profile = await requireDatingProfile(userId);
    const entitlements = assertFeature(
      profile,
      'saveProfiles',
      'Upgrade to GROOVE to save profiles',
    );
    if (savedProfileId === profile.id)
      throw new ValidationError('You cannot save your own profile');
    const target = await DatingProfileRepository.findById(savedProfileId);
    if (!target || target.status !== DatingProfileStatus.ACTIVE) {
      throw new NotFoundError('Dating profile not found');
    }
    const existing = await DatingSaveRepository.find(profile.id, savedProfileId);
    if (existing) throw new ConflictError('You already saved this profile');
    const weekKey = utcWeekKey();
    const used = await DatingUsageRepository.getWeeklySaves(profile.id, weekKey);
    if (entitlements.weeklySaves != null && used >= entitlements.weeklySaves) {
      throw entitlementError(
        'SAVE_LIMIT_REACHED',
        "You have reached this week's saved profile limit",
        'GROOVE',
      );
    }
    const created = await DatingSaveRepository.create(profile.id, savedProfileId);
    await DatingUsageRepository.incrementWeeklySaves(profile.id, weekKey);
    return { id: created.id, savedProfileId, createdAt: created.createdAt.toISOString() };
  }

  static async remove(userId: string, savedProfileId: string) {
    const profile = await requireDatingProfile(userId);
    assertFeature(profile, 'saveProfiles', 'Upgrade to GROOVE to save profiles');
    const deleted = await DatingSaveRepository.remove(profile.id, savedProfileId);
    if (!deleted) throw new NotFoundError('Saved profile not found');
    return { deleted: true };
  }
}
