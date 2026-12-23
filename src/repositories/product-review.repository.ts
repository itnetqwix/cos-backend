import { Prisma, ReviewStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { VIDEO_CONSTRAINTS } from '../config/constants.js';
import type { ClientSession } from 'mongodb';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import {
  parseReviewObjectKey,
  thumbnailKeyForReview,
} from '../services/storage.service.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/response.js';
import type { FrozenCategoryWeight } from '../services/review-score.service.js';

/**
 * Product review persistence (M02-P01-T03).
 *
 * Revisions are insert-only. `publishedRevisionId` is not moved here.
 * ponytail: discovery filters run in memory after the public-status query.
 * Push snapshot predicates into SQL if the published set needs paging.
 */

const PUBLIC_DISCOVERY_STATUSES: ReviewStatus[] = [
  ReviewStatus.PUBLISHED,
  ReviewStatus.SUBMITTED,
  ReviewStatus.CHANGES_REQUESTED,
  ReviewStatus.APPROVED,
];

const DRAFT_STATUSES: ReviewStatus[] = [
  ReviewStatus.DRAFT,
  ReviewStatus.CHANGES_REQUESTED,
];

export interface ReviewScoreRow {
  id: string;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  score: number;
  weightApplied: number;
}

export interface ProductSnapshot {
  productId: string;
  name: string;
  brandName: string;
  productTypeId: string;
  productTypeName: string;
  productTypeSlug: string;
  imageUrl?: string | null;
  strain?: string | null;
}

export interface ScoreSnapshotEntry {
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  score: number;
  weightApplied: number;
}

export interface RevisionRow {
  id: string;
  reviewId: string;
  version: number;
  productId: string;
  overallScore: number;
  scoresSnapshot: ScoreSnapshotEntry[];
  weightsSnapshot: FrozenCategoryWeight[];
  productSnapshot: ProductSnapshot;
  videoObjectKey: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  reviewNotes: string | null;
  changeRequestNotes: string | null;
  dispensaryName: string | null;
  dispensaryAddress: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  changedById: string;
  changeReason: string | null;
  createdAt: Date;
}

export interface ReviewRow {
  id: string;
  productId: string;
  testerId: string;
  status: ReviewStatus;
  dispensaryName: string | null;
  dispensaryAddress: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  videoUrl: string;
  videoObjectKey: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  overallScore: number;
  weightsSnapshot: FrozenCategoryWeight[];
  reviewNotes: string | null;
  changeRequestNotes: string | null;
  rejectionReason: string | null;
  createdByAdminId: string | null;
  approvedById: string | null;
  approvedAt: Date | null;
  publishedAt: Date | null;
  publishedRevisionId: string | null;
  deletedAt: Date | null;
  deletedById: string | null;
  createdAt: Date;
  updatedAt: Date;
  categoryScores: ReviewScoreRow[];
  product: ProductSnapshot;
  publishedRevision: RevisionRow | null;
  tester?: {
    id: string;
    name: string;
    testerBio?: string | null;
    avatarObjectKey?: string | null;
  };
}

export interface ActiveReviewCategory {
  id: string;
  name: string;
  slug: string;
  defaultWeight: number;
  isActive: boolean;
  sortOrder: number;
}

export interface CreateDraftInput {
  productId: string;
  testerId: string;
  createdByAdminId?: string | null;
  videoUrl: string;
  videoObjectKey: string;
  thumbnailUrl?: string | null;
  durationSeconds: number;
  dispensaryName?: string | null;
  dispensaryAddress?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  reviewNotes?: string | null;
}

export interface DraftPatch {
  productId?: string;
  dispensaryName?: string | null;
  dispensaryAddress?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  videoUrl?: string;
  videoObjectKey?: string;
  thumbnailUrl?: string | null;
  durationSeconds?: number;
  reviewNotes?: string | null;
  categoryScores?: Array<{ categoryId: string; score: number; weightApplied: number }>;
}

export interface ReviewCurrent {
  status: ReviewStatus;
  updatedAt: Date;
}

export interface ReviewWrite {
  productId?: string;
  status?: ReviewStatus;
  dispensaryName?: string | null;
  dispensaryAddress?: string | null;
  createdByAdminId?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  videoUrl?: string;
  videoObjectKey?: string;
  thumbnailUrl?: string | null;
  durationSeconds?: number;
  overallScore?: number;
  weightsSnapshot?: FrozenCategoryWeight[];
  reviewNotes?: string | null;
  changeRequestNotes?: string | null;
  rejectionReason?: string | null;
  approvedById?: string | null;
  approvedAt?: Date | null;
  publishedAt?: Date | null;
  publishedRevisionId?: string | null;
}

export interface PublishedReviewFilters {
  productId?: string;
  productTypeId?: string;
  /** Strain is not a Product or ProductReview column. */
  categoryId?: string;
  testerId?: string;
  city?: string;
  state?: string;
  country?: string;
  dispensaryName?: string;
  minOverallScore?: number;
  maxOverallScore?: number;
  publishedFrom?: Date;
  publishedTo?: Date;
}

export interface PublishedReviewRecord {
  reviewId: string;
  publishedRevisionId: string;
  testerId: string;
  status: ReviewStatus;
  publishedAt: Date | null;
  version: number;
  productId: string;
  productSnapshot: ProductSnapshot;
  overallScore: number;
  scoresSnapshot: ScoreSnapshotEntry[];
  weightsSnapshot: FrozenCategoryWeight[];
  videoObjectKey: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  reviewNotes: string | null;
  dispensaryName: string | null;
  dispensaryAddress: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  tester?: {
    id: string;
    name: string;
    testerBio?: string | null;
    avatarUrl?: string | null;
    avatarObjectKey?: string | null;
  };
}

export interface RevisionMeta {
  changedById?: string;
  changeReason?: string | null;
}

export interface PublicReviewQuery {
  skip: number;
  take: number;
  sort?: 'score' | 'publishedAt' | 'newest' | 'highest_rated' | 'lowest_rated';
  search?: string;
  brandName?: string;
  productId?: string;
  productTypeId?: string;
  categoryId?: string;
  testerId?: string;
  city?: string;
  state?: string;
  country?: string;
  dispensaryName?: string;
  minOverallScore?: number;
  maxOverallScore?: number;
  publishedFrom?: Date;
  publishedTo?: Date;
}

export interface ReviewPage<T> {
  total: number;
  rows: T[];
}

export interface QueuedReview extends ReviewRow {
  tester: { id: string; name: string };
}

export interface AdminReviewQuery {
  skip: number;
  take: number;
  status?: ReviewStatus;
  productId?: string;
  productTypeId?: string;
  testerId?: string;
  search?: string;
  city?: string;
  state?: string;
  country?: string;
  dispensaryName?: string;
  fromDate?: Date;
  toDate?: Date;
}

export interface AdminReviewRecord extends ReviewRow {
  tester: { id: string; name: string; email?: string };
}

export interface ReviewDb {
  createReview(data: CreateDraftInput & { country: string }): Promise<ReviewRow>;
  findReview(id: string): Promise<ReviewRow | null>;
  listByTester(testerId: string): Promise<ReviewRow[]>;
  listMinePage(
    testerId: string,
    skip: number,
    take: number,
    status?: ReviewStatus,
  ): Promise<ReviewPage<ReviewRow>>;
  listPublicPage(query: PublicReviewQuery): Promise<ReviewPage<PublishedReviewRecord>>;
  listQueuePage(query: PublicReviewQuery): Promise<ReviewPage<QueuedReview>>;
  listAdminReviewsPage(query: AdminReviewQuery): Promise<ReviewPage<AdminReviewRecord>>;
  listReviews(): Promise<ReviewRow[]>;
  updateReview(id: string, data: ReviewWrite): Promise<ReviewRow>;
  updateIfCurrent(
    id: string,
    expected: ReviewCurrent,
    data: ReviewWrite,
  ): Promise<number>;
  replaceScores(
    reviewId: string,
    scores: Array<{ categoryId: string; score: number; weightApplied: number }>,
  ): Promise<void>;
  listActiveCategories(): Promise<ActiveReviewCategory[]>;
  findProduct(id: string): Promise<ProductSnapshot | null>;
  maxRevisionVersion(reviewId: string): Promise<number>;
  insertRevision(
    data: Omit<RevisionRow, 'id' | 'createdAt'> & { id?: string },
  ): Promise<RevisionRow>;
  listRevisions(reviewId: string): Promise<RevisionRow[]>;
  $transaction<T>(fn: (tx: ReviewDb) => Promise<T>): Promise<T>;
}

function asWeights(value: Prisma.JsonValue): FrozenCategoryWeight[] {
  if (!Array.isArray(value)) return [];
  return value as unknown as FrozenCategoryWeight[];
}

function asScores(value: Prisma.JsonValue): ScoreSnapshotEntry[] {
  if (!Array.isArray(value)) return [];
  return value as unknown as ScoreSnapshotEntry[];
}

function asProduct(value: Prisma.JsonValue): ProductSnapshot {
  return value as unknown as ProductSnapshot;
}

function toRevision(row: {
  id: string;
  reviewId: string;
  version: number;
  productId: string;
  overallScore: number;
  scoresSnapshot: Prisma.JsonValue;
  weightsSnapshot: Prisma.JsonValue;
  productSnapshot: Prisma.JsonValue;
  videoObjectKey: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  durationSeconds: number;
  reviewNotes: string | null;
  changeRequestNotes: string | null;
  dispensaryName: string | null;
  dispensaryAddress: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  changedById: string;
  changeReason: string | null;
  createdAt: Date;
}): RevisionRow {
  return {
    ...row,
    scoresSnapshot: asScores(row.scoresSnapshot),
    weightsSnapshot: asWeights(row.weightsSnapshot),
    productSnapshot: asProduct(row.productSnapshot),
  };
}

/** Same predicate as `publicWhere`. Used by the in-memory test store. */
export function matchesPublicQuery(review: ReviewRow, query: PublicReviewQuery): boolean {
  if (
    review.deletedAt ||
    !review.publishedRevisionId ||
    !PUBLIC_DISCOVERY_STATUSES.includes(review.status)
  ) {
    return false;
  }
  if (query.productId && review.productId !== query.productId) return false;
  if (query.productTypeId && review.product.productTypeId !== query.productTypeId)
    return false;
  if (
    query.brandName &&
    !review.product.brandName.toLowerCase().includes(query.brandName.toLowerCase())
  ) {
    return false;
  }
  if (
    query.categoryId &&
    !review.categoryScores.some((score) => score.categoryId === query.categoryId)
  ) {
    return false;
  }
  if (query.testerId && review.testerId !== query.testerId) return false;
  if (query.city && !review.city?.toLowerCase().includes(query.city.toLowerCase()))
    return false;
  if (query.state && !review.state?.toLowerCase().includes(query.state.toLowerCase()))
    return false;
  if (query.country && review.country !== query.country) return false;
  if (
    query.dispensaryName &&
    !review.dispensaryName?.toLowerCase().includes(query.dispensaryName.toLowerCase())
  )
    return false;
  if (query.minOverallScore !== undefined && review.overallScore < query.minOverallScore)
    return false;
  if (query.maxOverallScore !== undefined && review.overallScore > query.maxOverallScore)
    return false;
  if (
    query.publishedFrom &&
    (!review.publishedAt || review.publishedAt < query.publishedFrom)
  )
    return false;
  if (
    query.publishedTo &&
    (!review.publishedAt || review.publishedAt > query.publishedTo)
  )
    return false;
  if (query.search && query.search.trim()) {
    const s = query.search.trim().toLowerCase();
    const matchesSearch =
      review.product.name.toLowerCase().includes(s) ||
      review.product.brandName.toLowerCase().includes(s) ||
      (review.dispensaryName && review.dispensaryName.toLowerCase().includes(s)) ||
      (review.city && review.city.toLowerCase().includes(s)) ||
      (review.reviewNotes && review.reviewNotes.toLowerCase().includes(s));
    if (!matchesSearch) return false;
  }
  return true;
}

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    ((error as { code: string | number }).code === 'P2002' ||
      (error as { code: string | number }).code === 11000)
  );
}

