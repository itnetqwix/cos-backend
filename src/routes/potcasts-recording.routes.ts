import { FastifyInstance, FastifySchema } from 'fastify';
import { Role } from '@prisma/client';
import { PotcastsRecordingController } from '../controllers/potcasts-recording.controller.js';
import { authorizeRoles } from '../middleware/auth.middleware.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from '../schemas/auth.schema.js';

const idParams = {
  type: 'object',
  required: ['episodeId'],
  properties: { episodeId: { type: 'string', format: 'uuid' } },
};

const recordOrNull = {
  anyOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }],
};

function ok(
  message: string,
  dataSchema: Record<string, unknown> = { type: 'object', additionalProperties: true },
): FastifySchema {
  return {
    tags: ['POTCasts'],
    params: idParams,
    response: {
      200: swaggerSuccessEnvelope(dataSchema, message),
      400: swaggerErrorEnvelope('Validation failed'),
      401: swaggerErrorEnvelope('Unauthorized'),
      403: swaggerErrorEnvelope('Forbidden'),
      404: swaggerErrorEnvelope('Not found'),
      409: swaggerErrorEnvelope('Conflict'),
      503: swaggerErrorEnvelope('Recording is not configured'),
    },
  };
}

export async function registerPotcastsRecordingRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const admin = [fastify.authenticate, authorizeRoles(Role.ADMIN)];

  fastify.get(
    '/potcasts/admin/episodes/:episodeId/recording',
    { preHandler: admin, schema: ok('Recording loaded', recordOrNull) },
    PotcastsRecordingController.admin,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/recording/retry',
    { preHandler: admin, schema: ok('Recording retry requested') },
    PotcastsRecordingController.retry,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/recording/reconcile',
    { preHandler: admin, schema: ok('Recording reconciled') },
    PotcastsRecordingController.reconcile,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/replay/publish',
    { preHandler: admin, schema: ok('Replay published') },
    PotcastsRecordingController.publish,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/replay/unpublish',
    { preHandler: admin, schema: ok('Replay unpublished') },
    PotcastsRecordingController.unpublish,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/replay/restrict',
    { preHandler: admin, schema: ok('Replay restricted') },
    PotcastsRecordingController.restrict,
  );
  fastify.get(
    '/potcasts/episodes/:episodeId/replay',
    { schema: ok('Replay ready') },
    PotcastsRecordingController.replay,
  );
  fastify.post(
    '/potcasts/livekit/egress-webhook',
    {
      schema: {
        tags: ['POTCasts'],
        response: {
          200: swaggerSuccessEnvelope(
            { type: 'object', additionalProperties: true },
            'Webhook received',
          ),
          401: swaggerErrorEnvelope('Invalid LiveKit webhook signature'),
        },
      },
    },
    PotcastsRecordingController.webhook,
  );
}
