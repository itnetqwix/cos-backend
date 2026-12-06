import { FastifyInstance, FastifySchema } from 'fastify';
import { PotcastsSessionController } from '../controllers/potcasts-session.controller.js';
import { authenticateOptional } from '../middleware/auth.middleware.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from '../schemas/auth.schema.js';

function ok(message: string): FastifySchema {
  return {
    tags: ['POTCasts'],
    response: {
      200: swaggerSuccessEnvelope(
        { type: 'object', additionalProperties: true },
        message,
      ),
      201: swaggerSuccessEnvelope(
        { type: 'object', additionalProperties: true },
        message,
      ),
      400: swaggerErrorEnvelope('Validation failed'),
      401: swaggerErrorEnvelope('Unauthorized'),
      403: swaggerErrorEnvelope('Forbidden'),
      409: swaggerErrorEnvelope('Conflict'),
      503: swaggerErrorEnvelope('LiveKit is not configured'),
    },
  };
}

export async function registerPotcastsSessionRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const signedIn = [fastify.authenticate];

  fastify.get(
    '/potcasts/consent',
    { schema: ok('Consent text loaded') },
    PotcastsSessionController.consentText,
  );
  fastify.get(
    '/potcasts/sessions/:episodeId',
    { preHandler: signedIn, schema: ok('Session loaded') },
    PotcastsSessionController.get,
  );
  fastify.post(
    '/potcasts/sessions/:episodeId/prepare',
    { preHandler: signedIn, schema: ok('Session prepared') },
    PotcastsSessionController.prepare,
  );
  fastify.post(
    '/potcasts/sessions/:episodeId/consent',
    { preHandler: [authenticateOptional], schema: ok('Consent recorded') },
    PotcastsSessionController.accept,
  );
  fastify.post(
    '/potcasts/sessions/:episodeId/start',
    { preHandler: signedIn, schema: ok('Session started') },
    PotcastsSessionController.start,
  );
  fastify.post(
    '/potcasts/sessions/:episodeId/end',
    { preHandler: [authenticateOptional], schema: ok('Session ended') },
    PotcastsSessionController.end,
  );
  fastify.post(
    '/potcasts/sessions/:episodeId/interrupt',
    { preHandler: signedIn, schema: ok('Session interrupted') },
    PotcastsSessionController.interrupt,
  );
  fastify.post(
    '/potcasts/sessions/:episodeId/token',
    { preHandler: [authenticateOptional], schema: ok('Live token issued') },
    PotcastsSessionController.token,
  );
}