function assertVideo(
  testerId: string,
  objectKey: string,
  videoUrl: string,
  durationSeconds: number,
  thumbnailUrl: string | null | undefined,
  allowedTesterIds?: string[],
): void {
  const parsed = parseReviewObjectKey(objectKey);
  const validIds = (
    allowedTesterIds && allowedTesterIds.length > 0 ? allowedTesterIds : [testerId]
  ).map((id) => id.toLowerCase());
  if (!parsed || !validIds.includes(parsed.testerId.toLowerCase())) {
    throw new ValidationError('Review video key is not valid for this tester');
  }
  if (!videoUrl.trim()) {
    throw new ValidationError('Review video is required');
  }
  if (
    !Number.isInteger(durationSeconds) ||
    durationSeconds < VIDEO_CONSTRAINTS.MIN_DURATION_SECONDS ||
    durationSeconds > VIDEO_CONSTRAINTS.MAX_DURATION_SECONDS
  ) {
    throw new ValidationError('Review video duration is invalid');
  }
  if (thumbnailUrl && thumbnailUrl !== thumbnailKeyForReview(objectKey)) {
    throw new ValidationError('Review thumbnail does not match the video');
  }
}

function assertScoreInputs(
  scores: Array<{ categoryId: string; score: number; weightApplied: number }>,
): void {
  const seen = new Set<string>();
  for (const score of scores) {
    if (seen.has(score.categoryId)) {
      throw new ValidationError('Duplicate category score');
    }
    seen.add(score.categoryId);
    if (!Number.isInteger(score.score) || score.score < 1 || score.score > 10) {
      throw new ValidationError('Category score must be an integer from 1 to 10');
    }
    if (
      typeof score.weightApplied !== 'number' ||
      !Number.isFinite(score.weightApplied) ||
      score.weightApplied < 0
    ) {
      throw new ValidationError('Category weight must be a finite positive number');
    }
  }
}

