import { ContestStatus, Prisma } from '@prisma/client';
import { ContestRepository } from '../repositories/contest.repository.js';
import { AuditLogRepository } from '../repositories/audit-log.repository.js';
import { RatingRepository } from '../repositories/rating.repository.js';
import { SubmissionRepository } from '../repositories/submission.repository.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { PLEDGE_SERIES_SLUG } from './contest-schedule.js';
import {
  countDistinctVoters,
  countValidRatings,
  decideQuorum,
  isCountableRating,
  type VoterRatingRow,
} from './voter-quorum.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/response.js';
import { resolveSubmissionMedia } from './storage.service.js';
import {
  arithmeticMean,
  categoryAverage,
  categoryScoreMap,
  enabledCategories,
  parseStoredCategories,
  type PledgeScoreCategory,
} from './pledge-categories.js';
/**
 * Admin certification for one Pledge month.
 *
 * AuditLog.action has no winner-certification value, and submissionId is the
 * moderation subject. Correction history is stored on winnersData.revisions.
 * An AuditLog row is not written, because reusing APPROVE/FLAG would look
 * like a moderation decision.
 */

export interface PledgeCandidate {
  submissionId: string;
  creatorId: string;
  creatorName: string;
  title: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
  categoryName: string | null;
  communityScore: number;
  distinctVoterCount: number;
  validRatingCount: number;
  categoryAverages?: Record<string, { average: number | null; count: number }>;
}

export type PledgeWinnerBadge = 'gold' | 'silver' | 'bronze';

export interface TeamEvaluation {
  score: number | null;
  notes: string;
  nominated?: boolean;
  updatedById: string;
  updatedAt: string;
}

export interface WinnerSlot {
  submissionId: string;
  creatorId: string;
  creatorName: string;
  title: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
  communityScore: number;
  distinctVoterCount: number;
  validRatingCount: number;
  coWinner: boolean;
  rank?: number;
  badge?: PledgeWinnerBadge | null;
}

export interface WinnerSnapshot {
  contestId: string;
  seriesSlug: string;
  cycleMonth: string;
  finalizedAt: string;
  finalizedById: string;
  certificationStatus: 'certified' | 'corrected';
  published?: boolean;
  configuredWinnerCount?: number;
  shortfallExplanation?: string | null;
  version: number;
  thresholds: { overallVoters: number; categoryRatings: number };
  categoryNames: string[];
  overall: {
    result: 'winners' | 'no-eligible-winner';
    message: string | null;
    winners: WinnerSlot[];
    tiedCandidates: WinnerSlot[];
  };
  categories: Array<{
    categoryName: string;
    result: 'winners' | 'no-eligible-winner';
    message: string | null;
    winners: WinnerSlot[];
  }>;
  revisions: Array<{
    version: number;
    at: string;
    adminId: string;
    reason: string | null;
    previous: WinnerSnapshot | null;
  }>;
  teamEvaluations?: Record<string, TeamEvaluation>;
}

export interface FinalizableContest {
  id: string;
  seriesSlug: string | null;
  cycleMonth: string | null;
  status: ContestStatus;
  votingClosesAt: Date | null;
  minOverallVoters: number;
  minCategoryVoters: number;
  isWinnersFinalized: boolean;
  winnersData: WinnerSnapshot | null;
  winnerCount?: number | null;
  rankingNeedsReview?: boolean;
  categoryName: string | null;
  scoringCategories?: PledgeScoreCategory[];
}

function slot(candidate: PledgeCandidate, coWinner: boolean): WinnerSlot {
  return {
    submissionId: candidate.submissionId,
    creatorId: candidate.creatorId,
    creatorName: candidate.creatorName,
    title: candidate.title,
    videoUrl: candidate.videoUrl,
    thumbnailUrl: candidate.thumbnailUrl ?? null,
    communityScore: candidate.communityScore,
    distinctVoterCount: candidate.distinctVoterCount,
    validRatingCount: candidate.validRatingCount,
    coWinner,
  };
}

/** Score, then distinct voters. Id is not a tie break. */
export function tiedLeaders(candidates: PledgeCandidate[]): PledgeCandidate[] {
  if (candidates.length === 0) return [];
  const sorted = [...candidates].sort((a, b) => {
    if (a.communityScore !== b.communityScore) return b.communityScore - a.communityScore;
    return b.distinctVoterCount - a.distinctVoterCount;
  });
  const top = sorted[0];
  if (!top) return [];
  return sorted.filter(
    (candidate) =>
      candidate.communityScore === top.communityScore &&
      candidate.distinctVoterCount === top.distinctVoterCount,
  );
}

