import { ContestStatus, Prisma } from '@prisma/client';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import {
  PLEDGE_SERIES_SLUG,
  getUtcMonthBoundaries,
  utcCycleMonth,
  type UtcMonthBoundaries,
} from './contest-schedule.js';
import { parseStoredCategories, type PledgeScoreCategory } from './pledge-categories.js';
import {
  hasValidUploadConfig,
  readStoredFormats,
  resolvePledgeUploadConfig,
  PLEDGE_PLATFORM_FORMATS,
} from './pledge-cycle-config.js';
import { resolveContestBannerUrl } from './storage.service.js';

/**
 * Monthly Pledge instances. A template row, when present, has seriesSlug
 * "pledge" and a null cycleMonth. It is not a month. Existing contests with
 * a null seriesSlug are never treated as Pledge.
 *
 * Month-end moves ACTIVE to JUDGING. It does not finalize winners.
 */

export interface PledgeMonthRow {
  id: string;
  seriesSlug: string | null;
  cycleMonth: string | null;
  status: ContestStatus;
  title: string;
  description: string;
  startDate: Date;
  endDate: Date;
  votingClosesAt: Date | null;
  isRecurringMonthly: boolean;
  minOverallVoters: number;
  minCategoryVoters: number;
  autoAdvanceDelayMs: number;
  categoryId: string | null;
  rules: Prisma.JsonValue | null;
  prizeSummary: string | null;
  configFrozenAt: Date | null;
  isWinnersFinalized: boolean;
  tagline?: string | null;
  bannerUrl?: string | null;
  bannerObjectKey?: string | null;
  thumbnailUrl?: string | null;
  scoringCategories?: PledgeScoreCategory[] | null;
  combinedScoreEnabled?: boolean;
  winnerCount?: number | null;
  maxVideoSizeMb?: number | null;
  maxVideoDurationSeconds?: number | null;
  allowedVideoFormats?: string[] | null;
  rankingNeedsReview?: boolean;
}

export class DuplicatePledgeMonthError extends Error {
  constructor() {
    super('Pledge month already exists');
    this.name = 'DuplicatePledgeMonthError';
  }
}

