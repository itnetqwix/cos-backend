import { randomUUID } from 'node:crypto';
import { PhotoModerationStatus, Prisma } from '@prisma/client';
import { ConflictError, ValidationError } from '../utils/response.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { datingCol, datingId } from './dating-mongo.js';

export type DatingPhotoRecord = {
  id: string;
  profileId: string;
  objectKey: string;
  sortOrder: number;
  isPrimary: boolean;
  caption: string | null;
  moderationStatus: PhotoModerationStatus;
  createdAt: Date;
  updatedAt: Date;
};

function toPhoto(doc: Parameters<typeof datingId>[0]): DatingPhotoRecord {
  return datingId(doc) as unknown as DatingPhotoRecord;
}

export class DatingPhotoRepository {
  static async listByProfile(profileId: string): Promise<DatingPhotoRecord[]> {
    const rows = await (
      await datingCol('dating_photos')
    )
      .find({ profileId })
      .sort({ sortOrder: 1 })
      .toArray();
    return rows.map(toPhoto);
  }

  static async count(profileId: string): Promise<number> {
    return (await datingCol('dating_photos')).countDocuments({ profileId });
  }

  static async findById(id: string): Promise<DatingPhotoRecord | null> {
    const row = await (await datingCol('dating_photos')).findOne({ _id: id });
    return row ? toPhoto(row) : null;
  }

  static async findByObjectKey(objectKey: string): Promise<DatingPhotoRecord | null> {
    const row = await (await datingCol('dating_photos')).findOne({ objectKey });
    return row ? toPhoto(row) : null;
  }

  static async create(data: {
    profileId: string;
    objectKey: string;
    sortOrder: number;
    isPrimary: boolean;
    caption: string | null;
    moderationStatus?: PhotoModerationStatus;
  }): Promise<DatingPhotoRecord> {
    if ((await this.count(data.profileId)) >= 6) {
      throw new ValidationError(
        'A dating profile cannot have more than 6 photos or videos',
      );
    }
    if (data.isPrimary) {
      await (
        await datingCol('dating_photos')
      ).updateMany(
        { profileId: data.profileId, isPrimary: true },
        { $set: { isPrimary: false } },
      );
    }
    const now = new Date();
    const doc = {
      _id: randomUUID(),
      ...data,
      moderationStatus: data.moderationStatus ?? PhotoModerationStatus.APPROVED,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await (await datingCol('dating_photos')).insertOne(doc);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new ConflictError('Photo already exists');
      throw error;
    }
    return toPhoto(doc);
  }

  static async update(
    id: string,
    data: Prisma.DatingPhotoUpdateInput,
  ): Promise<DatingPhotoRecord> {
    const patch = Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    );
    const row = await (
      await datingCol('dating_photos')
    ).findOneAndUpdate(
      { _id: id },
      { $set: { ...patch, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    return toPhoto(row!);
  }

  static async deleteById(id: string): Promise<void> {
    await (await datingCol('dating_photos')).deleteOne({ _id: id });
  }

  static async reorder(
    profileId: string,
    orderedIds: string[],
  ): Promise<DatingPhotoRecord[]> {
    return withMongoTransaction(async (session) => {
      for (let index = 0; index < orderedIds.length; index += 1) {
        await (
          await datingCol('dating_photos')
        ).updateOne(
          { _id: orderedIds[index], profileId },
          { $set: { sortOrder: index, updatedAt: new Date() } },
          { session },
        );
      }
      return this.listByProfile(profileId);
    });
  }

  static async setPrimary(
    profileId: string,
    photoId: string,
  ): Promise<DatingPhotoRecord[]> {
    return withMongoTransaction(async (session) => {
      await (
        await datingCol('dating_photos')
      ).updateMany(
        { profileId, isPrimary: true },
        { $set: { isPrimary: false } },
        { session },
      );
      await (
        await datingCol('dating_photos')
      ).updateOne(
        { _id: photoId, profileId },
        { $set: { isPrimary: true, updatedAt: new Date() } },
        { session },
      );
      return this.listByProfile(profileId);
    });
  }
}
