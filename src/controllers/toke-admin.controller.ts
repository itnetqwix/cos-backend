import { FastifyReply, FastifyRequest } from 'fastify';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { ReviewStatus } from '@prisma/client';
import { ProductReviewRepository } from '../repositories/product-review.repository.js';
import { TokeAuditRepository } from '../repositories/toke-audit.repository.js';
import { ProductReviewLifecycleService } from '../services/product-review-lifecycle.service.js';
import {
  adminReviewListQuerySchema,
  disqualifyReviewSchema,
  rejectReviewSchema,
  testerIdParamSchema,
  tokeAdminAuditQuerySchema,
} from '../schemas/toke-admin.schema.js';
import { reviewIdParamSchema } from '../schemas/product-review.schema.js';
import {
  playbackUrlForSubmission,
  resolveThumbnailUrl,
} from '../services/storage.service.js';
import { NotFoundError, sendPaginated, sendSuccess } from '../utils/response.js';

export class TokeAdminController {
  /**
   * GET /api/v1/admin/toke/metrics
   * Central dashboard KPI counts across testers, applications, catalog, categories, and reviews.
   */
  static async metrics(_request: FastifyRequest, reply: FastifyReply) {
    const [
      verifiedTestersCount,
      pendingApplicationsCount,
      activeProductsCount,
      pendingProductsCount,
      activeCategoriesCount,
      pendingCategoryProposalsCount,
      reviewsAwaitingApprovalCount,
      publishedReviewsCount,
      rejectedReviewsCount,
      totalReviewsCount,
      recentAudit,
    ] = await Promise.all([
      (await getMongoDb())
        .collection<MongoDoc>('users')
        .countDocuments({ testerStatus: 'VERIFIED' }),
      (await getMongoDb()).collection<MongoDoc>('tester_applications').countDocuments({
        status: { $in: ['PENDING', 'UNDER_REVIEW', 'NEEDS_INFORMATION'] },
      }),
      (await getMongoDb()).collection<MongoDoc>('products').countDocuments({
        isActive: true,
        approvalStatus: 'APPROVED',
      }),
      (await getMongoDb()).collection<MongoDoc>('products').countDocuments({
        approvalStatus: 'PENDING',
      }),
      (await getMongoDb()).collection<MongoDoc>('review_categories').countDocuments({
        isActive: true,
      }),
      (await getMongoDb())
        .collection<MongoDoc>('review_category_proposals')
        .countDocuments({
          status: 'PENDING',
        }),
      (await getMongoDb()).collection<MongoDoc>('product_reviews').countDocuments({
        status: ReviewStatus.SUBMITTED,
        deletedAt: null,
      }),
      (await getMongoDb()).collection<MongoDoc>('product_reviews').countDocuments({
        status: ReviewStatus.PUBLISHED,
        deletedAt: null,
      }),
      (await getMongoDb()).collection<MongoDoc>('product_reviews').countDocuments({
        status: { $in: [ReviewStatus.REJECTED, ReviewStatus.DISQUALIFIED] },
        deletedAt: null,
      }),
      (await getMongoDb()).collection<MongoDoc>('product_reviews').countDocuments({
        deletedAt: null,
      }),
      TokeAuditRepository.listPage({ skip: 0, take: 8 }),
    ]);

    return sendSuccess(
      reply,
      {
        verifiedTestersCount,
        pendingApplicationsCount,
        activeProductsCount,
        pendingProductsCount,
        activeCategoriesCount,
        pendingCategoryProposalsCount,
        reviewsAwaitingApprovalCount,
        publishedReviewsCount,
        rejectedReviewsCount,
        totalReviewsCount,
        recentAuditLogs: recentAudit.rows,
        counts: {
          verifiedTesters: verifiedTestersCount,
          pendingApplications: pendingApplicationsCount,
          activeProducts: activeProductsCount,
          pendingProducts: pendingProductsCount,
          activeCategories: activeCategoriesCount,
          pendingCategoryProposals: pendingCategoryProposalsCount,
          reviewsAwaitingApproval: reviewsAwaitingApprovalCount,
          publishedReviews: publishedReviewsCount,
          rejectedOrDisqualifiedReviews: rejectedReviewsCount,
          totalReviews: totalReviewsCount,
        },
        recentAudit: recentAudit.rows,
      },
      'Dashboard metrics retrieved successfully',
    );
  }

