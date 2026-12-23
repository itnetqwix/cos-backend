import { FastifyReply, FastifyRequest } from 'fastify';
import { ReviewStatus } from '@prisma/client';
import { HTTP_STATUS } from '../config/constants.js';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { TesterApplicationRepository } from '../repositories/tester-application.repository.js';
import {
  applicationIdParamSchema,
  applicationListQuerySchema,
  publicTesterQuerySchema,
  rejectApplicationSchema,
  reinstateTesterSchema,
  requestInfoSchema,
  respondInfoSchema,
  submitTesterApplicationSchema,
  suspendTesterSchema,
  testerIdParamSchema,
  testerListQuerySchema,
  updateTesterApplicationSchema,
  revokeTesterSchema,
} from '../schemas/tester-application.schema.js';
import { TesterApplicationService } from '../services/tester-application.service.js';
import {
  playbackUrlForSubmission,
  resolveThumbnailUrl,
  signedAvatarUrl,
} from '../services/storage.service.js';
import { NotFoundError, sendPaginated, sendSuccess } from '../utils/response.js';

export class TesterApplicationController {
  // -------------------------------------------------------------
  // Applicant Endpoints
  // -------------------------------------------------------------

  static async submit(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.user.id;
    const body = submitTesterApplicationSchema.parse(request.body);
    const application = await TesterApplicationService.submitApplication(userId, body);

    return sendSuccess(
      reply,
      application,
      'Tester application submitted successfully',
      HTTP_STATUS.CREATED,
    );
  }

  static async mine(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.user.id;
    const result = await TesterApplicationService.getMyApplication(userId);

    return sendSuccess(reply, result, 'Tester application retrieved');
  }

  static async update(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.user.id;
    const body = updateTesterApplicationSchema.parse(request.body);
    const application = await TesterApplicationService.updateMyApplication(userId, body);

    return sendSuccess(reply, application, 'Tester application updated');
  }

  static async respond(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.user.id;
    const body = respondInfoSchema.parse(request.body);
    const application = await TesterApplicationService.respondToInformationRequest(
      userId,
      body.notes,
      {
        credentials: body.credentials,
        sampleReviewUrl: body.sampleReviewUrl,
        portfolioUrls: body.portfolioUrls,
        bio: body.bio,
      },
    );

    return sendSuccess(reply, application, 'Information response submitted successfully');
  }

  // -------------------------------------------------------------
  // Administrative Application Endpoints
  // -------------------------------------------------------------

  static async listApplications(request: FastifyRequest, reply: FastifyReply) {
    const query = applicationListQuerySchema.parse(request.query ?? {});
    const skip = (query.page - 1) * query.limit;

    const page = await TesterApplicationRepository.listApplicationsPage({
      status: query.status,
      search: query.search,
      skip,
      take: query.limit,
    });

    return sendPaginated(
      reply,
      page.rows,
      page.total,
      query.page,
      query.limit,
      'Tester applications retrieved',
    );
  }

  static async getApplication(request: FastifyRequest, reply: FastifyReply) {
    const { id } = applicationIdParamSchema.parse(request.params);
    const application = await TesterApplicationService.getApplicationDetails(id);

    return sendSuccess(reply, application, 'Tester application details retrieved');
  }

  static async markUnderReview(request: FastifyRequest, reply: FastifyReply) {
    const adminId = request.user.id;
    const { id } = applicationIdParamSchema.parse(request.params);
    const application = await TesterApplicationService.markUnderReview(adminId, id);

    return sendSuccess(reply, application, 'Application marked under review');
  }

  static async requestInfo(request: FastifyRequest, reply: FastifyReply) {
    const adminId = request.user.id;
    const { id } = applicationIdParamSchema.parse(request.params);
    const body = requestInfoSchema.parse(request.body);
    const application = await TesterApplicationService.requestInformation(
      adminId,
      id,
      body.notes,
    );

    return sendSuccess(reply, application, 'Additional information requested');
  }