export function assertPledgeFinalizable(contest: FinalizableContest, now: Date): void {
  if (contest.seriesSlug !== PLEDGE_SERIES_SLUG || !contest.cycleMonth) {
    throw new ConflictError('Only a Pledge monthly contest can be finalized');
  }
  if (
    contest.status !== ContestStatus.JUDGING &&
    contest.status !== ContestStatus.COMPLETED
  ) {
    throw new ConflictError('Voting must be closed before winners are certified');
  }
  if (!contest.votingClosesAt || contest.votingClosesAt.getTime() > now.getTime()) {
    throw new ConflictError('Voting must be closed before winners are certified');
  }
  if (contest.isWinnersFinalized && contest.rankingNeedsReview !== true) {
    throw new ConflictError(
      'Winners are already certified. Use correct-winner to revise them.',
    );
  }
}

/**
 * Eligible entries only. The cutoff is the configured winner count.
 * A tie that does not fit inside that count is left for the admin.
 * Entries below the voter threshold are not added to fill the count.
 */
export function selectConfiguredWinners(
  eligible: PledgeCandidate[],
  winnerCount: number,
  acceptTies: boolean,
): {
  winners: PledgeCandidate[];
  tiePending: PledgeCandidate[];
  shortfallExplanation: string | null;
} {
  const sorted = [...eligible].sort((a, b) => {
    if (a.communityScore !== b.communityScore) return b.communityScore - a.communityScore;
    return b.distinctVoterCount - a.distinctVoterCount;
  });
  const shortfallExplanation =
    sorted.length < winnerCount
      ? `Only ${sorted.length} eligible ${sorted.length === 1 ? 'entry' : 'entries'} met the voter threshold. Publishing ${sorted.length} ${sorted.length === 1 ? 'winner' : 'winners'}, fewer than the configured count of ${winnerCount}. Ineligible entries were not promoted.`
      : null;
  if (sorted.length === 0) {
    return { winners: [], tiePending: [], shortfallExplanation: null };
  }
  const take = Math.min(winnerCount, sorted.length);
  const selected = sorted.slice(0, take);
  const cutoff = selected[selected.length - 1];
  const next = sorted[take];
  const sameRank = (candidate: PledgeCandidate) =>
    cutoff !== undefined &&
    candidate.communityScore === cutoff.communityScore &&
    candidate.distinctVoterCount === cutoff.distinctVoterCount;
  if (next && sameRank(next)) {
    return {
      winners: [],
      tiePending: sorted.filter((candidate) => sameRank(candidate)),
      shortfallExplanation: null,
    };
  }
  const tiedInside = selected.filter((candidate) => sameRank(candidate));
  if (tiedInside.length > 1 && !acceptTies) {
    return { winners: [], tiePending: tiedInside, shortfallExplanation: null };
  }
  return { winners: selected, tiePending: [], shortfallExplanation };
}