  /**
   * GET /api/v1/admin/toke/audit
   * Searchable and paginated administrative audit logs.
   */
  static async audit(request: FastifyRequest, reply: FastifyReply) {
    const query = tokeAdminAuditQuerySchema.parse(request.query ?? {});
    const skip = (query.page - 1) * query.limit;

    const page = await TokeAuditRepository.listPage({
      entityType: query.entityType,
      entityId: query.entityId,
      actorId: query.actorId,
      action: query.action,
      search: query.search,
      fromDate: query.fromDate,
      toDate: query.toDate,
      skip,
      take: query.limit,
    });

    return sendPaginated(
      reply,
      page.rows,
      page.total,
      query.page,
      query.limit,
      'Audit logs retrieved successfully',
    );
  }

  /**
   * GET /api/v1/admin/toke/reviews
   * Unified all-reviews listing with rich filtering for admins.
   */
  static async reviews(request: FastifyRequest, reply: FastifyReply) {
    const query = adminReviewListQuerySchema.parse(request.query ?? {});
    const skip = (query.page - 1) * query.limit;

    const page = await ProductReviewRepository.listAdminReviewsPage({
      skip,
      take: query.limit,
      status: query.status,
      productId: query.productId,
      productTypeId: query.productTypeId,
      testerId: query.testerId,
      search: query.search,
      city: query.city,
      state: query.state,
      country: query.country,
      dispensaryName: query.dispensaryName,
      fromDate: query.fromDate,
      toDate: query.toDate,
    });

    const items = await Promise.all(
      page.rows.map(async (review) => ({
        id: review.id,
        status: review.status,
        overallScore: review.overallScore,
        productId: review.productId,
        product: review.product,
        testerId: review.testerId,
        tester: review.tester,
        createdByAdminId: review.createdByAdminId,
        dispensaryName: review.dispensaryName,
        dispensaryAddress: review.dispensaryAddress,
        city: review.city,
        state: review.state,
        country: review.country,
        durationSeconds: review.durationSeconds,
        thumbnailUrl: await resolveThumbnailUrl(review.thumbnailUrl, {
          audience: 'restricted',
        }),
        videoUrl: await playbackUrlForSubmission(review.videoObjectKey, review.videoUrl, {
          audience: 'restricted',
        }),
        changeRequestNotes: review.changeRequestNotes,
        rejectionReason: review.rejectionReason,
        createdAt: review.createdAt.toISOString(),
        updatedAt: review.updatedAt.toISOString(),
        publishedAt: review.publishedAt?.toISOString() ?? null,
      })),
    );

    return sendPaginated(
      reply,
      items,
      page.total,
      query.page,
      query.limit,
      'Admin reviews retrieved successfully',
    );
  }