export function isPublicDiscoveryReview(
  review: Pick<ReviewRow, 'deletedAt' | 'publishedRevisionId' | 'status'>,
): boolean {
  return (
    review.deletedAt === null &&
    review.publishedRevisionId !== null &&
    PUBLIC_DISCOVERY_STATUSES.includes(review.status)
  );
}

function matchesFilters(
  view: PublishedReviewRecord,
  filters: PublishedReviewFilters,
): boolean {
  if (filters.productId && view.productId !== filters.productId) return false;
  if (
    filters.productTypeId &&
    view.productSnapshot.productTypeId !== filters.productTypeId
  )
    return false;
  if (
    filters.categoryId &&
    !view.scoresSnapshot.some((score) => score.categoryId === filters.categoryId)
  ) {
    return false;
  }
  if (filters.testerId && view.testerId !== filters.testerId) return false;
  if (filters.city && view.city !== filters.city) return false;
  if (filters.state && view.state !== filters.state) return false;
  if (filters.country && view.country !== filters.country) return false;
  if (filters.dispensaryName && view.dispensaryName !== filters.dispensaryName)
    return false;
  if (
    filters.minOverallScore !== undefined &&
    view.overallScore < filters.minOverallScore
  )
    return false;
  if (
    filters.maxOverallScore !== undefined &&
    view.overallScore > filters.maxOverallScore
  )
    return false;
  if (
    filters.publishedFrom &&
    (!view.publishedAt || view.publishedAt < filters.publishedFrom)
  )
    return false;
  if (
    filters.publishedTo &&
    (!view.publishedAt || view.publishedAt > filters.publishedTo)
  )
    return false;
  return true;
}

function toPublished(review: ReviewRow): PublishedReviewRecord | null {
  const revision = review.publishedRevision;
  if (!revision || revision.id !== review.publishedRevisionId) return null;
  return {
    reviewId: review.id,
    publishedRevisionId: revision.id,
    testerId: review.testerId,
    status: review.status,
    publishedAt: review.publishedAt,
    version: revision.version,
    productId: revision.productId,
    productSnapshot: revision.productSnapshot,
    overallScore: revision.overallScore,
    scoresSnapshot: revision.scoresSnapshot,
    weightsSnapshot: revision.weightsSnapshot,
    videoObjectKey: revision.videoObjectKey,
    videoUrl: revision.videoUrl,
    thumbnailUrl: revision.thumbnailUrl,
    durationSeconds: revision.durationSeconds,
    reviewNotes: revision.reviewNotes,
    dispensaryName: revision.dispensaryName,
    dispensaryAddress: revision.dispensaryAddress,
    city: revision.city,
    state: revision.state,
    country: revision.country,
    tester: review.tester
      ? {
          id: review.tester.id,
          name: review.tester.name,
          testerBio: review.tester.testerBio ?? null,
          avatarObjectKey: review.tester.avatarObjectKey ?? null,
        }
      : undefined,
  };
}

