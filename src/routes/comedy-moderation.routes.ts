import { FastifyInstance } from 'fastify';
import { Role } from '@prisma/client';
import { ComedyModerationController } from '../controllers/comedy-moderation.controller.js';
import { authorizeRoles } from '../middleware/auth.middleware.js';
import {
  approveComedyHighlightSwaggerSchema,
  featureComedyHighlightSwaggerSchema,
  getComedyHighlightReviewSwaggerSchema,
  listComedyCatalogSwaggerSchema,
  listComedyModerationHistorySwaggerSchema,
  listComedyModerationQueueSwaggerSchema,
  publishComedyHighlightSwaggerSchema,
  rejectComedyHighlightSwaggerSchema,
  removeComedyHighlightSwaggerSchema,
  unfeatureComedyHighlightSwaggerSchema,
  unpublishComedyHighlightSwaggerSchema,
} from '../schemas/comedy-moderation.schema.js';

export async function registerComedyModerationRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const admin = { onRequest: [fastify.authenticate, authorizeRoles(Role.ADMIN)] };

  fastify.get(
    '/admin/comedy/highlights',
    { ...admin, schema: listComedyCatalogSwaggerSchema },
    ComedyModerationController.catalog,
  );
  fastify.post(
    '/admin/comedy/highlights/:id/remove',
    { ...admin, schema: removeComedyHighlightSwaggerSchema },
    ComedyModerationController.remove,
  );
  fastify.get(
    '/admin/comedy/highlights/queue',
    { ...admin, schema: listComedyModerationQueueSwaggerSchema },
    ComedyModerationController.queue,
  );
  fastify.get(
    '/admin/comedy/highlights/:id',
    { ...admin, schema: getComedyHighlightReviewSwaggerSchema },
    ComedyModerationController.review,
  );
  fastify.get(
    '/admin/comedy/highlights/:id/history',
    { ...admin, schema: listComedyModerationHistorySwaggerSchema },
    ComedyModerationController.history,
  );
  fastify.post(
    '/admin/comedy/highlights/:id/approve',
    { ...admin, schema: approveComedyHighlightSwaggerSchema },
    ComedyModerationController.approve,
  );
  fastify.post(
    '/admin/comedy/highlights/:id/reject',
    { ...admin, schema: rejectComedyHighlightSwaggerSchema },
    ComedyModerationController.reject,
  );
  fastify.post(
    '/admin/comedy/highlights/:id/publish',
    { ...admin, schema: publishComedyHighlightSwaggerSchema },
    ComedyModerationController.publish,
  );
  fastify.post(
    '/admin/comedy/highlights/:id/unpublish',
    { ...admin, schema: unpublishComedyHighlightSwaggerSchema },
    ComedyModerationController.unpublish,
  );
  fastify.post(
    '/admin/comedy/highlights/:id/feature',
    { ...admin, schema: featureComedyHighlightSwaggerSchema },
    ComedyModerationController.feature,
  );
  fastify.post(
    '/admin/comedy/highlights/:id/unfeature',
    { ...admin, schema: unfeatureComedyHighlightSwaggerSchema },
    ComedyModerationController.unfeature,
  );
}