export interface PledgeRecurrenceStore {
  findMonth(seriesSlug: string, cycleMonth: string): Promise<PledgeMonthRow | null>;
  findTemplate(seriesSlug: string): Promise<PledgeMonthRow | null>;
  listSeries(seriesSlug: string): Promise<PledgeMonthRow[]>;
  insertMonth(row: PledgeMonthRow): Promise<PledgeMonthRow>;
  markJudging(id: string): Promise<void>;
  activateMonth(id: string, configFrozenAt: Date): Promise<void>;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function pledgeInstanceTitle(
  seriesTitle: string,
  boundaries: UtcMonthBoundaries,
): string {
  const name = MONTH_NAMES[boundaries.month - 1] ?? boundaries.cycleMonth;
  return `${seriesTitle} — ${name} ${boundaries.year}`;
}

/** DRAFT template means paused. Missing template does not generate. */
export function templateGenerationEnabled(template: PledgeMonthRow | null): boolean {
  return (
    template !== null &&
    template.cycleMonth === null &&
    template.status !== ContestStatus.DRAFT
  );
}

export function nextGenerationTarget(
  now: Date,
  cycleMonths: string[],
): { cycleMonth: string; boundaries: UtcMonthBoundaries } {
  const currentParts = utcCycleMonth(now);
  const current = getUtcMonthBoundaries(currentParts.year, currentParts.month);
  if (!cycleMonths.includes(current.cycleMonth)) {
    return { cycleMonth: current.cycleMonth, boundaries: current };
  }
  const month = currentParts.month === 12 ? 1 : currentParts.month + 1;
  const year = currentParts.month === 12 ? currentParts.year + 1 : currentParts.year;
  const boundaries = getUtcMonthBoundaries(year, month);
  return { cycleMonth: boundaries.cycleMonth, boundaries };
}

export function pledgeMonthShouldClose(row: PledgeMonthRow, now: Date): boolean {
  return (
    row.seriesSlug === PLEDGE_SERIES_SLUG &&
    row.cycleMonth !== null &&
    row.status === ContestStatus.ACTIVE &&
    row.votingClosesAt !== null &&
    row.votingClosesAt.getTime() <= now.getTime()
  );
}

export function buildPledgeMonth(
  boundaries: UtcMonthBoundaries,
  template: PledgeMonthRow | null,
  now: Date,
  id: string,
  inheritedUploadConfig?: {
    maxVideoSizeMb: number;
    maxVideoDurationSeconds: number;
    allowedVideoFormats: string[];
  } | null,
): PledgeMonthRow {
  const upload =
    inheritedUploadConfig ??
    (template && hasValidUploadConfig(template)
      ? {
          maxVideoSizeMb: template.maxVideoSizeMb!,
          maxVideoDurationSeconds: template.maxVideoDurationSeconds!,
          allowedVideoFormats: readStoredFormats(template.allowedVideoFormats) ?? [
            ...PLEDGE_PLATFORM_FORMATS,
          ],
        }
      : null);

  return {
    id,
    seriesSlug: PLEDGE_SERIES_SLUG,
    cycleMonth: boundaries.cycleMonth,
    status: ContestStatus.ACTIVE,
    title: template
      ? pledgeInstanceTitle(template.title, boundaries)
      : `Pledge ${boundaries.cycleMonth}`,
    description: template?.description ?? 'Pledge of aWEEEEEDgence monthly contest',
    tagline: template?.tagline ?? null,
    bannerUrl: template?.bannerUrl ?? null,
    bannerObjectKey: template?.bannerObjectKey ?? null,
    thumbnailUrl: template?.thumbnailUrl ?? null,
    startDate: boundaries.start,
    endDate: boundaries.end,
    votingClosesAt: boundaries.votingClosesAt,
    isRecurringMonthly: true,
    minOverallVoters: template?.minOverallVoters ?? 10,
    minCategoryVoters: template?.minCategoryVoters ?? 5,
    autoAdvanceDelayMs: template?.autoAdvanceDelayMs ?? 1800,
    categoryId: template?.categoryId ?? null,
    scoringCategories: parseStoredCategories(template?.scoringCategories ?? null),
    combinedScoreEnabled: template?.combinedScoreEnabled === true,
    rules: Array.isArray(template?.rules)
      ? [...template.rules]
      : (template?.rules ?? null),
    prizeSummary: template?.prizeSummary ?? null,
    configFrozenAt: now,
    isWinnersFinalized: false,
    winnerCount:
      template?.winnerCount && template.winnerCount > 0 ? template.winnerCount : 3,
    maxVideoSizeMb: upload?.maxVideoSizeMb ?? template?.maxVideoSizeMb ?? null,
    maxVideoDurationSeconds:
      upload?.maxVideoDurationSeconds ?? template?.maxVideoDurationSeconds ?? null,
    allowedVideoFormats:
      upload?.allowedVideoFormats ??
      (Array.isArray(template?.allowedVideoFormats)
        ? template?.allowedVideoFormats
        : null),
    rankingNeedsReview: false,
  };
}

export class PledgeRecurrenceService {
  static async currentPublic(now = new Date()) {
    try {
      await PledgeRecurrenceService.ensureCurrentMonthlyContest(now);
    } catch {
      // Best-effort ensure, continue to query
    }
    const { year, month } = utcCycleMonth(now);
    const boundaries = getUtcMonthBoundaries(year, month);
    const db = await getMongoDb();
    let row = await db.collection<MongoDoc>('contests').findOne({
      seriesSlug: PLEDGE_SERIES_SLUG,
      cycleMonth: boundaries.cycleMonth,
    });
    if (
      row &&
      (row.status === ContestStatus.SCHEDULED || row.status === ContestStatus.DRAFT) &&
      boundaries.start.getTime() <= now.getTime()
    ) {
      await db.collection<MongoDoc>('contests').updateOne(
        { _id: row._id },
        {
          $set: {
            status: ContestStatus.ACTIVE,
            configFrozenAt: row.configFrozenAt ?? now,
            updatedAt: new Date(),
          },
        },
      );
      row.status = ContestStatus.ACTIVE;
    }
    if (!row || row.status !== ContestStatus.ACTIVE) {
      row = await db.collection<MongoDoc>('contests').findOne(
        {
          seriesSlug: PLEDGE_SERIES_SLUG,
          cycleMonth: { $ne: null },
          status: ContestStatus.ACTIVE,
        },
        { sort: { cycleMonth: -1 } },
      );
    }
    if (!row || !row.cycleMonth || row.status !== ContestStatus.ACTIVE) return null;
    const template = await db.collection<MongoDoc>('contests').findOne({
      seriesSlug: PLEDGE_SERIES_SLUG,
      cycleMonth: null,
    });

    const allCycles = await db
      .collection<MongoDoc>('contests')
      .find({ seriesSlug: PLEDGE_SERIES_SLUG })
      .toArray();
    const uploadRow = row as unknown as {
      maxVideoSizeMb?: number | null;
      maxVideoDurationSeconds?: number | null;
      allowedVideoFormats?: unknown;
    };
    const resolvedUpload = resolvePledgeUploadConfig(
      uploadRow,
      allCycles as unknown as (typeof uploadRow)[],
      (template as unknown as typeof uploadRow | null) ?? null,
      {
        allowPlatformDefaults: true,
      },
    );
    const effectiveMaxVideoSizeMb = hasValidUploadConfig(uploadRow)
      ? Number(uploadRow.maxVideoSizeMb)
      : resolvedUpload!.maxVideoSizeMb;
    const effectiveMaxVideoDurationSeconds = hasValidUploadConfig(uploadRow)
      ? Number(uploadRow.maxVideoDurationSeconds)
      : resolvedUpload!.maxVideoDurationSeconds;
    const effectiveAllowedVideoFormats = hasValidUploadConfig(uploadRow)
      ? (readStoredFormats(uploadRow.allowedVideoFormats) ??
        resolvedUpload!.allowedVideoFormats)
      : resolvedUpload!.allowedVideoFormats;

    const effectiveBannerObjectKey =
      row.bannerObjectKey ?? template?.bannerObjectKey ?? null;
    const effectiveLegacyBannerUrl = row.bannerUrl ?? template?.bannerUrl ?? null;
    const submissionIds = await db.collection<MongoDoc>('submissions').distinct('_id', {
      contestId: row._id,
      deletedAt: null,
    });
    const [approvedEntries, ratings, bannerUrl] = await Promise.all([
      db.collection<MongoDoc>('submissions').countDocuments({
        contestId: row._id,
        status: 'APPROVED',
        deletedAt: null,
      }),
      submissionIds.length === 0
        ? Promise.resolve(0)
        : db.collection<MongoDoc>('ratings').countDocuments({
            submissionId: { $in: submissionIds },
          }),
      resolveContestBannerUrl(effectiveBannerObjectKey, effectiveLegacyBannerUrl),
    ]);
    return {
      ...monthFromDoc(row as MongoDoc),
      maxVideoSizeMb: effectiveMaxVideoSizeMb,
      maxVideoDurationSeconds: effectiveMaxVideoDurationSeconds,
      allowedVideoFormats: effectiveAllowedVideoFormats,
      bannerUrl,
      bannerObjectKey: effectiveBannerObjectKey,
      approvedEntries,
      ratingCount: ratings,
      rules: row.rules,
    };
  }

