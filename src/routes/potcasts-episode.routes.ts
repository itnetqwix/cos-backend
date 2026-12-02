import { FastifyInstance, FastifySchema } from 'fastify';
import { Role } from '@prisma/client';
import { PotcastsEpisodeController } from '../controllers/potcasts-episode.controller.js';
import { authorizeRoles } from '../middleware/auth.middleware.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from '../schemas/auth.schema.js';

const idParams = {
  type: 'object',
  required: ['episodeId'],
  properties: { episodeId: { type: 'string', format: 'uuid' } },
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

const listData = {
  type: 'array',
  items: { type: 'object', additionalProperties: true },
};

export async function registerPotcastsEpisodeRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const admin = [fastify.authenticate, authorizeRoles(Role.ADMIN)];

  fastify.get(
    '/potcasts/admin/episodes',
    { preHandler: admin, schema: ok('Episodes loaded', listData) },
    PotcastsEpisodeController.list,
  );
  fastify.post(
    '/potcasts/admin/episodes',
    { preHandler: admin, schema: ok('Episode created') },
    PotcastsEpisodeController.create,
  );
  fastify.get(
    '/potcasts/admin/hosts/eligible',
    { preHandler: admin, schema: ok('Eligible hosts loaded', listData) },
    PotcastsEpisodeController.eligibleHosts,
  );
  fastify.get(
    '/potcasts/admin/episodes/:episodeId',
    { preHandler: admin, schema: { ...ok('Episode loaded'), params: idParams } },
    PotcastsEpisodeController.get,
  );
  fastify.patch(
    '/potcasts/admin/episodes/:episodeId',
    { preHandler: admin, schema: { ...ok('Episode updated'), params: idParams } },
    PotcastsEpisodeController.update,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/cancel',
    { preHandler: admin, schema: { ...ok('Episode cancelled'), params: idParams } },
    PotcastsEpisodeController.cancel,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/host',
    { preHandler: admin, schema: { ...ok('Host assigned'), params: idParams } },
    PotcastsEpisodeController.assignHost,
  );
}