export function buildWinnerSnapshot(input: {
  contest: FinalizableContest;
  candidates: PledgeCandidate[];
  adminId: string;
  now: Date;
  acceptTies: boolean;
}): { snapshot: WinnerSnapshot; tiePending: PledgeCandidate[] } {
  const overallEligible = input.candidates.filter(
    (candidate) => candidate.distinctVoterCount >= input.contest.minOverallVoters,
  );
  const configuredCount = input.contest.winnerCount;
  const ranked =
    typeof configuredCount === 'number' && configuredCount > 0
      ? selectConfiguredWinners(overallEligible, configuredCount, input.acceptTies)
      : null;
  const leaders = ranked ? ranked.tiePending : tiedLeaders(overallEligible);
  const tiePending = ranked
    ? ranked.tiePending
    : leaders.length > 1 && !input.acceptTies
      ? leaders
      : [];
  const overallWinners = ranked
    ? ranked.winners
    : leaders.length > 1 && !input.acceptTies
      ? []
      : leaders;
  const shortfallExplanation = ranked?.shortfallExplanation ?? null;
  const categoryNames = [
    ...new Set(
      input.candidates
        .map((candidate) => candidate.categoryName)
        .filter((name): name is string => Boolean(name)),
    ),
  ];
  const categories = categoryNames.map((categoryName) => {
    const eligible = input.candidates.filter(
      (candidate) =>
        candidate.categoryName === categoryName &&
        candidate.validRatingCount >= input.contest.minCategoryVoters,
    );
    const categoryLeaders = tiedLeaders(eligible);
    const blocked = categoryLeaders.length > 1 && !input.acceptTies;
    return {
      categoryName,
      result:
        !blocked && categoryLeaders.length > 0
          ? ('winners' as const)
          : ('no-eligible-winner' as const),
      message:
        categoryLeaders.length === 0
          ? 'No eligible winner this month'
          : blocked
            ? 'Tie requires admin certification'
            : null,
      winners: blocked
        ? []
        : categoryLeaders.map((candidate) => slot(candidate, categoryLeaders.length > 1)),
    };
  });

  const snapshot: WinnerSnapshot = {
    contestId: input.contest.id,
    seriesSlug: PLEDGE_SERIES_SLUG,
    cycleMonth: input.contest.cycleMonth ?? '',
    finalizedAt: input.now.toISOString(),
    finalizedById: input.adminId,
    certificationStatus: 'certified',
    published: false,
    ...(typeof configuredCount === 'number' && configuredCount > 0
      ? { configuredWinnerCount: configuredCount, shortfallExplanation }
      : {}),
    version: 1,
    thresholds: {
      overallVoters: input.contest.minOverallVoters,
      categoryRatings: input.contest.minCategoryVoters,
    },
    categoryNames:
      categoryNames.length > 0
        ? categoryNames
        : input.contest.categoryName
          ? [input.contest.categoryName]
          : [],
    overall: {
      result: overallWinners.length > 0 ? 'winners' : 'no-eligible-winner',
      message:
        overallWinners.length === 0
          ? 'No eligible winner this month'
          : shortfallExplanation,
      winners: overallWinners.map((candidate) =>
        slot(candidate, overallWinners.length > 1),
      ),
      tiedCandidates:
        leaders.length > 1 ? leaders.map((candidate) => slot(candidate, true)) : [],
    },
    categories,
    revisions: [],
  };
  const scoring = enabledCategories(input.contest.scoringCategories ?? []);
  if (scoring.length > 0) {
    snapshot.categoryNames = scoring.map((category) => category.name);
    snapshot.categories = scoring.map((category) => {
      const eligible = input.candidates.flatMap((candidate) => {
        const stats = candidate.categoryAverages?.[category.slug];
        if (
          !stats ||
          stats.average == null ||
          stats.count < input.contest.minCategoryVoters
        ) {
          return [];
        }
        return [
          {
            ...candidate,
            communityScore: stats.average,
            distinctVoterCount: stats.count,
            validRatingCount: stats.count,
          },
        ];
      });
      const categoryLeaders = tiedLeaders(eligible);
      const blocked = categoryLeaders.length > 1 && !input.acceptTies;
      return {
        categoryName: category.name,
        result:
          !blocked && categoryLeaders.length > 0
            ? ('winners' as const)
            : ('no-eligible-winner' as const),
        message:
          categoryLeaders.length === 0
            ? 'No eligible winner this month'
            : blocked
              ? 'Tie requires admin certification'
              : null,
        winners: blocked
          ? []
          : categoryLeaders.map((candidate) =>
              slot(candidate, categoryLeaders.length > 1),
            ),
      };
    });
  }
  return { snapshot, tiePending };
}

export function correctWinnerSnapshot(input: {
  current: WinnerSnapshot;
  adminId: string;
  now: Date;
  reason: string;
  overallSubmissionIds: string[];
}): WinnerSnapshot {
  const reason = input.reason.trim();
  if (!reason) throw new ValidationError('A correction reason is required');
  const pool =
    input.current.overall.tiedCandidates.length > 0
      ? input.current.overall.tiedCandidates
      : input.current.overall.winners;
  const poolIds = new Set(pool.map((candidate) => candidate.submissionId));
  if (input.overallSubmissionIds.length === 0) {
    throw new ValidationError('At least one certified submission is required');
  }
  for (const id of input.overallSubmissionIds) {
    if (!poolIds.has(id)) {
      throw new ValidationError(
        'Corrected winners must come from the certified candidate set',
      );
    }
  }
  const winners = pool
    .filter((candidate) => input.overallSubmissionIds.includes(candidate.submissionId))
    .map((candidate) => ({
      ...candidate,
      coWinner: input.overallSubmissionIds.length > 1,
    }));
  const previous = { ...input.current, revisions: [] };
  return {
    ...input.current,
    certificationStatus: 'corrected',
    version: input.current.version + 1,
    finalizedAt: input.now.toISOString(),
    finalizedById: input.adminId,
    overall: {
      ...input.current.overall,
      result: 'winners',
      message: null,
      winners,
    },
    revisions: [
      ...input.current.revisions,
      {
        version: input.current.version,
        at: input.now.toISOString(),
        adminId: input.adminId,
        reason,
        previous,
      },
    ],
  };
}

