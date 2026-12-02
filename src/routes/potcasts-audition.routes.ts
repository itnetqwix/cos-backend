import { FastifyInstance, FastifySchema } from 'fastify';
import { Role } from '@prisma/client';
import { PotcastsAuditionController } from '../controllers/potcasts-audition.controller.js';
import { authorizeRoles, requireActiveCreator } from '../middleware/auth.middleware.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from '../schemas/auth.schema.js';

const idParams = {
  type: 'object',
  required: ['applicationId'],
  properties: { applicationId: { type: 'string', format: 'uuid' } },
};

const listData = {
  type: 'array',
  items: { type: 'object', additionalProperties: true },
};

function ok(
  message: string,
  dataSchema: Record<string, unknown> = { type: 'object', additionalProperties: true },
): FastifySchema {
  return {
    tags: ['POTCasts'],
    response: {
      200: swaggerSuccessEnvelope(dataSchema, message),
      201: swaggerSuccessEnvelope(
        { type: 'object', additionalProperties: true },
        message,
      ),
      400: swaggerErrorEnvelope('Validation failed'),
      401: swaggerErrorEnvelope('Unauthorized'),
      403: swaggerErrorEnvelope('Forbidden'),
      404: swaggerErrorEnvelope('Not found'),
      409: swaggerErrorEnvelope('Conflict'),
    },
  };
}

export async function registerPotcastsAuditionRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const creator = [
    fastify.authenticate,
    authorizeRoles(Role.CREATOR),
    requireActiveCreator,
  ];
  const admin = [fastify.authenticate, authorizeRoles(Role.ADMIN)];
  const signedIn = [fastify.authenticate];

  fastify.get(
    '/potcasts/auditions/eligibility',
    { preHandler: creator, schema: ok('Eligibility loaded') },
    PotcastsAuditionController.eligibility,
  );
  fastify.get(
    '/potcasts/auditions/mine',
    { preHandler: creator, schema: ok('Applications loaded', listData) },
    PotcastsAuditionController.mine,
  );
  fastify.get(
    '/potcasts/auditions/notices',
    { preHandler: creator, schema: ok('Notices loaded', listData) },
    PotcastsAuditionController.notices,
  );
  fastify.post(
    '/potcasts/auditions',
    { preHandler: creator, schema: ok('Application submitted') },
    PotcastsAuditionController.submit,
  );
  fastify.post(
    '/potcasts/auditions/:applicationId/resubmit',
    {
      preHandler: creator,
      schema: { ...ok('Application resubmitted'), params: idParams },
    },
    PotcastsAuditionController.resubmit,
  );
  fastify.post(
    '/potcasts/auditions/:applicationId/media/presign',
    { preHandler: creator, schema: { ...ok('Upload URL issued'), params: idParams } },
    PotcastsAuditionController.presign,
  );
  fastify.post(
    '/potcasts/auditions/:applicationId/media/confirm',
    { preHandler: creator, schema: { ...ok('Audition file stored'), params: idParams } },
    PotcastsAuditionController.confirm,
  );
  fastify.get(
    '/potcasts/auditions/media/:materialId/url',
    { preHandler: signedIn, schema: ok('Playback URL issued') },
    PotcastsAuditionController.mediaUrl,
  );
  fastify.get(
    '/potcasts/admin/auditions',
    { preHandler: admin, schema: ok('Applications loaded', listData) },
    PotcastsAuditionController.adminList,
  );
  fastify.get(
    '/potcasts/admin/auditions/:applicationId',
    { preHandler: admin, schema: { ...ok('Application loaded'), params: idParams } },
    PotcastsAuditionController.adminGet,
  );
  fastify.post(
    '/potcasts/admin/auditions/:applicationId/review',
    { preHandler: admin, schema: { ...ok('Review recorded'), params: idParams } },
    PotcastsAuditionController.review,
  );
}