async function hydrateReview(
  id: string,
  session?: ClientSession,
): Promise<ReviewRow | null> {
  const db = await getMongoDb();
  const row = await db
    .collection<MongoDoc>('product_reviews')
    .findOne({ _id: id }, { session });
  if (!row) return null;
  const [product, scores, tester, revision] = await Promise.all([
    db.collection<MongoDoc>('products').findOne({ _id: row.productId }, { session }),
    db
      .collection<MongoDoc>('review_category_scores')
      .find({ reviewId: id }, { session })
      .toArray(),
    db.collection<MongoDoc>('users').findOne({ _id: row.testerId }, { session }),
    row.publishedRevisionId
      ? db
          .collection<MongoDoc>('review_revisions')
          .findOne({ _id: row.publishedRevisionId }, { session })
      : null,
  ]);
  const productType = product
    ? await db
        .collection<MongoDoc>('product_types')
        .findOne({ _id: product.productTypeId }, { session })
    : null;
  const categoryScores = await Promise.all(
    scores.map(async (score) => {
      const category = await db
        .collection<MongoDoc>('review_categories')
        .findOne({ _id: score.categoryId }, { session });
      return {
        id: String(score._id),
        categoryId: String(score.categoryId),
        categoryName: String(category?.name ?? ''),
        categorySlug: String(category?.slug ?? ''),
        score: Number(score.score),
        weightApplied: Number(score.weightApplied),
      };
    }),
  );
  return {
    id: String(row._id),
    productId: String(row.productId),
    testerId: String(row.testerId),
    status: row.status as ReviewStatus,
    dispensaryName: (row.dispensaryName as string | null) ?? null,
    dispensaryAddress: (row.dispensaryAddress as string | null) ?? null,
    city: (row.city as string | null) ?? null,
    state: (row.state as string | null) ?? null,
    country: (row.country as string | null) ?? null,
    videoUrl: String(row.videoUrl),
    videoObjectKey: String(row.videoObjectKey),
    thumbnailUrl: (row.thumbnailUrl as string | null) ?? null,
    durationSeconds: Number(row.durationSeconds),
    overallScore: Number(row.overallScore ?? 0),
    weightsSnapshot: asWeights((row.weightsSnapshot as Prisma.JsonValue) ?? []),
    reviewNotes: (row.reviewNotes as string | null) ?? null,
    changeRequestNotes: (row.changeRequestNotes as string | null) ?? null,
    rejectionReason: (row.rejectionReason as string | null) ?? null,
    createdByAdminId: (row.createdByAdminId as string | null) ?? null,
    approvedById: (row.approvedById as string | null) ?? null,
    approvedAt: (row.approvedAt as Date | null) ?? null,
    publishedAt: (row.publishedAt as Date | null) ?? null,
    publishedRevisionId: (row.publishedRevisionId as string | null) ?? null,
    deletedAt: (row.deletedAt as Date | null) ?? null,
    deletedById: (row.deletedById as string | null) ?? null,
    createdAt: row.createdAt as Date,
    updatedAt: row.updatedAt as Date,
    categoryScores,
    product: {
      productId: String(product?._id ?? row.productId),
      name: String(product?.name ?? ''),
      brandName: String(product?.brandName ?? ''),
      productTypeId: String(product?.productTypeId ?? ''),
      productTypeName: String(productType?.name ?? ''),
      productTypeSlug: String(productType?.slug ?? ''),
      imageUrl: (product?.imageUrl as string | null) ?? null,
      strain: (product?.strain as string | null) ?? null,
    },
    publishedRevision: revision
      ? toRevision({
          id: String(revision._id),
          reviewId: String(revision.reviewId),
          version: Number(revision.version),
          productId: String(revision.productId),
          overallScore: Number(revision.overallScore),
          scoresSnapshot: revision.scoresSnapshot as Prisma.JsonValue,
          weightsSnapshot: revision.weightsSnapshot as Prisma.JsonValue,
          productSnapshot: revision.productSnapshot as Prisma.JsonValue,
          videoObjectKey: String(revision.videoObjectKey),
          videoUrl: String(revision.videoUrl),
          thumbnailUrl: (revision.thumbnailUrl as string | null) ?? null,
          durationSeconds: Number(revision.durationSeconds),
          reviewNotes: (revision.reviewNotes as string | null) ?? null,
          changeRequestNotes: (revision.changeRequestNotes as string | null) ?? null,
          dispensaryName: (revision.dispensaryName as string | null) ?? null,
          dispensaryAddress: (revision.dispensaryAddress as string | null) ?? null,
          city: (revision.city as string | null) ?? null,
          state: (revision.state as string | null) ?? null,
          country: (revision.country as string | null) ?? null,
          changedById: String(revision.changedById),
          changeReason: (revision.changeReason as string | null) ?? null,
          createdAt: revision.createdAt as Date,
        })
      : null,
    tester: tester
      ? {
          id: String(tester._id),
          name: String(tester.name),
          testerBio: (tester.testerBio as string | null) ?? null,
          avatarObjectKey: (tester.avatarObjectKey as string | null) ?? null,
        }
      : undefined,
  };
}