  static async listPublicMonths() {
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('contests')
      .find({ seriesSlug: PLEDGE_SERIES_SLUG, cycleMonth: { $ne: null } })
      .sort({ cycleMonth: -1 })
      .toArray();
    return rows.map((row) => ({
      id: String(row._id),
      title: String(row.title),
      cycleMonth: row.cycleMonth as string | null,
      status: row.status,
      startDate: (row.startDate as Date).toISOString(),
      endDate: (row.endDate as Date).toISOString(),
      votingClosesAt: row.votingClosesAt
        ? (row.votingClosesAt as Date).toISOString()
        : null,
      isWinnersFinalized: row.isWinnersFinalized === true,
    }));
  }

  static async ensureCurrentMonthlyContest(
    now = new Date(),
    store: PledgeRecurrenceStore = prismaPledgeStore,
  ): Promise<PledgeMonthRow | null> {
    const { year, month } = utcCycleMonth(now);
    const boundaries = getUtcMonthBoundaries(year, month);
    const series = await store.listSeries(PLEDGE_SERIES_SLUG);
    for (const row of series) {
      if (pledgeMonthShouldClose(row, now)) {
        await store.markJudging(row.id);
        row.status = ContestStatus.JUDGING;
      }
    }
    const existing =
      series.find((row) => row.cycleMonth === boundaries.cycleMonth) ??
      (await store.findMonth(PLEDGE_SERIES_SLUG, boundaries.cycleMonth));
    if (existing) {
      if (
        (existing.status === ContestStatus.SCHEDULED ||
          existing.status === ContestStatus.DRAFT) &&
        boundaries.start.getTime() <= now.getTime()
      ) {
        await store.activateMonth(existing.id, now);
        existing.status = ContestStatus.ACTIVE;
        existing.configFrozenAt = now;
      }
      if (!hasValidUploadConfig(existing)) {
        // Do not mutate DB row for existing running months on access.
        // Public endpoints and submission upload limits resolve defaults/inheritance dynamically,
        // preserving Admin's ability to explicitly configure the month without premature freeze.
      }
      return existing;
    }

    const template =
      series.find((row) => row.cycleMonth === null) ??
      (await store.findTemplate(PLEDGE_SERIES_SLUG));
    if (!templateGenerationEnabled(template)) return null;
    const resolvedUpload = resolvePledgeUploadConfig(
      { cycleMonth: boundaries.cycleMonth },
      series,
      template,
    );
    const created = buildPledgeMonth(
      boundaries,
      template,
      now,
      crypto.randomUUID(),
      resolvedUpload,
    );
    if (
      parseStoredCategories(created.scoringCategories ?? null).every(
        (row) => !row.enabled,
      )
    ) {
      return null;
    }
    try {
      return await store.insertMonth(created);
    } catch (error) {
      if (!(error instanceof DuplicatePledgeMonthError)) throw error;
      const raced = await store.findMonth(PLEDGE_SERIES_SLUG, boundaries.cycleMonth);
      if (!raced) throw error;
      return raced;
    }
  }
}

function monthFromDoc(row: MongoDoc): PledgeMonthRow {
  return toPledgeMonth({
    id: String(row._id),
    seriesSlug: (row.seriesSlug as string | null) ?? null,
    cycleMonth: (row.cycleMonth as string | null) ?? null,
    status: row.status as ContestStatus,
    title: String(row.title),
    description: String(row.description),
    startDate: row.startDate as Date,
    endDate: row.endDate as Date,
    votingClosesAt: (row.votingClosesAt as Date | null) ?? null,
    isRecurringMonthly: row.isRecurringMonthly === true,
    minOverallVoters: Number(row.minOverallVoters),
    minCategoryVoters: Number(row.minCategoryVoters),
    autoAdvanceDelayMs: Number(row.autoAdvanceDelayMs),
    categoryId: (row.categoryId as string | null) ?? null,
    rules: (row.rules as Prisma.JsonValue) ?? null,
    prizeSummary: (row.prizeSummary as string | null) ?? null,
    configFrozenAt: (row.configFrozenAt as Date | null) ?? null,
    isWinnersFinalized: row.isWinnersFinalized === true,
    tagline: (row.tagline as string | null) ?? null,
    bannerUrl: (row.bannerUrl as string | null) ?? null,
    bannerObjectKey: (row.bannerObjectKey as string | null) ?? null,
    thumbnailUrl: (row.thumbnailUrl as string | null) ?? null,
    scoringCategories: row.scoringCategories,
    combinedScoreEnabled: row.combinedScoreEnabled === true,
    winnerCount: (row.winnerCount as number | null) ?? null,
    maxVideoSizeMb: (row.maxVideoSizeMb as number | null) ?? null,
    maxVideoDurationSeconds: (row.maxVideoDurationSeconds as number | null) ?? null,
    allowedVideoFormats: row.allowedVideoFormats,
    rankingNeedsReview: row.rankingNeedsReview === true,
  });
}

const prismaPledgeStore: PledgeRecurrenceStore = {
  async findMonth(seriesSlug, cycleMonth) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('contests')
      .findOne({ seriesSlug, cycleMonth });
    return row ? monthFromDoc(row) : null;
  },
  async findTemplate(seriesSlug) {
    const collection = (await getMongoDb()).collection<MongoDoc>('contests');
    const row = await collection.findOne({ seriesSlug, cycleMonth: null });
    if (
      row &&
      row.seriesSlug === PLEDGE_SERIES_SLUG &&
      row.status === ContestStatus.DRAFT
    ) {
      await collection.updateOne(
        { _id: row._id },
        { $set: { status: ContestStatus.SCHEDULED, updatedAt: new Date() } },
      );
      row.status = ContestStatus.SCHEDULED;
    }
    return row ? monthFromDoc(row) : null;
  },
  async listSeries(seriesSlug) {
    const collection = (await getMongoDb()).collection<MongoDoc>('contests');
    const rows = await collection.find({ seriesSlug }).toArray();
    for (const row of rows) {
      if (
        row.seriesSlug === PLEDGE_SERIES_SLUG &&
        row.cycleMonth === null &&
        row.status === ContestStatus.DRAFT
      ) {
        await collection.updateOne(
          { _id: row._id },
          { $set: { status: ContestStatus.SCHEDULED, updatedAt: new Date() } },
        );
        row.status = ContestStatus.SCHEDULED;
      }
    }
    return rows.map(monthFromDoc);
  },
  async insertMonth(row) {
    const now = new Date();
    try {
      await (await getMongoDb()).collection<MongoDoc>('contests').insertOne({
        _id: row.id,
        title: row.title,
        description: row.description,
        status: row.status,
        timezone: 'UTC',
        startDate: row.startDate,
        endDate: row.endDate,
        votingClosesAt: row.votingClosesAt,
        seriesSlug: row.seriesSlug,
        cycleMonth: row.cycleMonth,
        isRecurringMonthly: row.isRecurringMonthly,
        minOverallVoters: row.minOverallVoters,
        minCategoryVoters: row.minCategoryVoters,
        autoAdvanceDelayMs: row.autoAdvanceDelayMs,
        categoryId: row.categoryId,
        scoringCategories: parseStoredCategories(row.scoringCategories ?? null),
        combinedScoreEnabled: row.combinedScoreEnabled === true,
        tagline: row.tagline ?? null,
        bannerUrl: row.bannerUrl ?? null,
        bannerObjectKey: row.bannerObjectKey ?? null,
        thumbnailUrl: row.thumbnailUrl ?? null,
        rules: row.rules,
        prizeSummary: row.prizeSummary,
        configFrozenAt: row.configFrozenAt,
        isWinnersFinalized: false,
        winnersFinalizedAt: null,
        winnersData: null,
        winnerCount: row.winnerCount ?? null,
        maxVideoSizeMb: row.maxVideoSizeMb ?? null,
        maxVideoDurationSeconds: row.maxVideoDurationSeconds ?? null,
        allowedVideoFormats: row.allowedVideoFormats,
        rankingNeedsReview: false,
        createdAt: now,
        updatedAt: now,
      });
      return row;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new DuplicatePledgeMonthError();
      }
      throw error;
    }
  },
  async markJudging(id) {
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('contests')
      .updateMany(
        { _id: id, seriesSlug: PLEDGE_SERIES_SLUG, status: ContestStatus.ACTIVE },
        { $set: { status: ContestStatus.JUDGING, updatedAt: new Date() } },
      );
  },
  async activateMonth(id, configFrozenAt) {
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('contests')
      .updateMany(
        { _id: id, seriesSlug: PLEDGE_SERIES_SLUG },
        { $set: { status: ContestStatus.ACTIVE, configFrozenAt, updatedAt: new Date() } },
      );
  },
};