export function badgeForRank(rank: number): PledgeWinnerBadge | null {
  if (rank === 1) return 'gold';
  if (rank === 2) return 'silver';
  if (rank === 3) return 'bronze';
  return null;
}

/**
 * Admin order is the ranking. Community score is copied onto the slot and
 * is not used to sort or fill the list.
 */
export function manualWinnerSlots(input: {
  orderedIds: string[];
  candidates: PledgeCandidate[];
  winnerCount: number;
}): { winners: WinnerSlot[]; shortfallExplanation: string | null } {
  if (input.orderedIds.length === 0) {
    throw new ValidationError('No eligible nominated submissions selected');
  }
  if (input.orderedIds.length > input.winnerCount) {
    throw new ValidationError(`Select at most ${input.winnerCount} winners`);
  }
  if (new Set(input.orderedIds).size !== input.orderedIds.length) {
    throw new ValidationError('Each winner can be selected once');
  }
  const byId = new Map(
    input.candidates.map((candidate) => [candidate.submissionId, candidate]),
  );
  const winners = input.orderedIds.map((id, index) => {
    const candidate = byId.get(id);
    if (!candidate) {
      throw new ValidationError(
        'Selected videos must be approved entries for this month',
      );
    }
    const rank = index + 1;
    return { ...slot(candidate, false), rank, badge: badgeForRank(rank) };
  });
  const shortfallExplanation =
    winners.length < input.winnerCount
      ? `Admin selected ${winners.length} of ${input.winnerCount} configured winners.`
      : null;
  return { winners, shortfallExplanation };
}

export function readTeamMap(value: unknown): Record<string, TeamEvaluation> {
  if (!value || typeof value !== 'object') return {};
  const raw = (value as { teamEvaluations?: unknown }).teamEvaluations;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const map: Record<string, TeamEvaluation> = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Partial<TeamEvaluation>;
    map[id] = {
      score: typeof row.score === 'number' ? row.score : null,
      notes: typeof row.notes === 'string' ? row.notes : '',
      nominated: Boolean(row.nominated),
      updatedById: typeof row.updatedById === 'string' ? row.updatedById : '',
      updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : '',
    };
  }
  return map;
}

export function candidatesFromRatings(
  submissions: Array<Omit<PledgeCandidate, 'distinctVoterCount' | 'validRatingCount'>>,
  ratings: VoterRatingRow[],
): PledgeCandidate[] {
  return submissions.map((submission) => ({
    ...submission,
    distinctVoterCount: countDistinctVoters(ratings, submission.submissionId),
    validRatingCount: countValidRatings(ratings, submission.submissionId),
  }));
}

export function publicArchiveSnapshot(snapshot: WinnerSnapshot) {
  return {
    contestId: snapshot.contestId,
    seriesSlug: snapshot.seriesSlug,
    cycleMonth: snapshot.cycleMonth,
    finalizedAt: snapshot.finalizedAt,
    certificationStatus: snapshot.certificationStatus,
    version: snapshot.version,
    ...(snapshot.configuredWinnerCount != null
      ? {
          configuredWinnerCount: snapshot.configuredWinnerCount,
          shortfallExplanation: snapshot.shortfallExplanation ?? null,
        }
      : {}),
    thresholds: snapshot.thresholds,
    categoryNames: snapshot.categoryNames,
    overall: snapshot.overall,
    categories: snapshot.categories,
  };
}

function asSnapshot(value: unknown): WinnerSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const snapshot = value as WinnerSnapshot;
  if (!snapshot.cycleMonth || !snapshot.overall) return null;
  return snapshot;
}

type WinnerCorrectionTransaction = <T>(fn: (tx: unknown) => Promise<T>) => Promise<T>;

let runWinnerCorrection: WinnerCorrectionTransaction = (fn) => withMongoTransaction(fn);

/** Test seam. Pass null to restore the MongoDB transaction runner. */
export function setWinnerCorrectionTransaction(
  runner: WinnerCorrectionTransaction | null,
): void {
  runWinnerCorrection = runner ?? ((fn) => withMongoTransaction(fn));
}

