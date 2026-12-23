import { randomUUID } from 'node:crypto';
import {
  DatingNotificationType,
  DatingReportCategory,
  DatingReportStatus,
  Prisma,
} from '@prisma/client';
import { datingCol, datingId, hydrateDatingProfile } from './dating-mongo.js';

export type DatingBlockRecord = {
  id: string;
  blockerProfileId: string;
  blockedProfileId: string;
  createdAt: Date;
  blockedProfile: Awaited<ReturnType<typeof hydrateDatingProfile>>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DatingReportRecord = any;

async function hydrateBlock(
  doc: { _id: string } & Record<string, unknown>,
): Promise<DatingBlockRecord> {
  return {
    ...(datingId(doc as never) as unknown as DatingBlockRecord),
    blockedProfile: await hydrateDatingProfile(String(doc.blockedProfileId)),
  };
}

async function hydrateReport(
  doc: { _id: string } & Record<string, unknown>,
): Promise<DatingReportRecord> {
  const [reporterProfile, reportedProfile] = await Promise.all([
    hydrateDatingProfile(String(doc.reporterProfileId)),
    hydrateDatingProfile(String(doc.reportedProfileId)),
  ]);
  return {
    ...(datingId(doc as never) as DatingReportRecord),
    reporterProfile,
    reportedProfile,
    reviewedBy: null,
    reviewedByAccount: null,
  };
}

export class DatingSafetyRepository {
  static async findBlock(blockerProfileId: string, blockedProfileId: string) {
    const row = await (
      await datingCol('dating_blocks')
    ).findOne({
      blockerProfileId,
      blockedProfileId,
    });
    return row ? datingId(row) : null;
  }

  static async isEitherBlocked(profileA: string, profileB: string): Promise<boolean> {
    const count = await (
      await datingCol('dating_blocks')
    ).countDocuments({
      $or: [
        { blockerProfileId: profileA, blockedProfileId: profileB },
        { blockerProfileId: profileB, blockedProfileId: profileA },
      ],
    });
    return count > 0;
  }

  static async blockedIds(profileId: string): Promise<string[]> {
    const rows = await (
      await datingCol('dating_blocks')
    )
      .find({ $or: [{ blockerProfileId: profileId }, { blockedProfileId: profileId }] })
      .toArray();
    return rows.map((row) =>
      row.blockerProfileId === profileId
        ? String(row.blockedProfileId)
        : String(row.blockerProfileId),
    );
  }

  static async createBlock(blockerProfileId: string, blockedProfileId: string) {
    if (blockerProfileId === blockedProfileId) {
      throw new Error('A dating block cannot target the same profile');
    }
    const doc = {
      _id: randomUUID(),
      blockerProfileId,
      blockedProfileId,
      createdAt: new Date(),
    };
    await (await datingCol('dating_blocks')).insertOne(doc);
    return hydrateBlock(doc);
  }

  static async deleteBlock(id: string): Promise<void> {
    await (await datingCol('dating_blocks')).deleteOne({ _id: id });
  }

  static async findBlockById(id: string) {
    const row = await (await datingCol('dating_blocks')).findOne({ _id: id });
    return row ? hydrateBlock(row) : null;
  }

  static async listBlocks(blockerProfileId: string) {
    const rows = await (
      await datingCol('dating_blocks')
    )
      .find({ blockerProfileId })
      .sort({ createdAt: -1 })
      .toArray();
    return Promise.all(rows.map(hydrateBlock));
  }

  static async createReport(data: {
    reporterProfileId: string;
    reportedProfileId: string;
    reasonCategory: DatingReportCategory;
    details: string | null;
    evidencePhotoKeys?: string[];
  }) {
    const doc = {
      _id: randomUUID(),
      ...data,
      evidencePhotoKeys: data.evidencePhotoKeys ?? [],
      status: DatingReportStatus.PENDING,
      createdAt: new Date(),
    };
    await (await datingCol('dating_reports')).insertOne(doc);
    return hydrateReport(doc);
  }

  static async countReportsSince(reporterProfileId: string, since: Date) {
    return (await datingCol('dating_reports')).countDocuments({
      reporterProfileId,
      createdAt: { $gte: since },
    });
  }

  static async recentAgainst(reportedProfileId: string, since: Date) {
    const rows = await (
      await datingCol('dating_reports')
    )
      .find({ reportedProfileId, createdAt: { $gte: since } })
      .toArray();
    return rows.map((row) => ({
      reporterProfileId: String(row.reporterProfileId),
      reasonCategory: row.reasonCategory,
    }));
  }

  static async listReports(input: {
    status?: DatingReportStatus;
    reasonCategory?: DatingReportCategory;
    skip: number;
    take: number;
  }) {
    const where = {
      ...(input.status ? { status: input.status } : {}),
      ...(input.reasonCategory ? { reasonCategory: input.reasonCategory } : {}),
    };
    const collection = await datingCol('dating_reports');
    const [total, rows] = await Promise.all([
      collection.countDocuments(where),
      collection
        .find(where)
        .sort({ createdAt: -1 })
        .skip(input.skip)
        .limit(input.take)
        .toArray(),
    ]);
    return { total, rows: await Promise.all(rows.map(hydrateReport)) };
  }

  static async findReport(id: string) {
    const row = await (await datingCol('dating_reports')).findOne({ _id: id });
    return row ? hydrateReport(row) : null;
  }

  static async countOpenSolicitations() {
    return (await datingCol('dating_reports')).countDocuments({
      status: DatingReportStatus.PENDING,
      reasonCategory: DatingReportCategory.SOLICITATION_OR_DRUG_DEALING,
    });
  }

  static async historyForProfile(reportedProfileId: string, excludeId: string) {
    const rows = await (
      await datingCol('dating_reports')
    )
      .find({ reportedProfileId, _id: { $ne: excludeId } })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    return rows.map((row) => ({
      id: String(row._id),
      status: row.status,
      reasonCategory: row.reasonCategory,
      createdAt: row.createdAt,
      reviewedAt: row.reviewedAt ?? null,
      resolutionNotes: row.resolutionNotes ?? null,
    }));
  }

  static async updateReport(id: string, data: Prisma.DatingReportUpdateInput) {
    const patch = Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    );
    await (await datingCol('dating_reports')).updateOne({ _id: id }, { $set: patch });
    return (await this.findReport(id))!;
  }
}