function bindMongo(session?: ClientSession): ReviewDb {
  const opts = session ? { session } : {};
  return {
    async createReview(data) {
      const now = new Date();
      const id = randomUUID();
      await (await getMongoDb()).collection<MongoDoc>('product_reviews').insertOne(
        {
          _id: id,
          productId: data.productId,
          testerId: data.testerId,
          status: ReviewStatus.DRAFT,
          videoUrl: data.videoUrl,
          videoObjectKey: data.videoObjectKey,
          thumbnailUrl: data.thumbnailUrl ?? null,
          durationSeconds: data.durationSeconds,
          dispensaryName: data.dispensaryName ?? null,
          dispensaryAddress: data.dispensaryAddress ?? null,
          createdByAdminId: data.createdByAdminId ?? null,
          city: data.city ?? null,
          state: data.state ?? null,
          country: data.country,
          reviewNotes: data.reviewNotes ?? null,
          weightsSnapshot: [],
          overallScore: 0,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        },
        opts,
      );
      return (await hydrateReview(id, session))!;
    },
    findReview: (id) => hydrateReview(id, session),
    async listByTester(testerId) {
      const rows = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('product_reviews')
        .find({ testerId, deletedAt: null }, opts)
        .sort({ createdAt: -1, _id: 1 })
        .toArray();
      return Promise.all(rows.map((row) => hydrateReview(String(row._id), session))).then(
        (items) => items.filter((item): item is ReviewRow => item !== null),
      );
    },
    async listMinePage(testerId, skip, take, status) {
      const where = { testerId, deletedAt: null, ...(status ? { status } : {}) };
      const collection = (await getMongoDb()).collection<MongoDoc>('product_reviews');
      const [total, rows] = await Promise.all([
        collection.countDocuments(where, opts),
        collection
          .find(where, opts)
          .sort({ updatedAt: -1, _id: 1 })
          .skip(skip)
          .limit(take)
          .toArray(),
      ]);
      const hydrated = await Promise.all(
        rows.map((row) => hydrateReview(String(row._id), session)),
      );
      return { total, rows: hydrated.filter((item): item is ReviewRow => item !== null) };
    },
    async listPublicPage(query) {
      const where: Record<string, unknown> = {
        deletedAt: null,
        status: { $in: PUBLIC_DISCOVERY_STATUSES },
        publishedRevisionId: { $ne: null },
      };
      if (query.productId) where.productId = query.productId;
      if (query.testerId) where.testerId = query.testerId;
      if (query.country) where.country = query.country;
      const collection = (await getMongoDb()).collection<MongoDoc>('product_reviews');
      const sort: Record<string, 1 | -1> =
        query.sort === 'publishedAt' || query.sort === 'newest'
          ? { publishedAt: -1, _id: 1 }
          : query.sort === 'lowest_rated'
            ? { overallScore: 1, publishedAt: -1, _id: 1 }
            : { overallScore: -1, publishedAt: -1, _id: 1 };
      const [total, rows] = await Promise.all([
        collection.countDocuments(where, opts),
        collection
          .find(where, opts)
          .sort(sort)
          .skip(query.skip)
          .limit(query.take)
          .toArray(),
      ]);
      const hydrated = await Promise.all(
        rows.map((row) => hydrateReview(String(row._id), session)),
      );
      const published = hydrated.flatMap((row) => {
        const view = row ? toPublished(row) : null;
        return view ? [view] : [];
      });
      return { total, rows: published };
    },
    async listQueuePage(query) {
      const where: Record<string, unknown> = {
        deletedAt: null,
        status: ReviewStatus.SUBMITTED,
      };
      if (query.productId) where.productId = query.productId;
      if (query.testerId) where.testerId = query.testerId;
      const collection = (await getMongoDb()).collection<MongoDoc>('product_reviews');
      const [total, rows] = await Promise.all([
        collection.countDocuments(where, opts),
        collection
          .find(where, opts)
          .sort({ createdAt: 1, _id: 1 })
          .skip(query.skip)
          .limit(query.take)
          .toArray(),
      ]);
      const hydrated = await Promise.all(
        rows.map((row) => hydrateReview(String(row._id), session)),
      );
      return {
        total,
        rows: hydrated.flatMap((row) =>
          row
            ? [{ ...row, tester: { id: row.testerId, name: row.tester?.name ?? '' } }]
            : [],
        ),
      };
    },
    async listAdminReviewsPage(query) {
      const where: Record<string, unknown> = { deletedAt: null };
      if (query.status) where.status = query.status;
      if (query.productId) where.productId = query.productId;
      if (query.testerId) where.testerId = query.testerId;
      if (query.city) where.city = query.city;
      if (query.state) where.state = query.state;
      if (query.country) where.country = query.country;
      if (query.dispensaryName) where.dispensaryName = query.dispensaryName;
      if (query.search) {
        where.$or = [
          { dispensaryName: { $regex: escapeRegex(query.search), $options: 'i' } },
        ];
      }
      const collection = (await getMongoDb()).collection<MongoDoc>('product_reviews');
      const [total, rows] = await Promise.all([
        collection.countDocuments(where, opts),
        collection
          .find(where, opts)
          .sort({ createdAt: -1, _id: 1 })
          .skip(query.skip)
          .limit(query.take)
          .toArray(),
      ]);
      const hydrated = await Promise.all(
        rows.map((row) => hydrateReview(String(row._id), session)),
      );
      return {
        total,
        rows: hydrated.flatMap((row) =>
          row
            ? [
                {
                  ...row,
                  tester: {
                    id: row.testerId,
                    name: row.tester?.name ?? '',
                  },
                },
              ]
            : [],
        ),
      };
    },
    async listReviews() {
      const rows = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('product_reviews')
        .find(
          {
            deletedAt: null,
            publishedRevisionId: { $ne: null },
            status: { $in: PUBLIC_DISCOVERY_STATUSES },
          },
          opts,
        )
        .toArray();
      const hydrated = await Promise.all(
        rows.map((row) => hydrateReview(String(row._id), session)),
      );
      return hydrated.filter((item): item is ReviewRow => item !== null);
    },
    async updateReview(id, data) {
      const patch = Object.fromEntries(
        Object.entries(data as Record<string, unknown>).filter(
          ([, value]) => value !== undefined,
        ),
      );
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('product_reviews')
        .updateOne({ _id: id }, { $set: { ...patch, updatedAt: new Date() } }, opts);
      return (await hydrateReview(id, session))!;
    },
    async updateIfCurrent(id, expected, data) {
      const patch = Object.fromEntries(
        Object.entries(data as Record<string, unknown>).filter(
          ([, value]) => value !== undefined,
        ),
      );
      const result = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('product_reviews')
        .updateMany(
          {
            _id: id,
            status: expected.status,
            updatedAt: expected.updatedAt,
            deletedAt: null,
          },
          { $set: { ...patch, updatedAt: new Date() } },
          opts,
        );
      return result.modifiedCount;
    },
    async replaceScores(reviewId, scores) {
      const collection = (await getMongoDb()).collection<MongoDoc>(
        'review_category_scores',
      );
      await collection.deleteMany({ reviewId }, opts);
      if (scores.length === 0) return;
      await collection.insertMany(
        scores.map((score) => ({
          _id: randomUUID(),
          reviewId,
          categoryId: score.categoryId,
          score: score.score,
          weightApplied: score.weightApplied,
        })),
        opts,
      );
    },
    async listActiveCategories() {
      const rows = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('review_categories')
        .find({ isActive: true }, opts)
        .sort({ sortOrder: 1, _id: 1 })
        .toArray();
      return rows.map((row) => ({
        id: String(row._id),
        name: String(row.name),
        slug: String(row.slug),
        defaultWeight: Number(row.defaultWeight),
        isActive: Boolean(row.isActive),
        sortOrder: Number(row.sortOrder),
      }));
    },
    async findProduct(id) {
      const product = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('products')
        .findOne({ _id: id }, opts);
      if (!product) return null;
      const productType = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('product_types')
        .findOne({ _id: product.productTypeId }, opts);
      return {
        productId: String(product._id),
        name: String(product.name),
        brandName: String(product.brandName),
        productTypeId: String(product.productTypeId),
        productTypeName: String(productType?.name ?? ''),
        productTypeSlug: String(productType?.slug ?? ''),
        imageUrl: (product.imageUrl as string | null) ?? null,
        strain: (product.strain as string | null) ?? null,
      };
    },
    async maxRevisionVersion(reviewId) {
      const row = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('review_revisions')
        .find({ reviewId }, opts)
        .sort({ version: -1 })
        .limit(1)
        .next();
      return Number(row?.version ?? 0);
    },
    async insertRevision(data) {
      const doc = {
        _id: data.id ?? randomUUID(),
        ...data,
        createdAt: new Date(),
      };
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('review_revisions')
        .insertOne(doc, opts);
      return toRevision({
        id: String(doc._id),
        reviewId: data.reviewId,
        version: data.version,
        productId: data.productId,
        overallScore: data.overallScore,
        scoresSnapshot: data.scoresSnapshot as unknown as Prisma.JsonValue,
        weightsSnapshot: data.weightsSnapshot as unknown as Prisma.JsonValue,
        productSnapshot: data.productSnapshot as unknown as Prisma.JsonValue,
        videoObjectKey: data.videoObjectKey,
        videoUrl: data.videoUrl,
        thumbnailUrl: data.thumbnailUrl,
        durationSeconds: data.durationSeconds,
        reviewNotes: data.reviewNotes,
        changeRequestNotes: data.changeRequestNotes,
        dispensaryName: data.dispensaryName,
        dispensaryAddress: data.dispensaryAddress,
        city: data.city,
        state: data.state,
        country: data.country,
        changedById: data.changedById,
        changeReason: data.changeReason,
        createdAt: doc.createdAt,
      });
    },
    async listRevisions(reviewId) {
      const rows = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('review_revisions')
        .find({ reviewId }, opts)
        .sort({ version: 1 })
        .toArray();
      return rows.map((row) =>
        toRevision({
          id: String(row._id),
          reviewId: String(row.reviewId),
          version: Number(row.version),
          productId: String(row.productId),
          overallScore: Number(row.overallScore),
          scoresSnapshot: row.scoresSnapshot as Prisma.JsonValue,
          weightsSnapshot: row.weightsSnapshot as Prisma.JsonValue,
          productSnapshot: row.productSnapshot as Prisma.JsonValue,
          videoObjectKey: String(row.videoObjectKey),
          videoUrl: String(row.videoUrl),
          thumbnailUrl: (row.thumbnailUrl as string | null) ?? null,
          durationSeconds: Number(row.durationSeconds),
          reviewNotes: (row.reviewNotes as string | null) ?? null,
          changeRequestNotes: (row.changeRequestNotes as string | null) ?? null,
          dispensaryName: (row.dispensaryName as string | null) ?? null,
          dispensaryAddress: (row.dispensaryAddress as string | null) ?? null,
          city: (row.city as string | null) ?? null,
          state: (row.state as string | null) ?? null,
          country: (row.country as string | null) ?? null,
          changedById: String(row.changedById),
          changeReason: (row.changeReason as string | null) ?? null,
          createdAt: row.createdAt as Date,
        }),
      );
    },
    $transaction(fn) {
      if (session) return fn(bindMongo(session));
      return withMongoTransaction((next) => fn(bindMongo(next)));
    },
  };
}

