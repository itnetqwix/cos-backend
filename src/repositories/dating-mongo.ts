import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';

export async function datingCol(name: string) {
  return (await getMongoDb()).collection<MongoDoc>(name);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function datingId(doc: MongoDoc): any {
  return { ...doc, id: String(doc._id) };
}

// Driver documents are untyped at this boundary; services keep the previous field contracts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DatingProfileDoc = any;

export async function hydrateDatingProfile(id: string): Promise<DatingProfileDoc | null> {
  const profile = await (await datingCol('dating_profiles')).findOne({ _id: id });
  if (!profile) return null;
  const [photos, preferences] = await Promise.all([
    (await datingCol('dating_photos'))
      .find({ profileId: id })
      .sort({ sortOrder: 1 })
      .toArray(),
    (await datingCol('dating_preferences')).findOne({ profileId: id }),
  ]);
  return {
    ...datingId(profile),
    photos: photos.map((photo) => datingId(photo)),
    preferences: preferences ? datingId(preferences) : null,
  };
}
