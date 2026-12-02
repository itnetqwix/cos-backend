import { FastifyInstance, FastifySchema } from 'fastify';
import { Role } from '@prisma/client';
import { PotcastsBroadcastController } from '../controllers/potcasts-broadcast.controller.js';
import { authorizeRoles } from '../middleware/auth.middleware.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from '../schemas/auth.schema.js';

const idParams = {
  type: 'object',
  required: ['episodeId'],
  properties: { episodeId: { type: 'string', format: 'uuid' } },
};

function ok(message: string): FastifySchema {
  return {
    tags: ['POTCasts'],
    params: idParams,
    response: {
      200: swaggerSuccessEnvelope(
        { type: 'object', additionalProperties: true },
        message,
      ),
      400: swaggerErrorEnvelope('Validation failed'),
      401: swaggerErrorEnvelope('Unauthorized'),
      403: swaggerErrorEnvelope('Forbidden'),
      404: swaggerErrorEnvelope('Not found'),
      409: swaggerErrorEnvelope('Conflict'),
      503: swaggerErrorEnvelope('Live delivery is not configured'),
    },
  };
}

export async function registerPotcastsBroadcastRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const admin = [fastify.authenticate, authorizeRoles(Role.ADMIN)];
  fastify.get(
    '/potcasts/admin/episodes/:episodeId/broadcast',
    { preHandler: admin, schema: ok('Broadcast loaded') },
    PotcastsBroadcastController.admin,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/broadcast/retry',
    { preHandler: admin, schema: ok('Broadcast retry requested') },
    PotcastsBroadcastController.retry,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/broadcast/reconcile',
    { preHandler: admin, schema: ok('Broadcast reconciled') },
    PotcastsBroadcastController.reconcile,
  );
  fastify.get(
    '/potcasts/episodes/:episodeId/live',
    { schema: ok('Live broadcast ready') },
    PotcastsBroadcastController.live,
  );
  fastify.post(
    '/potcasts/livekit/broadcast-webhook',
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
    PotcastsBroadcastController.webhook,
  );
}