export type DatingNotificationRecord = {
  id: string;
  profileId: string;
  type: DatingNotificationType;
  title: string;
  body: string | null;
  relatedEntityId: string | null;
  readAt: Date | null;
  createdAt: Date;
};

export class DatingNotificationRepository {
  static async create(data: {
    profileId: string;
    type: DatingNotificationType;
    title: string;
    body: string | null;
    relatedEntityId: string | null;
  }) {
    const doc = { _id: randomUUID(), ...data, readAt: null, createdAt: new Date() };
    await (await datingCol('dating_notifications')).insertOne(doc);
    return datingId(doc) as unknown as DatingNotificationRecord;
  }

  static async list(input: { profileId: string; skip: number; take: number }) {
    const where = { profileId: input.profileId };
    const collection = await datingCol('dating_notifications');
    const [total, rows] = await Promise.all([
      collection.countDocuments(where),
      collection
        .find(where)
        .sort({ createdAt: -1 })
        .skip(input.skip)
        .limit(input.take)
        .toArray(),
    ]);
    return {
      total,
      rows: rows.map((row) => datingId(row) as unknown as DatingNotificationRecord),
    };
  }

  static async markRead(id: string, profileId: string, readAt: Date) {
    const result = await (
      await datingCol('dating_notifications')
    ).updateMany({ _id: id, profileId, readAt: null }, { $set: { readAt } });
    return { count: result.modifiedCount };
  }

  static async markAllRead(profileId: string, readAt: Date) {
    const result = await (
      await datingCol('dating_notifications')
    ).updateMany({ profileId, readAt: null }, { $set: { readAt } });
    return { count: result.modifiedCount };
  }

  static async markRelatedRead(
    profileId: string,
    type: DatingNotificationType,
    relatedEntityId: string,
    readAt: Date,
  ) {
    const result = await (
      await datingCol('dating_notifications')
    ).updateMany(
      { profileId, type, relatedEntityId, readAt: null },
      { $set: { readAt } },
    );
    return { count: result.modifiedCount };
  }
}