export class PledgeFinalizationService {
  static async finalizeMonthlyWinners(
    contestId: string,
    adminId: string,
    acceptTies = false,
    now = new Date(),
  ): Promise<WinnerSnapshot> {
    const contest = await ContestRepository.findById(contestId);
    if (!contest) throw new NotFoundError('Contest not found');
    const finalizable: FinalizableContest = {
      id: contest.id,
      seriesSlug: contest.seriesSlug,
      cycleMonth: contest.cycleMonth,
      status: contest.status,
      votingClosesAt: contest.votingClosesAt,
      minOverallVoters: contest.minOverallVoters,
      minCategoryVoters: contest.minCategoryVoters,
      isWinnersFinalized: contest.isWinnersFinalized,
      winnersData: asSnapshot(contest.winnersData),
      winnerCount: contest.winnerCount,
      rankingNeedsReview: contest.rankingNeedsReview,
      categoryName: contest.category?.name ?? null,
      scoringCategories: parseStoredCategories(contest.scoringCategories),
    };
    assertPledgeFinalizable(finalizable, now);
    if (finalizable.winnerCount === null || finalizable.winnerCount === undefined) {
      throw new ValidationError('Missing monthly winner-count configuration');
    }
    if (finalizable.winnerCount < 1) {
      throw new ValidationError('Invalid winner-count configuration');
    }
    const submissions = await SubmissionRepository.listLeaderboardForContest(contestId);
    const ratings = await RatingRepository.listVoterRows(contestId);
    const scoring = enabledCategories(parseStoredCategories(contest.scoringCategories));
    const candidates = candidatesFromRatings(
      submissions.map((submission) => {
        const rows = ratings.filter(
          (row) => row.submissionId === submission.id && isCountableRating(row),
        );
        const maps = rows.map((row) => categoryScoreMap(row.categoryScores));
        return {
          submissionId: submission.id,
          creatorId: submission.creatorId,
          creatorName: submission.creator.name,
          title: submission.title,
          videoUrl: submission.videoUrl,
          thumbnailUrl: submission.thumbnailUrl,
          categoryName: submission.contest.category?.name ?? null,
          communityScore:
            arithmeticMean(rows.map((row) => row.rating)) ?? submission.communityScore,
          categoryAverages: Object.fromEntries(
            scoring.map((category) => [
              category.slug,
              categoryAverage(maps, category.slug),
            ]),
          ),
        };
      }),
      ratings,
    );
    const { snapshot, tiePending } = buildWinnerSnapshot({
      contest: finalizable,
      candidates,
      adminId,
      now,
      acceptTies,
    });
    if (tiePending.length > 0) {
      throw new ConflictError(
        'Tied eligible submissions require acceptTies before certification',
      );
    }
    await ContestRepository.certifyWinners(
      contestId,
      snapshot as unknown as Prisma.InputJsonValue,
      false,
    );
    return snapshot;
  }

  static async publishMonthlyWinners(contestId: string): Promise<WinnerSnapshot> {
    const contest = await ContestRepository.findById(contestId);
    if (!contest) throw new NotFoundError('Contest not found');
    if (contest.seriesSlug !== PLEDGE_SERIES_SLUG || !contest.cycleMonth) {
      throw new ConflictError('Only a Pledge monthly contest can be published');
    }
    if (contest.winnerCount === null || contest.winnerCount === undefined) {
      throw new ValidationError('Missing monthly winner-count configuration');
    }
    if (contest.winnerCount < 1) {
      throw new ValidationError('Invalid winner-count configuration');
    }
    const current = asSnapshot(contest.winnersData);
    if (!contest.isWinnersFinalized || !current) {
      throw new ConflictError('Finalize the month before publishing it');
    }
    if (contest.rankingNeedsReview) {
      throw new ConflictError(
        'Winner count changed after nominations. Review the ranking before publishing.',
      );
    }
    if (contest.status === ContestStatus.COMPLETED && current.published !== false) {
      throw new ConflictError('This month is already published');
    }
    const snapshot: WinnerSnapshot = { ...current, published: true };
    await ContestRepository.certifyWinners(
      contestId,
      snapshot as unknown as Prisma.InputJsonValue,
      true,
    );
    return snapshot;
  }

