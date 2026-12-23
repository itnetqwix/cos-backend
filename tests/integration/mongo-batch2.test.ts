import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ContestStatus, SubmissionStatus } from '@prisma/client';
import { connectMongo, getMongoDb, closeMongo } from '../../src/config/mongodb.js';
import { AdminCreatorRepository } from '../../src/repositories/admin-creator.repository.js';
import { CategoryRepository } from '../../src/repositories/category.repository.js';
import { ContestRepository } from '../../src/repositories/contest.repository.js';
import { SubmissionRepository } from '../../src/repositories/submission.repository.js';
import { UserRepository } from '../../src/repositories/user.repository.js';
import { ConflictError } from '../../src/utils/response.js';

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Phase 6 Batch 2 against ripskis_staging', () => {
  const suffix = uniqueSuffix();
  const created = {
    users: [] as string[],
    categories: [] as string[],
    contests: [] as string[],
    submissions: [] as string[],
    locks: [] as string[],
  };

  before(async () => {
    process.env.NODE_ENV = 'test';
    await connectMongo();
  });

  after(async () => {
    const db = await getMongoDb();
    if (created.submissions.length > 0) {
      await db
        .collection('submissions')
        .deleteMany({ _id: { $in: created.submissions } });
    }
    if (created.contests.length > 0) {
      await db.collection('contests').deleteMany({ _id: { $in: created.contests } });
    }
    if (created.categories.length > 0) {
      await db.collection('categories').deleteMany({ _id: { $in: created.categories } });
    }
    if (created.users.length > 0) {
      await db.collection('users').deleteMany({ _id: { $in: created.users } });
      await db.collection('creator_activity_logs').deleteMany({
        creatorId: { $in: created.users },
      });
    }
    if (created.locks.length > 0) {
      await db.collection('submission_locks').deleteMany({ _id: { $in: created.locks } });
    }
    const leftovers = {
      users: await db
        .collection('users')
        .countDocuments({ email: { $regex: `^batch2-${suffix}` } }),
      categories: await db
        .collection('categories')
        .countDocuments({ slug: { $regex: `^batch2-${suffix}` } }),
      contests: await db
        .collection('contests')
        .countDocuments({ title: { $regex: `^batch2-${suffix}` } }),
      submissions: await db.collection('submissions').countDocuments({
        objectKey: { $regex: `batch2-${suffix}` },
      }),
    };
    assert.deepEqual(leftovers, { users: 0, categories: 0, contests: 0, submissions: 0 });
    await closeMongo();
  });

  it('aggregates admin creator stats and distinct contest participants', async () => {
    const creator = await UserRepository.createCreator({
      email: `batch2-${suffix}-a@contestos.test`,
      passwordHash: 'hash',
      name: 'Batch Two Creator',
    });
    created.users.push(creator.id);

    const category = await CategoryRepository.create({
      name: `batch2-${suffix} cats`,
      slug: `batch2-${suffix}-cats`,
    });
    created.categories.push(category.id);

    const contest = await ContestRepository.create({
      categoryId: category.id,
      title: `batch2-${suffix} contest`,
      description: 'stats',
      tagline: null,
      bannerUrl: null,
      bannerObjectKey: null,
      thumbnailUrl: null,
      timezone: 'Asia/Kolkata',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-10T00:00:00.000Z'),
      votingClosesAt: new Date('2026-12-12T00:00:00.000Z'),
      prizeSummary: null,
      rules: ['one'],
      autoAdvanceDelayMs: 1800,
    });
    created.contests.push(contest.id);
    assert.equal(contest.timezone, 'Asia/Kolkata');
    assert.deepEqual(contest.rules, ['one']);

    const first = await SubmissionRepository.create({
      contestId: contest.id,
      creatorId: creator.id,
      title: 'first',
      description: null,
      videoUrl: 'https://example.test/a.mp4',
      objectKey: `videos/batch2-${suffix}/a.mp4`,
      thumbnailUrl: null,
      durationSeconds: 12,
      tags: ['cats'],
      categoryId: category.id,
    });
    const second = await SubmissionRepository.create({
      contestId: contest.id,
      creatorId: creator.id,
      title: 'second',
      description: null,
      videoUrl: 'https://example.test/b.mp4',
      objectKey: `videos/batch2-${suffix}/b.mp4`,
      thumbnailUrl: 'https://example.test/b.jpg',
      durationSeconds: 8,
      tags: ['cats'],
      categoryId: category.id,
    });
    created.submissions.push(first.id, second.id);

    const participants = await AdminCreatorRepository.countContestParticipants(
      contest.id,
    );
    assert.equal(participants, 1);
    const stats = await AdminCreatorRepository.creatorStats(creator.id);
    assert.equal(stats.contestCount, 1);
    assert.ok(
      stats.byStatus.some((row) => row.status === SubmissionStatus.PENDING_REVIEW),
    );
  });

  it('creates, updates, and lists categories and contests', async () => {
    const category = await CategoryRepository.create({
      name: `batch2-${suffix} dogs`,
      slug: `batch2-${suffix}-dogs`,
      description: 'dogs',
    });
    created.categories.push(category.id);
    const found = await CategoryRepository.findByNameInsensitive(`BATCH2-${suffix} DOGS`);
    assert.equal(found?.id, category.id);

    const updated = await CategoryRepository.update(category.id, {
      description: 'updated',
    });
    assert.equal(updated.description, 'updated');

    const contest = await ContestRepository.create({
      categoryId: category.id,
      title: `batch2-${suffix} dogs contest`,
      description: 'crud',
      tagline: null,
      bannerUrl: null,
      bannerObjectKey: 'banners/batch2.webp',
      thumbnailUrl: null,
      timezone: 'Asia/Kolkata',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-08T00:00:00.000Z'),
      votingClosesAt: null,
      prizeSummary: 'prize',
      rules: null,
      autoAdvanceDelayMs: 1800,
    });
    created.contests.push(contest.id);
    const listed = await ContestRepository.list({ categorySlug: category.slug });
    assert.ok(listed.some((row) => row.id === contest.id));
    const patched = await ContestRepository.update(contest.id, {
      title: `batch2-${suffix} dogs contest`,
    });
    assert.equal(patched.bannerObjectKey, 'banners/batch2.webp');
    assert.equal(patched.status, ContestStatus.DRAFT);
  });

  it('rejects a second recurring template with the same series slug', async () => {
    const seriesSlug = `batch2-${suffix}`.slice(0, 40);
    const now = new Date();
    const base = {
      title: `batch2-${suffix} series`,
      description: 'template',
      status: ContestStatus.DRAFT,
      timezone: 'UTC',
      startDate: now,
      endDate: now,
      votingClosesAt: null,
      seriesSlug,
      cycleMonth: null,
      isRecurringMonthly: true,
      minOverallVoters: 10,
      minCategoryVoters: 5,
      autoAdvanceDelayMs: 1800,
      categoryId: null,
      scoringCategories: null,
      combinedScoreEnabled: false,
      tagline: null,
      bannerUrl: null,
      bannerObjectKey: null,
      thumbnailUrl: null,
      prizeSummary: null,
      rules: null,
      configFrozenAt: null,
      winnerCount: null,
      maxVideoSizeMb: null,
      maxVideoDurationSeconds: null,
      allowedVideoFormats: null,
      rankingNeedsReview: false,
      isWinnersFinalized: false,
      winnersFinalizedAt: null,
      winnersData: null,
      createdAt: now,
      updatedAt: now,
    };
    const firstId = crypto.randomUUID();
    const secondId = crypto.randomUUID();
    created.contests.push(firstId, secondId);
    await ContestRepository.insertRaw({ ...base, _id: firstId });
    await assert.rejects(
      () => ContestRepository.insertRaw({ ...base, _id: secondId }),
      (error: unknown) => error instanceof ConflictError,
    );
  });

  it('allows only one concurrent pledge submission and preserves S3 keys after soft delete', async () => {
    const creator = await UserRepository.createCreator({
      email: `batch2-${suffix}-b@contestos.test`,
      passwordHash: 'hash',
      name: 'Batch Two Pledge',
    });
    created.users.push(creator.id);
    const contest = await ContestRepository.create({
      categoryId: null,
      title: `batch2-${suffix} pledge`,
      description: 'pledge',
      tagline: null,
      bannerUrl: null,
      bannerObjectKey: null,
      thumbnailUrl: null,
      timezone: 'UTC',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-31T00:00:00.000Z'),
      votingClosesAt: null,
      prizeSummary: null,
      rules: null,
      autoAdvanceDelayMs: 1800,
    });
    created.contests.push(contest.id);
    created.locks.push(`${contest.id}:${creator.id}`);

    const payload = {
      contestId: contest.id,
      creatorId: creator.id,
      title: 'pledge entry',
      description: null,
      videoUrl: 'https://example.test/pledge.mp4',
      thumbnailUrl: 'https://example.test/pledge.jpg',
      durationSeconds: 20,
      tags: ['pledge'],
    };
    const results = await Promise.allSettled([
      SubmissionRepository.create(
        { ...payload, objectKey: `videos/batch2-${suffix}/pledge-a.mp4` },
        { onePledgeEntry: true },
      ),
      SubmissionRepository.create(
        { ...payload, objectKey: `videos/batch2-${suffix}/pledge-b.mp4` },
        { onePledgeEntry: true },
      ),
    ]);
    const fulfilled = results.filter((row) => row.status === 'fulfilled');
    const rejected = results.filter((row) => row.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const createdSubmission = (
      fulfilled[0] as PromiseFulfilledResult<
        Awaited<ReturnType<typeof SubmissionRepository.create>>
      >
    ).value;
    created.submissions.push(createdSubmission.id);
    assert.match(
      createdSubmission.objectKey,
      new RegExp(`videos/batch2-${suffix}/pledge-[ab]\\.mp4`),
    );

    const stored = await SubmissionRepository.findByObjectKey(
      createdSubmission.objectKey,
    );
    assert.equal(stored?.objectKey, createdSubmission.objectKey);
    assert.equal(stored?.videoUrl, 'https://example.test/pledge.mp4');
    assert.equal(stored?.thumbnailUrl, 'https://example.test/pledge.jpg');

    const deleted = await SubmissionRepository.softDeleteOwned(
      createdSubmission.id,
      creator.id,
    );
    assert.ok(deleted?.deletedAt);
    const hidden = await SubmissionRepository.listByCreatorId(creator.id);
    assert.equal(hidden.length, 0);
    const kept = await SubmissionRepository.findById(createdSubmission.id);
    assert.equal(kept?.objectKey, createdSubmission.objectKey);
    assert.ok(kept?.deletedAt);
  });
});