let override: ReviewDb | null = null;
const mongoReviewDb = bindMongo();

export function setProductReviewDb(next: ReviewDb | null): void {
  override = next;
}

function db(): ReviewDb {
  return override ?? mongoReviewDb;
}

async function scope<T>(
  tx: ReviewDb | undefined,
  fn: (store: ReviewDb) => Promise<T>,
): Promise<T> {
  if (tx) return fn(tx);
  return db().$transaction(fn);
}

export class ProductReviewRepository {
  static transaction<T>(fn: (tx: ReviewDb) => Promise<T>): Promise<T> {
    return db().$transaction(fn);
  }

  static async createDraft(input: CreateDraftInput, tx?: ReviewDb): Promise<ReviewRow> {
    const allowedTesters = [input.testerId];
    if (input.createdByAdminId) allowedTesters.push(input.createdByAdminId);
    assertVideo(
      input.testerId,
      input.videoObjectKey,
      input.videoUrl,
      input.durationSeconds,
      input.thumbnailUrl,
      allowedTesters,
    );
    return scope(tx, async (store) => {
      const product = await store.findProduct(input.productId);
      if (!product) throw new NotFoundError('Product not found');
      try {
        return await store.createReview({ ...input, country: input.country ?? 'USA' });
      } catch (error) {
        if (isUniqueConflict(error)) {
          throw new ConflictError('Review video is already stored');
        }
        throw error;
      }
    });
  }