  static async selectMonthlyWinners(
    contestId: string,
    adminId: string,
    submissionIds: string[],
    now = new Date(),
  ): Promise<WinnerSnapshot> {
    const contest = await ContestRepository.findById(contestId);
    if (!contest) throw new NotFoundError('Contest not found');
    const finalizable: FinalizableContest = {
      id: contest.id,
      seriesSlug: contest.seriesSlug,
      cycleMonth: contest.cycleMonth,
      status: contest.status,
      votingClosesAt: contest.votingClosesAt,
      minOverallVoters: contest.minOverallVoters,
      minCategoryVoters: contest.minCategoryVoters,
      isWinnersFinalized: contest.isWinnersFinalized,
      winnersData: asSnapshot(contest.winnersData),
      winnerCount: contest.winnerCount,
      rankingNeedsReview: contest.rankingNeedsReview,
      categoryName: contest.category?.name ?? null,
      scoringCategories: parseStoredCategories(contest.scoringCategories),
    };
    if (finalizable.seriesSlug !== PLEDGE_SERIES_SLUG || !finalizable.cycleMonth) {
      throw new ConflictError('Only a Pledge monthly contest can be finalized');
    }
    if (
      finalizable.status !== ContestStatus.JUDGING &&
      finalizable.status !== ContestStatus.COMPLETED
    ) {
      throw new ConflictError('Voting must be closed before winners are certified');
    }
    if (
      !finalizable.votingClosesAt ||
      finalizable.votingClosesAt.getTime() > now.getTime()
    ) {
      throw new ConflictError('Voting must be closed before winners are certified');
    }
    const previous = asSnapshot(contest.winnersData);
    if (
      contest.status === ContestStatus.COMPLETED &&
      previous?.published !== false &&
      contest.rankingNeedsReview !== true
    ) {
      throw new ConflictError('Published winners cannot be reselected');
    }
    if (finalizable.winnerCount === null || finalizable.winnerCount === undefined) {
      throw new ValidationError('Missing monthly winner-count configuration');
    }
    if (finalizable.winnerCount < 1) {
      throw new ValidationError('Invalid winner-count configuration');
    }
    if (!submissionIds || submissionIds.length === 0) {
      throw new ValidationError('No eligible nominated submissions selected');
    }
    const rawSubmissions = await SubmissionRepository.listApprovedForContest(contestId);
    const submissions = rawSubmissions.filter((sub) => !sub.tags?.includes('replaced'));
    const ratings = await RatingRepository.listVoterRows(contestId);
    const candidates = candidatesFromRatings(
      submissions.map((submission) => ({
        submissionId: submission.id,
        creatorId: submission.creatorId,
        creatorName: submission.creator.name,
        title: submission.title,
        videoUrl: submission.videoUrl,
        thumbnailUrl: submission.thumbnailUrl,
        categoryName: submission.contest.category?.name ?? null,
        communityScore: submission.communityScore,
      })),
      ratings,
    );
    const team = readTeamMap(contest.winnersData);
    for (const id of submissionIds) {
      if (!team[id]?.nominated) {
        throw new ValidationError('Only nominated videos can be selected as winners');
      }
    }
    // Enforce at most one winning video per creator
    const chosenCandidates = candidates.filter((c) =>
      submissionIds.includes(c.submissionId),
    );
    const seenWinnerCreators = new Set<string>();
    for (const c of chosenCandidates) {
      if (seenWinnerCreators.has(c.creatorId)) {
        throw new ValidationError('Each creator can only have one winning entry');
      }
      seenWinnerCreators.add(c.creatorId);
    }
    const picked = manualWinnerSlots({
      orderedIds: submissionIds,
      candidates,
      winnerCount: finalizable.winnerCount,
    });
    const snapshot: WinnerSnapshot = {
      contestId: contest.id,
      seriesSlug: PLEDGE_SERIES_SLUG,
      cycleMonth: contest.cycleMonth ?? '',
      finalizedAt: now.toISOString(),
      finalizedById: adminId,
      certificationStatus: previous ? 'corrected' : 'certified',
      published: false,
      configuredWinnerCount: finalizable.winnerCount,
      shortfallExplanation: picked.shortfallExplanation,
      version: previous ? previous.version + 1 : 1,
      thresholds: {
        overallVoters: contest.minOverallVoters,
        categoryRatings: contest.minCategoryVoters,
      },
      categoryNames: enabledCategories(
        parseStoredCategories(contest.scoringCategories),
      ).map((category) => category.name),
      overall: {
        result: picked.winners.length > 0 ? 'winners' : 'no-eligible-winner',
        message: picked.shortfallExplanation,
        winners: picked.winners,
        tiedCandidates: [],
      },
      categories: [],
      revisions: previous
        ? [
            ...previous.revisions,
            {
              version: previous.version,
              at: now.toISOString(),
              adminId,
              reason: 'Manual winner selection',
              previous: { ...previous, revisions: [] },
            },
          ]
        : [],
      teamEvaluations: readTeamMap(contest.winnersData),
    };
    await ContestRepository.certifyWinners(
      contestId,
      snapshot as unknown as Prisma.InputJsonValue,
      false,
    );
    return snapshot;
  }