function toPledgeMonth(row: {
  id: string;
  seriesSlug: string | null;
  cycleMonth: string | null;
  status: ContestStatus;
  title: string;
  description: string;
  startDate: Date;
  endDate: Date;
  votingClosesAt: Date | null;
  isRecurringMonthly: boolean;
  minOverallVoters: number;
  minCategoryVoters: number;
  autoAdvanceDelayMs: number;
  categoryId: string | null;
  rules: Prisma.JsonValue;
  prizeSummary: string | null;
  configFrozenAt: Date | null;
  isWinnersFinalized: boolean;
  tagline: string | null;
  bannerUrl: string | null;
  bannerObjectKey: string | null;
  thumbnailUrl: string | null;
  scoringCategories?: unknown;
  combinedScoreEnabled?: boolean;
  winnerCount?: number | null;
  maxVideoSizeMb?: number | null;
  maxVideoDurationSeconds?: number | null;
  allowedVideoFormats?: unknown;
  rankingNeedsReview?: boolean;
}): PledgeMonthRow {
  return {
    id: row.id,
    seriesSlug: row.seriesSlug,
    cycleMonth: row.cycleMonth,
    status: row.status,
    title: row.title,
    description: row.description,
    startDate: row.startDate,
    endDate: row.endDate,
    votingClosesAt: row.votingClosesAt,
    isRecurringMonthly: row.isRecurringMonthly,
    minOverallVoters: row.minOverallVoters,
    minCategoryVoters: row.minCategoryVoters,
    autoAdvanceDelayMs: row.autoAdvanceDelayMs,
    categoryId: row.categoryId,
    rules: row.rules,
    prizeSummary: row.prizeSummary,
    configFrozenAt: row.configFrozenAt,
    isWinnersFinalized: row.isWinnersFinalized,
    tagline: row.tagline,
    bannerUrl: row.bannerUrl,
    bannerObjectKey: row.bannerObjectKey,
    thumbnailUrl: row.thumbnailUrl,
    scoringCategories: parseStoredCategories(row.scoringCategories ?? null),
    combinedScoreEnabled: row.combinedScoreEnabled === true,
    winnerCount: row.winnerCount ?? null,
    maxVideoSizeMb: row.maxVideoSizeMb ?? null,
    maxVideoDurationSeconds: row.maxVideoDurationSeconds ?? null,
    allowedVideoFormats: readStoredFormats(row.allowedVideoFormats),
    rankingNeedsReview: row.rankingNeedsReview === true,
  };
}