  static async findById(id: string, tx?: ReviewDb): Promise<ReviewRow | null> {
    return (tx ?? db()).findReview(id);
  }

  static async listByTester(testerId: string, tx?: ReviewDb): Promise<ReviewRow[]> {
    return (tx ?? db()).listByTester(testerId);
  }

  static async listMinePage(
    testerId: string,
    skip: number,
    take: number,
    status?: ReviewStatus,
    tx?: ReviewDb,
  ): Promise<ReviewPage<ReviewRow>> {
    return (tx ?? db()).listMinePage(testerId, skip, take, status);
  }

  static async findMineById(
    id: string,
    testerId: string,
    isAdmin = false,
    tx?: ReviewDb,
  ): Promise<ReviewRow | null> {
    const review = await (tx ?? db()).findReview(id);
    if (!review || review.deletedAt) return null;
    if (!isAdmin && review.testerId !== testerId) return null;
    return review;
  }

  static async listPublicPage(
    query: PublicReviewQuery,
    tx?: ReviewDb,
  ): Promise<ReviewPage<PublishedReviewRecord>> {
    return (tx ?? db()).listPublicPage(query);
  }

  static async listQueuePage(
    query: PublicReviewQuery,
    tx?: ReviewDb,
  ): Promise<ReviewPage<QueuedReview>> {
    return (tx ?? db()).listQueuePage(query);
  }

  static async listAdminReviewsPage(
    query: AdminReviewQuery,
    tx?: ReviewDb,
  ): Promise<ReviewPage<AdminReviewRecord>> {
    return (tx ?? db()).listAdminReviewsPage(query);
  }

  static async findProduct(id: string, tx?: ReviewDb): Promise<ProductSnapshot | null> {
    return (tx ?? db()).findProduct(id);
  }

  static async findPublished(
    id: string,
    tx?: ReviewDb,
  ): Promise<PublishedReviewRecord | null> {
    const review = await (tx ?? db()).findReview(id);
    if (!review || !matchesPublicQuery(review, { skip: 0, take: 1 })) return null;
    const revision = review.publishedRevision;
    if (!revision || revision.id !== review.publishedRevisionId) return null;
    return {
      reviewId: review.id,
      publishedRevisionId: revision.id,
      testerId: review.testerId,
      status: review.status,
      publishedAt: review.publishedAt,
      version: revision.version,
      productId: revision.productId,
      productSnapshot: revision.productSnapshot,
      overallScore: revision.overallScore,
      scoresSnapshot: revision.scoresSnapshot,
      weightsSnapshot: revision.weightsSnapshot,
      videoObjectKey: revision.videoObjectKey,
      videoUrl: revision.videoUrl,
      thumbnailUrl: revision.thumbnailUrl,
      durationSeconds: revision.durationSeconds,
      reviewNotes: revision.reviewNotes,
      dispensaryName: revision.dispensaryName,
      dispensaryAddress: revision.dispensaryAddress,
      city: revision.city,
      state: revision.state,
      country: revision.country,
      tester: review.tester
        ? {
            id: review.tester.id,
            name: review.tester.name,
            testerBio: review.tester.testerBio ?? null,
            avatarObjectKey: review.tester.avatarObjectKey ?? null,
          }
        : undefined,
    };
  }