  static async approve(request: FastifyRequest, reply: FastifyReply) {
    const adminId = request.user.id;
    const { id } = applicationIdParamSchema.parse(request.params);
    const application = await TesterApplicationService.approveApplication(adminId, id);

    return sendSuccess(
      reply,
      application,
      'Tester application approved and verified tester access activated',
    );
  }

  static async reject(request: FastifyRequest, reply: FastifyReply) {
    const adminId = request.user.id;
    const { id } = applicationIdParamSchema.parse(request.params);
    const body = rejectApplicationSchema.parse(request.body);
    const application = await TesterApplicationService.rejectApplication(
      adminId,
      id,
      body.reason,
    );

    return sendSuccess(reply, application, 'Tester application rejected');
  }

  // -------------------------------------------------------------
  // Administrative Tester Management Endpoints
  // -------------------------------------------------------------

  static async listTesters(request: FastifyRequest, reply: FastifyReply) {
    const query = testerListQuerySchema.parse(request.query ?? {});
    const skip = (query.page - 1) * query.limit;

    const page = await TesterApplicationRepository.listTestersPage({
      status: query.status,
      search: query.search,
      skip,
      take: query.limit,
    });

    return sendPaginated(
      reply,
      page.rows,
      page.total,
      query.page,
      query.limit,
      'Testers list retrieved',
    );
  }

  static async suspendTester(request: FastifyRequest, reply: FastifyReply) {
    const adminId = request.user.id;
    const { id } = testerIdParamSchema.parse(request.params);
    const body = suspendTesterSchema.parse(request.body);
    const user = await TesterApplicationService.suspendTester(adminId, id, body.reason);

    return sendSuccess(reply, user, 'Tester access suspended');
  }

  static async revokeTester(request: FastifyRequest, reply: FastifyReply) {
    const adminId = request.user.id;
    const { id } = testerIdParamSchema.parse(request.params);
    const body = revokeTesterSchema.parse(request.body);
    const user = await TesterApplicationService.revokeTester(adminId, id, body.reason);

    return sendSuccess(reply, user, 'Tester access permanently revoked');
  }

  static async reinstateTester(request: FastifyRequest, reply: FastifyReply) {
    const adminId = request.user.id;
    const { id } = testerIdParamSchema.parse(request.params);
    const body = reinstateTesterSchema.parse(request.body ?? {});
    const user = await TesterApplicationService.reinstateTester(adminId, id, body.notes);

    return sendSuccess(reply, user, 'Tester access reinstated');
  }

