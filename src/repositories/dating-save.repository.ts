import { randomUUID } from 'node:crypto';
import { datingCol, datingId, hydrateDatingProfile } from './dating-mongo.js';

export class DatingSaveRepository {
  static async find(profileId: string, savedProfileId: string) {
    const row = await (
      await datingCol('dating_saves')
    ).findOne({ profileId, savedProfileId });
    return row ? datingId(row) : null;
  }

  static async create(profileId: string, savedProfileId: string) {
    const doc = {
      _id: randomUUID(),
      profileId,
      savedProfileId,
      createdAt: new Date(),
    };
    await (await datingCol('dating_saves')).insertOne(doc);
    return datingId(doc);
  }

  static async remove(profileId: string, savedProfileId: string) {
    const result = await (
      await datingCol('dating_saves')
    ).deleteOne({ profileId, savedProfileId });
    return result.deletedCount > 0;
  }

  static async list(profileId: string) {
    const rows = await (
      await datingCol('dating_saves')
    )
      .find({ profileId })
      .sort({ createdAt: -1 })
      .toArray();
    const profiles = await Promise.all(
      rows.map((row) => hydrateDatingProfile(String(row.savedProfileId))),
    );
    return rows.map((row, index) => ({
      id: String(row._id),
      savedProfileId: String(row.savedProfileId),
      createdAt: row.createdAt as Date,
      profile: profiles[index],
    }));
  }
}
