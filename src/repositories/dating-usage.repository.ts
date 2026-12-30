import { datingCol } from './dating-mongo.js';

export type DatingDailyUsage = {
  swipesUsed: number;
  likesUsed: number;
};

export class DatingUsageRepository {
  static dailyId(profileId: string, dayKey: string) {
    return `${profileId}:d:${dayKey}`;
  }

  static weeklyId(profileId: string, weekKey: string) {
    return `${profileId}:w:${weekKey}`;
  }

  static async getDaily(profileId: string, dayKey: string): Promise<DatingDailyUsage> {
    const row = await (
      await datingCol('dating_usage')
    ).findOne({
      _id: this.dailyId(profileId, dayKey),
    });
    return {
      swipesUsed: Number(row?.swipesUsed ?? 0),
      likesUsed: Number(row?.likesUsed ?? 0),
    };
  }

  static async incrementDaily(
    profileId: string,
    dayKey: string,
    field: 'swipesUsed' | 'likesUsed',
  ): Promise<DatingDailyUsage> {
    const now = new Date();
    await (
      await datingCol('dating_usage')
    ).updateOne(
      { _id: this.dailyId(profileId, dayKey) },
      {
        $inc: { [field]: 1 },
        $setOnInsert: {
          profileId,
          dayKey,
          kind: 'daily',
          createdAt: now,
        },
        $set: { updatedAt: now },
      },
      { upsert: true },
    );
    return this.getDaily(profileId, dayKey);
  }

  static async getWeeklySaves(profileId: string, weekKey: string): Promise<number> {
    const row = await (
      await datingCol('dating_usage')
    ).findOne({
      _id: this.weeklyId(profileId, weekKey),
    });
    return Number(row?.savesUsed ?? 0);
  }

  static async incrementWeeklySaves(profileId: string, weekKey: string): Promise<number> {
    const now = new Date();
    await (
      await datingCol('dating_usage')
    ).updateOne(
      { _id: this.weeklyId(profileId, weekKey) },
      {
        $inc: { savesUsed: 1 },
        $setOnInsert: { profileId, weekKey, kind: 'weekly', createdAt: now },
        $set: { updatedAt: now },
      },
      { upsert: true },
    );
    return this.getWeeklySaves(profileId, weekKey);
  }
}