  static async reviewMonth(contestId: string) {
    const contest = await ContestRepository.findById(contestId);
    if (!contest || contest.seriesSlug !== PLEDGE_SERIES_SLUG || !contest.cycleMonth) {
      throw new NotFoundError('Pledge month not found');
    }
    const rawSubmissions = await SubmissionRepository.listApprovedForContest(contestId);
    const submissions = rawSubmissions.filter((sub) => !sub.tags?.includes('replaced'));
    const creatorCount = new Map<string, number>();
    for (const sub of submissions) {
      creatorCount.set(sub.creatorId, (creatorCount.get(sub.creatorId) ?? 0) + 1);
    }
    const ratings = await RatingRepository.listVoterRows(contestId);
    const candidates = candidatesFromRatings(
      submissions.map((submission) => ({
        submissionId: submission.id,
        creatorId: submission.creatorId,
        creatorName: submission.creator.name,
        title: submission.title,
        videoUrl: submission.videoUrl,
        thumbnailUrl: submission.thumbnailUrl,
        categoryName: submission.contest.category?.name ?? null,
        communityScore: submission.communityScore,
      })),
      ratings,
    );
    const team = readTeamMap(contest.winnersData);
    const snapshot = asSnapshot(contest.winnersData);
    const rankOf = new Map(
      (snapshot?.overall.winners ?? []).map((winner, index) => [
        winner.submissionId,
        winner.rank ?? index + 1,
      ]),
    );
    const submissionById = new Map(submissions.map((s) => [s.id, s]));

    const videos = await Promise.all(
      candidates.map(async (candidate) => {
        const selectedRank = rankOf.get(candidate.submissionId) ?? null;
        const evaluation = team[candidate.submissionId] ?? null;
        const sub = submissionById.get(candidate.submissionId);
        const media = sub
          ? await resolveSubmissionMedia(sub.objectKey, sub.videoUrl, sub.thumbnailUrl, {
              audience: 'restricted',
              expiresInSeconds: 3600,
            })
          : {
              videoUrl: candidate.videoUrl,
              thumbnailUrl: candidate.thumbnailUrl ?? null,
            };

        return {
          submissionId: candidate.submissionId,
          creatorId: candidate.creatorId,
          title: candidate.title,
          creatorName: candidate.creatorName,
          videoUrl: media.videoUrl,
          thumbnailUrl: media.thumbnailUrl,
          objectKey: sub?.objectKey ?? null,
          communityScore: candidate.communityScore,
          distinctVoterCount: candidate.distinctVoterCount,
          validRatingCount: candidate.validRatingCount,
          teamEvaluation: evaluation,
          isNominated: Boolean(evaluation?.nominated),
          isDuplicateCreator: (creatorCount.get(candidate.creatorId) ?? 0) > 1,
          selectedRank,
          badge: selectedRank ? badgeForRank(selectedRank) : null,
        };
      }),
    );

    return {
      id: contest.id,
      cycleMonth: contest.cycleMonth,
      status: contest.status,
      winnerCount: contest.winnerCount,
      isWinnersFinalized: contest.isWinnersFinalized,
      rankingNeedsReview: contest.rankingNeedsReview,
      published:
        contest.status === ContestStatus.COMPLETED && snapshot?.published !== false,
      videos,
    };
  }