  /**
   * GET /api/v1/admin/toke/reviews/:id
   * Complete review detail with scorecard, video playback, and revision history.
   */
  static async reviewDetail(request: FastifyRequest, reply: FastifyReply) {
    const { id } = reviewIdParamSchema.parse(request.params);
    const review = await ProductReviewRepository.findById(id);
    if (!review || review.deletedAt) throw new NotFoundError('Review not found');

    const [revisions, tester] = await Promise.all([
      ProductReviewRepository.listRevisions(id),
      (await getMongoDb())
        .collection<MongoDoc>('users')
        .findOne({ _id: review.testerId })
        .then((row) =>
          row
            ? {
                id: String(row._id),
                name: row.name,
                email: row.email,
                testerStatus: row.testerStatus,
                testerBio: row.testerBio ?? null,
              }
            : null,
        ),
    ]);

    return sendSuccess(
      reply,
      {
        id: review.id,
        productId: review.productId,
        product: review.product,
        testerId: review.testerId,
        tester: tester ?? { id: review.testerId, name: 'Unknown', email: '' },
        createdByAdminId: review.createdByAdminId,
        status: review.status,
        overallScore: review.overallScore,
        dispensaryName: review.dispensaryName,
        dispensaryAddress: review.dispensaryAddress,
        city: review.city,
        state: review.state,
        country: review.country,
        videoUrl: await playbackUrlForSubmission(review.videoObjectKey, review.videoUrl, {
          audience: 'restricted',
        }),
        videoObjectKey: review.videoObjectKey,
        thumbnailUrl: await resolveThumbnailUrl(review.thumbnailUrl, {
          audience: 'restricted',
        }),
        durationSeconds: review.durationSeconds,
        reviewNotes: review.reviewNotes,
        changeRequestNotes: review.changeRequestNotes,
        rejectionReason: review.rejectionReason,
        categoryScores: review.categoryScores.map((score) => ({
          categoryId: score.categoryId,
          categoryName: score.categoryName,
          categorySlug: score.categorySlug,
          score: score.score,
          weightApplied: score.weightApplied,
        })),
        revisions: revisions.map((rev) => ({
          id: rev.id,
          version: rev.version,
          overallScore: rev.overallScore,
          dispensaryName: rev.dispensaryName,
          dispensaryAddress: rev.dispensaryAddress,
          reviewNotes: rev.reviewNotes,
          changeRequestNotes: rev.changeRequestNotes,
          changedById: rev.changedById,
          changeReason: rev.changeReason,
          createdAt: rev.createdAt.toISOString(),
        })),
        approvedById: review.approvedById,
        approvedAt: review.approvedAt?.toISOString() ?? null,
        publishedAt: review.publishedAt?.toISOString() ?? null,
        createdAt: review.createdAt.toISOString(),
        updatedAt: review.updatedAt.toISOString(),
      },
      'Review details retrieved',
    );
  }

  /**
   * POST /api/v1/admin/toke/reviews/:id/reject
   * Permanently reject a review with mandatory reason text.
   */
  static async rejectReview(request: FastifyRequest, reply: FastifyReply) {
    const { id } = reviewIdParamSchema.parse(request.params);
    const body = rejectReviewSchema.parse(request.body);
    const adminId = request.user.id;

    const review = await ProductReviewLifecycleService.rejectReview(
      id,
      adminId,
      body.reason,
    );

    await TokeAuditRepository.record({
      actorId: adminId,
      entityType: 'REVIEW',
      entityId: id,
      action: 'REJECT',
      reason: body.reason,
      details: {
        status: review.status,
        productId: review.productId,
        testerId: review.testerId,
      },
    });

    return sendSuccess(
      reply,
      {
        id: review.id,
        status: review.status,
        rejectionReason: review.rejectionReason,
      },
      'Review rejected successfully',
    );
  }

  /**
   * POST /api/v1/admin/toke/reviews/:id/disqualify
   * Delist / disqualify a published or approved review with mandatory reason text.
   */
  static async disqualifyReview(request: FastifyRequest, reply: FastifyReply) {
    const { id } = reviewIdParamSchema.parse(request.params);
    const body = disqualifyReviewSchema.parse(request.body);
    const adminId = request.user.id;

    const review = await ProductReviewLifecycleService.disqualifyReview(
      id,
      adminId,
      body.reason,
    );

    await TokeAuditRepository.record({
      actorId: adminId,
      entityType: 'REVIEW',
      entityId: id,
      action: 'DISQUALIFY',
      reason: body.reason,
      details: {
        status: review.status,
        productId: review.productId,
        testerId: review.testerId,
      },
    });

    return sendSuccess(
      reply,
      {
        id: review.id,
        status: review.status,
        rejectionReason: review.rejectionReason,
      },
      'Review disqualified and delisted successfully',
    );
  }