  /**
   * GET /api/v1/toke/testers/:id
   * Public profile for verified testers only.
   * Returns public professional profile, authoring statistics, and paginated published reviews.
   * Unverified, suspended, or revoked testers return 404.
   * Private contact and applicant data is never returned.
   */
  static async publicTesterProfile(request: FastifyRequest, reply: FastifyReply) {
    const { id } = testerIdParamSchema.parse(request.params);
    const query = publicTesterQuerySchema.parse(request.query ?? {});

    const userDoc = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('users')
      .findOne({ _id: id });
    const user = userDoc
      ? {
          id: String(userDoc._id),
          name: userDoc.name,
          testerStatus: userDoc.testerStatus,
          testerBio: userDoc.testerBio ?? null,
          avatarObjectKey: userDoc.avatarObjectKey ?? null,
        }
      : null;

    if (!user || user.testerStatus !== 'VERIFIED') {
      throw new NotFoundError('Verified tester profile not found');
    }

    const application = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('tester_applications')
      .findOne({ userId: id, status: 'APPROVED' }, { sort: { reviewedAt: -1 } });

    const page = query.page;
    const limit = query.limit;
    const where = {
      testerId: id,
      status: ReviewStatus.PUBLISHED,
      deletedAt: null,
      publishedRevisionId: { $ne: null },
    };
    const reviewCol = (await getMongoDb()).collection<MongoDoc>('product_reviews');
    const [total, reviewDocs] = await Promise.all([
      reviewCol.countDocuments(where),
      reviewCol
        .find(where)
        .sort({ publishedAt: -1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),
    ]);
    const reviews = await Promise.all(
      reviewDocs.map(async (row) => {
        const product = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('products')
          .findOne({ _id: row.productId });
        const productType = product
          ? await (
              await getMongoDb()
            )
              .collection<MongoDoc>('product_types')
              .findOne({ _id: product.productTypeId })
          : null;
        return {
          id: String(row._id),
          overallScore: Number(row.overallScore ?? 0),
          durationSeconds: Number(row.durationSeconds ?? 0),
          videoObjectKey: String(row.videoObjectKey),
          videoUrl: String(row.videoUrl),
          thumbnailUrl: (row.thumbnailUrl as string | null) ?? null,
          dispensaryName: row.dispensaryName ?? null,
          city: row.city ?? null,
          state: row.state ?? null,
          publishedAt: (row.publishedAt as Date | null) ?? null,
          publishedRevisionId: (row.publishedRevisionId as string | null) ?? null,
          product: {
            id: String(product?._id ?? row.productId),
            name: product?.name,
            brandName: product?.brandName,
            productTypeId: product?.productTypeId,
            productType: {
              name: productType?.name,
              slug: productType?.slug,
            },
          },
        };
      }),
    );
    const scoreAgg = {
      _avg: {
        overallScore:
          reviews.length > 0
            ? reviews.reduce((sum, row) => sum + row.overallScore, 0) / reviews.length
            : null,
      },
    };

    const revIds = reviews.flatMap((r) =>
      r.publishedRevisionId ? [r.publishedRevisionId] : [],
    );
    const revisions = revIds.length
      ? await (
          await getMongoDb()
        )
          .collection<MongoDoc>('review_revisions')
          .find({ _id: { $in: revIds } })
          .toArray()
      : [];
    const revMap = new Map(revisions.map((rev) => [String(rev._id), rev]));

    const mappedReviews = await Promise.all(
      reviews.map(async (r) => {
        const rev = r.publishedRevisionId ? revMap.get(r.publishedRevisionId) : null;
        const videoObjectKey =
          (rev?.videoObjectKey as string | undefined) ?? r.videoObjectKey;
        const videoUrl = (rev?.videoUrl as string | undefined) ?? r.videoUrl;
        const thumbnailUrl =
          (rev?.thumbnailUrl as string | null | undefined) ?? r.thumbnailUrl;
        return {
          id: r.id,
          overallScore: Number(rev?.overallScore ?? r.overallScore),
          durationSeconds: Number(rev?.durationSeconds ?? r.durationSeconds),
          videoUrl: await playbackUrlForSubmission(videoObjectKey, videoUrl, {
            audience: 'public',
          }),
          thumbnailUrl: await resolveThumbnailUrl(thumbnailUrl, { audience: 'public' }),
          dispensaryName: rev?.dispensaryName ?? r.dispensaryName,
          city: rev?.city ?? r.city,
          state: rev?.state ?? r.state,
          publishedAt: r.publishedAt?.toISOString() ?? null,
          product: rev
            ? (rev.productSnapshot as unknown as Record<string, unknown>)
            : {
                productId: r.product.id,
                name: r.product.name,
                brandName: r.product.brandName,
                productTypeId: r.product.productTypeId,
                productTypeName: r.product.productType.name,
                productTypeSlug: r.product.productType.slug,
              },
          categoryScores: rev ? (rev.scoresSnapshot as unknown as unknown[]) : [],
        };
      }),
    );

    const averagePublishedScore = scoreAgg._avg.overallScore
      ? Math.round(scoreAgg._avg.overallScore * 10) / 10
      : null;

    const avatarUrl = user.avatarObjectKey
      ? await signedAvatarUrl(user.avatarObjectKey)
      : null;

    return sendSuccess(
      reply,
      {
        id: user.id,
        name: user.name,
        testerBio: user.testerBio,
        avatarUrl,
        isVerified: true,
        experienceYears: application?.experienceYears ?? null,
        preferredProductTypes: application?.preferredProductTypes ?? [],
        totalPublishedReviews: total,
        averagePublishedScore,
        reviews: {
          items: mappedReviews,
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
      'Verified tester profile retrieved successfully',
    );
  }
}