  static async saveTeamEvaluation(
    contestId: string,
    adminId: string,
    input: {
      submissionId: string;
      score?: number | null;
      notes?: string;
      nominated?: boolean;
    },
  ): Promise<TeamEvaluation> {
    const contest = await ContestRepository.findById(contestId);
    if (!contest || contest.seriesSlug !== PLEDGE_SERIES_SLUG || !contest.cycleMonth) {
      throw new NotFoundError('Pledge month not found');
    }
    const snapshot = asSnapshot(contest.winnersData);
    if (contest.status === ContestStatus.COMPLETED && snapshot?.published !== false) {
      throw new ConflictError('Published Pledge results are closed');
    }
    const approved = await SubmissionRepository.listApprovedForContest(contestId);
    if (!approved.some((submission) => submission.id === input.submissionId)) {
      throw new ValidationError('Team notes are only for approved Pledge videos');
    }
    const currentTeam = readTeamMap(contest.winnersData);
    const existingEval = currentTeam[input.submissionId];
    const saved: TeamEvaluation = {
      score: input.score !== undefined ? input.score : (existingEval?.score ?? null),
      notes: input.notes !== undefined ? input.notes.trim() : (existingEval?.notes ?? ''),
      nominated:
        input.nominated !== undefined
          ? input.nominated
          : (existingEval?.nominated ?? false),
      updatedById: adminId,
      updatedAt: new Date().toISOString(),
    };
    const teamEvaluations = {
      ...currentTeam,
      [input.submissionId]: saved,
    };
    const next = snapshot ? { ...snapshot, teamEvaluations } : { teamEvaluations };
    await ContestRepository.replaceWinnerSnapshot(
      contestId,
      next as unknown as Prisma.InputJsonValue,
    );
    return saved;
  }

  static async correctWinner(
    contestId: string,
    adminId: string,
    reason: string,
    overallSubmissionIds: string[],
    now = new Date(),
  ): Promise<WinnerSnapshot> {
    return runWinnerCorrection(async (tx) => {
      const contest = await ContestRepository.lockById(contestId, tx);
      if (!contest) throw new NotFoundError('Contest not found');
      if (contest.seriesSlug !== PLEDGE_SERIES_SLUG) {
        throw new ConflictError('Only a Pledge monthly contest can be corrected');
      }
      const current = asSnapshot(contest.winnersData);
      if (!contest.isWinnersFinalized || !current) {
        throw new ConflictError('Winners must be certified before they can be corrected');
      }
      const next = correctWinnerSnapshot({
        current,
        adminId,
        now,
        reason,
        overallSubmissionIds,
      });
      await ContestRepository.replaceWinnerSnapshot(
        contestId,
        next as unknown as Prisma.InputJsonValue,
        tx,
      );
      await AuditLogRepository.create(
        {
          submissionId: null,
          actorId: adminId,
          action: 'CORRECT_WINNER',
          reason: reason.trim(),
          metadata: {
            contestId,
            previousVersion: current.version,
            correctedVersion: next.version,
            previous: current as unknown as Prisma.InputJsonValue,
            corrected: next as unknown as Prisma.InputJsonValue,
            at: now.toISOString(),
          },
        },
        tx,
      );
      return next;
    });
  }

  static async listPublicArchive(page: number, limit: number) {
    const rows = await ContestRepository.listCertifiedPledge();
    const items = rows.flatMap((row) => {
      const snapshot = asSnapshot(row.winnersData);
      if (!snapshot) return [];
      return [
        {
          contestId: row.id,
          cycleMonth: row.cycleMonth,
          winnersFinalizedAt:
            row.winnersFinalizedAt?.toISOString() ?? snapshot.finalizedAt,
          winners: publicArchiveSnapshot(snapshot),
        },
      ];
    });
    const start = (page - 1) * limit;
    return {
      items: items.slice(start, start + limit),
      pagination: {
        totalCount: items.length,
        totalPages: Math.max(1, Math.ceil(items.length / limit)),
        currentPage: page,
        limit,
        hasNextPage: start + limit < items.length,
        hasPrevPage: page > 1,
      },
    };
  }
}

export function pledgeLeaderboardPartition<
  T extends { id: string; communityScore: number; categoryName: string | null },
>(
  rows: T[],
  ratings: VoterRatingRow[],
  options: {
    categoryScoped: boolean;
    minOverallVoters: number;
    minCategoryVoters: number;
  },
) {
  const decorated = rows.map((row) => {
    const quorum = decideQuorum({
      distinctVoterCount: countDistinctVoters(ratings, row.id),
      validRatingCount: countValidRatings(ratings, row.id),
      requiredOverallVoters: options.minOverallVoters,
      requiredCategoryRatings: options.minCategoryVoters,
      categoryScoped: options.categoryScoped,
    });
    return { ...row, ...quorum };
  });
  const qualified = decorated.filter((row) => row.isQuorumQualified);
  const pending = decorated.filter((row) => !row.isQuorumQualified);
  return { qualified, pending };
}