  /**
   * GET /api/v1/admin/toke/testers/:id
   * Detailed tester profile, verification history, review stats, and review list.
   * Does NOT expose private application documents or sensitive applicant phone/address.
   */
  static async testerDetail(request: FastifyRequest, reply: FastifyReply) {
    const { id } = testerIdParamSchema.parse(request.params);

    const userDoc = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('users')
      .findOne({ _id: id });
    if (!userDoc) throw new NotFoundError('Tester not found');
    const reviewDocs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('product_reviews')
      .find({ testerId: id, deletedAt: null })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    const reviewsAuthored = await Promise.all(
      reviewDocs.map(async (review) => {
        const product = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('products')
          .findOne({ _id: review.productId });
        return {
          id: String(review._id),
          status: review.status,
          overallScore: Number(review.overallScore ?? 0),
          dispensaryName: review.dispensaryName ?? null,
          city: review.city ?? null,
          state: review.state ?? null,
          createdAt: review.createdAt,
          product: product
            ? {
                id: String(product._id),
                name: product.name,
                brandName: product.brandName,
              }
            : null,
        };
      }),
    );
    const applicationDocs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('tester_applications')
      .find({ userId: id })
      .sort({ createdAt: -1 })
      .toArray();
    const user = {
      id: String(userDoc._id),
      name: userDoc.name,
      email: userDoc.email,
      role: userDoc.role,
      testerStatus: userDoc.testerStatus,
      testerBio: userDoc.testerBio ?? null,
      createdAt: userDoc.createdAt,
      updatedAt: userDoc.updatedAt,
      _count: { reviewsAuthored: reviewDocs.length },
      reviewsAuthored,
      testerApplications: applicationDocs.map((row) => ({
        id: String(row._id),
        status: row.status,
        fullName: row.fullName,
        experienceYears: row.experienceYears ?? null,
        preferredProductTypes: row.preferredProductTypes ?? [],
        createdAt: row.createdAt,
        reviewedAt: row.reviewedAt ?? null,
        rejectionReason: row.rejectionReason ?? null,
        applicantNotes: row.applicantNotes ?? null,
      })),
    };

    const publishedReviews = user.reviewsAuthored.filter((r) => r.status === 'PUBLISHED');
    const publishedCount = publishedReviews.length;
    const avgScore =
      publishedCount > 0
        ? Math.round(
            (publishedReviews.reduce((acc, r) => acc + r.overallScore, 0) /
              publishedCount) *
              10,
          ) / 10
        : null;

    const auditDocs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('tester_audit_logs')
      .find({ targetUserId: id })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    const auditLogs = await Promise.all(
      auditDocs.map(async (row) => {
        const actor = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('users')
          .findOne({ _id: row.actorId });
        return {
          id: String(row._id),
          action: row.action,
          reason: row.reason ?? null,
          createdAt: row.createdAt as Date,
          actor: actor
            ? { id: String(actor._id), name: actor.name, email: actor.email }
            : null,
        };
      }),
    );

    return sendSuccess(
      reply,
      {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        testerStatus: user.testerStatus,
        testerBio: user.testerBio,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
        totalReviews: user._count.reviewsAuthored,
        publishedReviews: publishedCount,
        averageOverallScore: avgScore,
        recentReviews: user.reviewsAuthored.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
        })),
        applications: user.testerApplications.map((app) => ({
          ...app,
          createdAt: app.createdAt.toISOString(),
          reviewedAt: app.reviewedAt?.toISOString() ?? null,
        })),
        auditHistory: auditLogs.map((log) => ({
          id: log.id,
          action: log.action,
          reason: log.reason,
          actor: log.actor,
          createdAt: log.createdAt.toISOString(),
        })),
      },
      'Tester details retrieved successfully',
    );
  }
}
