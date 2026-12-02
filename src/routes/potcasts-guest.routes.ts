import { FastifyInstance, FastifySchema } from 'fastify';
import { Role } from '@prisma/client';
import { PotcastsGuestController } from '../controllers/potcasts-guest.controller.js';
import { authenticateOptional, authorizeRoles } from '../middleware/auth.middleware.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from '../schemas/auth.schema.js';

function ok(message: string, dataSchema?: Record<string, unknown>): FastifySchema {
  return {
    tags: ['POTCasts'],
    response: {
      200: swaggerSuccessEnvelope(
        dataSchema ?? { type: 'object', additionalProperties: true },
        message,
      ),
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

const listData = { type: 'array', items: { type: 'object', additionalProperties: true } };

export async function registerPotcastsGuestRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const admin = [fastify.authenticate, authorizeRoles(Role.ADMIN)];
  const signedIn = [fastify.authenticate];

  fastify.post(
    '/potcasts/admin/episodes/:episodeId/guest-invitations',
    { preHandler: admin, schema: ok('Invitation created') },
    PotcastsGuestController.invite,
  );
  fastify.get(
    '/potcasts/admin/episodes/:episodeId/guest',
    { preHandler: admin, schema: ok('Guest status loaded') },
    PotcastsGuestController.list,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/guest-invitations/:invitationId/revoke',
    { preHandler: admin, schema: ok('Invitation revoked') },
    PotcastsGuestController.revoke,
  );
  fastify.post(
    '/potcasts/guest/join',
    { preHandler: [authenticateOptional], schema: ok('Waiting room joined') },
    PotcastsGuestController.redeem,
  );
  fastify.get(
    '/potcasts/guest/join',
    { schema: ok('Waiting room loaded') },
    PotcastsGuestController.status,
  );
  fastify.post(
    '/potcasts/guest/join-requests/:joinId/decision',
    { preHandler: signedIn, schema: ok('Guest review recorded') },
    PotcastsGuestController.decide,
  );
  fastify.get(
    '/potcasts/host/waiting',
    { preHandler: signedIn, schema: ok('Waiting guests loaded', listData) },
    PotcastsGuestController.hostQueue,
  );
}