  static async updateDraft(
    reviewId: string,
    testerId: string,
    patch: DraftPatch,
    isAdmin = false,
    tx?: ReviewDb,
  ): Promise<ReviewRow> {
    return scope(tx, async (store) => {
      const review = await store.findReview(reviewId);
      if (!review || review.deletedAt) throw new NotFoundError('Review not found');
      if (!isAdmin && review.testerId !== testerId) {
        throw new ForbiddenError('Forbidden: review is owned by another tester');
      }
      if (!DRAFT_STATUSES.includes(review.status)) {
        throw new ConflictError(
          'Only a draft or changes-requested review can be updated',
        );
      }
      if (patch.categoryScores) assertScoreInputs(patch.categoryScores);
      const videoObjectKey = patch.videoObjectKey ?? review.videoObjectKey;
      const videoUrl = patch.videoUrl ?? review.videoUrl;
      const durationSeconds = patch.durationSeconds ?? review.durationSeconds;
      const thumbnailUrl =
        patch.thumbnailUrl === undefined ? review.thumbnailUrl : patch.thumbnailUrl;
      const allowedTesters = [review.testerId];
      if (review.createdByAdminId) allowedTesters.push(review.createdByAdminId);
      if (isAdmin) allowedTesters.push(testerId);
      assertVideo(
        review.testerId,
        videoObjectKey,
        videoUrl,
        durationSeconds,
        thumbnailUrl,
        allowedTesters,
      );
      if (patch.productId) {
        const product = await store.findProduct(patch.productId);
        if (!product) throw new NotFoundError('Product not found');
      }
      if (patch.categoryScores) {
        await store.replaceScores(reviewId, patch.categoryScores);
      }
      const fields = { ...patch };
      delete fields.categoryScores;
      return store.updateReview(reviewId, fields);
    });
  }

  static async replaceCategoryScores(
    reviewId: string,
    scores: Array<{ categoryId: string; score: number; weightApplied: number }>,
    tx?: ReviewDb,
  ): Promise<void> {
    assertScoreInputs(scores);
    await (tx ?? db()).replaceScores(reviewId, scores);
  }

  static async saveScore(
    reviewId: string,
    overallScore: number,
    weightsSnapshot: FrozenCategoryWeight[],
    tx?: ReviewDb,
  ): Promise<ReviewRow> {
    if (!Number.isFinite(overallScore)) {
      throw new ValidationError('Overall score is invalid');
    }
    return (tx ?? db()).updateReview(reviewId, { overallScore, weightsSnapshot });
  }

  static async listActiveCategories(tx?: ReviewDb): Promise<ActiveReviewCategory[]> {
    return (tx ?? db()).listActiveCategories();
  }

  static async listPublishedReviews(
    filters: PublishedReviewFilters = {},
    tx?: ReviewDb,
  ): Promise<PublishedReviewRecord[]> {
    const rows = await (tx ?? db()).listReviews();
    const views = rows.flatMap((review) => {
      if (!isPublicDiscoveryReview(review)) return [];
      const view = toPublished(review);
      if (!view || !matchesFilters(view, filters)) return [];
      return [view];
    });
    views.sort((a, b) => {
      const at = a.publishedAt?.getTime() ?? 0;
      const bt = b.publishedAt?.getTime() ?? 0;
      if (bt !== at) return bt - at;
      return a.reviewId < b.reviewId ? -1 : 1;
    });
    return views;
  }

  static async saveIfCurrent(
    id: string,
    expected: ReviewCurrent,
    data: ReviewWrite,
    tx?: ReviewDb,
  ): Promise<ReviewRow> {
    const store = tx ?? db();
    const count = await store.updateIfCurrent(id, expected, data);
    if (count !== 1) {
      throw new ConflictError('Review was updated concurrently');
    }
    const row = await store.findReview(id);
    if (!row) throw new NotFoundError('Review not found');
    return row;
  }

  static async createRevisionSnapshot(
    reviewId: string,
    tx: ReviewDb,
    meta?: RevisionMeta,
  ): Promise<RevisionRow> {
    const review = await tx.findReview(reviewId);
    if (!review || review.deletedAt) throw new NotFoundError('Review not found');
    const version = (await tx.maxRevisionVersion(reviewId)) + 1;
    const scoresSnapshot: ScoreSnapshotEntry[] = review.categoryScores
      .map((score) => ({
        categoryId: score.categoryId,
        categoryName: score.categoryName,
        categorySlug: score.categorySlug,
        score: score.score,
        weightApplied: score.weightApplied,
      }))
      .sort((a, b) => (a.categoryId < b.categoryId ? -1 : 1));
    try {
      return await tx.insertRevision({
        id: randomUUID(),
        reviewId,
        version,
        productId: review.productId,
        overallScore: review.overallScore,
        scoresSnapshot,
        weightsSnapshot: review.weightsSnapshot,
        productSnapshot: review.product,
        videoObjectKey: review.videoObjectKey,
        videoUrl: review.videoUrl,
        thumbnailUrl: review.thumbnailUrl,
        durationSeconds: review.durationSeconds,
        reviewNotes: review.reviewNotes,
        changeRequestNotes: review.changeRequestNotes,
        dispensaryName: review.dispensaryName,
        dispensaryAddress: review.dispensaryAddress,
        city: review.city,
        state: review.state,
        country: review.country,
        changedById: meta?.changedById ?? review.testerId,
        changeReason: meta?.changeReason ?? null,
      });
    } catch (error) {
      if (isUniqueConflict(error)) {
        throw new ConflictError('Review revision already exists');
      }
      throw error;
    }
  }

  static async listRevisions(reviewId: string, tx?: ReviewDb): Promise<RevisionRow[]> {
    return (tx ?? db()).listRevisions(reviewId);
  }
}
