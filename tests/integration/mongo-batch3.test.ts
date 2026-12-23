import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  AccountStatus,
  AuditAction,
  ContestStatus,
  Role,
  SubmissionStatus,
  TesterStatus,
} from '@prisma/client';
import { connectMongo, getMongoDb, closeMongo } from '../../src/config/mongodb.js';
import { AuditLogRepository } from '../../src/repositories/audit-log.repository.js';
import { ContestRepository } from '../../src/repositories/contest.repository.js';
import {
  COUNTER_ID,
  getCounterStore,
} from '../../src/repositories/counter.repository.js';
import { RatingRepository } from '../../src/repositories/rating.repository.js';
import { SubmissionRepository } from '../../src/repositories/submission.repository.js';
import { UserRepository } from '../../src/repositories/user.repository.js';
import { defaultCounterRecord } from '../../src/services/counter-clock.js';
import { JudgingService } from '../../src/services/judging.service.js';
import { LeaderboardService } from '../../src/services/leaderboard.service.js';
import { ModerationService } from '../../src/services/moderation.service.js';
import { PledgeFinalizationService } from '../../src/services/pledge-finalization.service.js';
import { ConflictError } from '../../src/utils/response.js';
import type { MongoDoc } from '../../src/utils/mongo-doc.js';

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Phase 6 Batch 3 against ripskis_staging', { concurrency: false }, () => {
  const suffix = uniqueSuffix();
  const created = {
    users: [] as string[],
    contests: [] as string[],
    submissions: [] as string[],
    ratings: [] as string[],
    audits: [] as string[],
    comments: [] as string[],
  };
  let counterSnapshot: MongoDoc | null = null;
  let counterAuditIds: string[] = [];

  before(async () => {
    process.env.NODE_ENV = 'test';
    await connectMongo();
    const db = await getMongoDb();
    counterSnapshot = await db.collection<MongoDoc>('ripskis_counter').findOne({
      _id: COUNTER_ID,
    });
    counterAuditIds = (
      await db.collection<MongoDoc>('ripskis_counter_audits').find({}).toArray()
    ).map((row) => String(row._id));
  });

  after(async () => {
    const db = await getMongoDb();
    try {
      if (created.submissions.length > 0) {
        await db.collection('ratings').deleteMany({
          submissionId: { $in: created.submissions },
        });
        await db.collection('comments').deleteMany({
          submissionId: { $in: created.submissions },
        });
        await db
          .collection('submissions')
          .deleteMany({ _id: { $in: created.submissions } });
      }
      await db.collection('users').deleteMany({
        email: { $regex: `^batch3-${suffix}` },
      });
      await db.collection('contests').deleteMany({
        title: { $regex: `^batch3-${suffix}` },
      });
      await db.collection('submissions').deleteMany({
        objectKey: { $regex: `batch3-${suffix}` },
      });
      if (created.users.length > 0) {
        await db.collection('audit_logs').deleteMany({
          actorId: { $in: created.users },
        });
        await db.collection('creator_activity_logs').deleteMany({
          creatorId: { $in: created.users },
        });
      }
      if (counterSnapshot) {
        await db
          .collection<MongoDoc>('ripskis_counter')
          .replaceOne({ _id: COUNTER_ID }, counterSnapshot, { upsert: true });
      } else {
        await db.collection('ripskis_counter').deleteOne({ _id: COUNTER_ID });
      }
      if (counterAuditIds.length > 0) {
        await db.collection('ripskis_counter_audits').deleteMany({
          _id: { $nin: counterAuditIds },
        });
      } else {
        await db.collection('ripskis_counter_audits').deleteMany({
          'after.title': `batch3-${suffix}`,
        });
      }
      const leftovers = {
        users: await db.collection('users').countDocuments({
          email: { $regex: `^batch3-${suffix}` },
        }),
        contests: await db.collection('contests').countDocuments({
          title: { $regex: `^batch3-${suffix}` },
        }),
        submissions: await db.collection('submissions').countDocuments({
          objectKey: { $regex: `batch3-${suffix}` },
        }),
      };
      assert.deepEqual(leftovers, { users: 0, contests: 0, submissions: 0 });
    } finally {
      await closeMongo();
    }
  });

  async function seedAdmin() {
    const now = new Date();
    const id = randomUUID();
    await (await getMongoDb()).collection<MongoDoc>('users').insertOne({
      _id: id,
      email: `batch3-${suffix}-admin-${id.slice(0, 8)}@contestos.test`,
      passwordHash: 'hash',
      name: 'Batch Three Admin',
      role: Role.ADMIN,
      accountStatus: AccountStatus.ACTIVE,
      testerStatus: TesterStatus.NOT_VERIFIED,
      testerBio: null,
      reviewApprovalEnabled: false,
      avatarObjectKey: null,
      emailVerifiedAt: now,
      pledgeIntroSeenAt: null,
      pledgeIntroVersion: null,
      createdAt: now,
      updatedAt: now,
    });
    created.users.push(id);
    return id;
  }

  it('moderates inside a transaction and writes an audit log', async () => {
    const adminId = await seedAdmin();
    const creator = await UserRepository.createCreator({
      email: `batch3-${suffix}-mod@contestos.test`,
      passwordHash: 'hash',
      name: 'Batch Three Creator',
    });
    created.users.push(creator.id);
    const contest = await ContestRepository.create({
      categoryId: null,
      title: `batch3-${suffix} moderation`,
      description: 'moderation',
      tagline: null,
      bannerUrl: null,
      bannerObjectKey: null,
      thumbnailUrl: null,
      timezone: 'Asia/Kolkata',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-10T00:00:00.000Z'),
      votingClosesAt: null,
      prizeSummary: null,
      rules: null,
      autoAdvanceDelayMs: 1800,
    });
    created.contests.push(contest.id);
    await ContestRepository.update(contest.id, { status: ContestStatus.ACTIVE });
    const submission = await SubmissionRepository.create({
      contestId: contest.id,
      creatorId: creator.id,
      title: 'pending',
      description: null,
      videoUrl: 'https://example.test/mod.mp4',
      objectKey: `videos/batch3-${suffix}/mod.mp4`,
      thumbnailUrl: null,
      durationSeconds: 10,
      tags: [],
    });
    created.submissions.push(submission.id);

    const decision = await ModerationService.approve(
      { id: adminId, role: Role.ADMIN },
      submission.id,
    );
    created.audits.push(decision.audit.id);
    assert.equal(decision.submission.status, SubmissionStatus.APPROVED);
    const audits = await AuditLogRepository.list({ contestId: contest.id });
    assert.ok(audits.some((row) => row.id === decision.audit.id));
    assert.equal(decision.audit.action, AuditAction.APPROVE);
  });

  it('keeps communityScore accurate under concurrent votes and rejects duplicates', async () => {
    const creator = await UserRepository.createCreator({
      email: `batch3-${suffix}-rate@contestos.test`,
      passwordHash: 'hash',
      name: 'Batch Three Rater',
    });
    const voterA = await UserRepository.createCreator({
      email: `batch3-${suffix}-va@contestos.test`,
      passwordHash: 'hash',
      name: 'Voter A',
    });
    const voterB = await UserRepository.createCreator({
      email: `batch3-${suffix}-vb@contestos.test`,
      passwordHash: 'hash',
      name: 'Voter B',
    });
    created.users.push(creator.id, voterA.id, voterB.id);
    const contest = await ContestRepository.create({
      categoryId: null,
      title: `batch3-${suffix} ratings`,
      description: 'ratings',
      tagline: null,
      bannerUrl: null,
      bannerObjectKey: null,
      thumbnailUrl: null,
      timezone: 'Asia/Kolkata',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-20T00:00:00.000Z'),
      votingClosesAt: null,
      prizeSummary: null,
      rules: null,
      autoAdvanceDelayMs: 1800,
    });
    created.contests.push(contest.id);
    await ContestRepository.update(contest.id, { status: ContestStatus.ACTIVE });
    const submission = await SubmissionRepository.create({
      contestId: contest.id,
      creatorId: creator.id,
      title: 'rate me',
      description: null,
      videoUrl: 'https://example.test/rate.mp4',
      objectKey: `videos/batch3-${suffix}/rate.mp4`,
      thumbnailUrl: null,
      durationSeconds: 11,
      tags: [],
    });
    created.submissions.push(submission.id);
    await SubmissionRepository.applyDecision(submission.id, {
      status: SubmissionStatus.APPROVED,
      rejectionReason: null,
      moderatedById: voterA.id,
      moderatedAt: new Date(),
    });

    const results = await Promise.allSettled([
      JudgingService.rateSubmission({
        contestId: contest.id,
        videoId: submission.id,
        rating: 8,
        voter: null,
        guestVoterId: `guest-a-${suffix}`,
        voterFingerprint: null,
        voterIpHash: 'ip-a',
      }),
      JudgingService.rateSubmission({
        contestId: contest.id,
        videoId: submission.id,
        rating: 6,
        voter: null,
        guestVoterId: `guest-b-${suffix}`,
        voterFingerprint: null,
        voterIpHash: 'ip-b',
      }),
    ]);
    assert.equal(results.filter((row) => row.status === 'fulfilled').length, 2);
    const stored = await SubmissionRepository.findById(submission.id);
    assert.equal(stored?.totalVotes, 2);
    assert.equal(stored?.communityScore, 7);

    await assert.rejects(
      () =>
        RatingRepository.insert({
          submissionId: submission.id,
          userId: null,
          guestVoterId: `guest-a-${suffix}`,
          voterFingerprint: null,
          voterIpHash: 'ip-a',
          rating: 9,
        }),
      (error: unknown) => error instanceof ConflictError,
    );
    const ratings = await RatingRepository.listForSubmission(submission.id, 0, 10);
    created.ratings.push(...ratings.rows.map((row) => row.id));
    assert.equal(ratings.total, 2);
  });

  it('aggregates the leaderboard from approved submissions', async () => {
    const rated = await (
      await getMongoDb()
    )
      .collection('contests')
      .findOne({ title: `batch3-${suffix} ratings` });
    assert.ok(rated);
    const board = await LeaderboardService.getContestLeaderboard(String(rated._id));
    assert.ok(board.items.length >= 1);
    assert.equal(board.items[0]?.communityScore, 7);
  });

  it('finalizes a Pledge month and stores winnersData', async () => {
    const creator = await UserRepository.createCreator({
      email: `batch3-${suffix}-pledge@contestos.test`,
      passwordHash: 'hash',
      name: 'Pledge Creator',
    });
    const adminId = await seedAdmin();
    created.users.push(creator.id);
    const contestId = randomUUID();
    const now = new Date();
    await ContestRepository.insertRaw({
      _id: contestId,
      categoryId: null,
      title: `batch3-${suffix} pledge`,
      description: 'pledge',
      tagline: null,
      bannerUrl: null,
      bannerObjectKey: null,
      thumbnailUrl: null,
      status: ContestStatus.JUDGING,
      timezone: 'UTC',
      startDate: new Date('2026-11-01T00:00:00.000Z'),
      endDate: new Date('2026-11-30T00:00:00.000Z'),
      votingClosesAt: new Date('2026-12-01T00:00:00.000Z'),
      seriesSlug: 'pledge',
      cycleMonth: `batch3-${suffix}`,
      isRecurringMonthly: true,
      minOverallVoters: 1,
      minCategoryVoters: 1,
      configFrozenAt: now,
      isWinnersFinalized: false,
      winnersFinalizedAt: null,
      winnersData: null,
      scoringCategories: null,
      combinedScoreEnabled: false,
      winnerCount: 1,
      maxVideoSizeMb: 50,
      maxVideoDurationSeconds: 60,
      allowedVideoFormats: ['video/mp4'],
      rankingNeedsReview: false,
      prizeSummary: null,
      rules: null,
      autoAdvanceDelayMs: 1800,
      createdAt: now,
      updatedAt: now,
    });
    created.contests.push(contestId);
    const submission = await SubmissionRepository.create(
      {
        contestId,
        creatorId: creator.id,
        title: 'pledge winner',
        description: null,
        videoUrl: 'https://example.test/pledge.mp4',
        objectKey: `videos/batch3-${suffix}/pledge.mp4`,
        thumbnailUrl: null,
        durationSeconds: 15,
        tags: [],
        domain: 'PLEDGE' as never,
      },
      { onePledgeEntry: true },
    );
    created.submissions.push(submission.id);
    await SubmissionRepository.applyDecision(submission.id, {
      status: SubmissionStatus.APPROVED,
      rejectionReason: null,
      moderatedById: adminId,
      moderatedAt: new Date(),
    });
    const voter = await UserRepository.createCreator({
      email: `batch3-${suffix}-pv@contestos.test`,
      passwordHash: 'hash',
      name: 'Pledge Voter',
    });
    created.users.push(voter.id);
    await RatingRepository.insert({
      submissionId: submission.id,
      userId: voter.id,
      guestVoterId: null,
      voterFingerprint: null,
      voterIpHash: 'pledge-ip',
      rating: 9,
    });
    await RatingRepository.writeScore(submission.id, 9, 1);

    const snapshot = await PledgeFinalizationService.finalizeMonthlyWinners(
      contestId,
      adminId,
      true,
      new Date('2026-12-02T00:00:00.000Z'),
    );
    assert.equal(snapshot.cycleMonth, `batch3-${suffix}`);
    const certified = await ContestRepository.findById(contestId);
    assert.equal(certified?.isWinnersFinalized, true);
    assert.ok(certified?.winnersData);
  });

  it('updates the singleton Ripskis counter atomically', async () => {
    const store = getCounterStore();
    const now = new Date();
    const createdRecord = await store.createIfMissing(defaultCounterRecord(now));
    assert.equal(typeof createdRecord.startingEstimate, 'string');
    const saved = await store.save(
      {
        ...createdRecord,
        title: `batch3-${suffix}`,
        remainderMicros: 12,
      },
      {
        actorId: created.users[0] ?? randomUUID(),
        createdAt: now,
        before: { title: createdRecord.title },
        after: { title: `batch3-${suffix}` },
      },
    );
    assert.equal(saved.title, `batch3-${suffix}`);
    const loaded = await store.load();
    assert.equal(loaded?.title, `batch3-${suffix}`);
    const audits = await store.listAudits(5);
    assert.ok(audits.length >= 1);
  });
});
