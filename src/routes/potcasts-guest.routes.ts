import { FastifyInstance, FastifySchema } from 'fastify';
import { Role } from '@prisma/client';
import { PotcastsGuestController } from '../controllers/potcasts-guest.controller.js';
import { PotcastsInvitationController } from '../controllers/potcasts-invitation.controller.js';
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
      503: swaggerErrorEnvelope('Unavailable'),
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
    '/potcasts/admin/participants/lookup',
    { preHandler: admin, schema: ok('Participant lookup completed') },
    PotcastsInvitationController.lookup,
  );
  fastify.post(
    '/potcasts/join/preview',
    { schema: ok('Invitation loaded') },
    PotcastsInvitationController.preview,
  );
  fastify.get(
    '/potcasts/admin/episodes/:episodeId/host',
    { preHandler: admin, schema: ok('Host invitations loaded') },
    PotcastsInvitationController.listHost,
  );
  fastify.get(
    '/potcasts/host/assignments',
    { preHandler: signedIn, schema: ok('Host assignments loaded') },
    PotcastsInvitationController.hostAssignments,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/host-invitations',
    { preHandler: admin, schema: ok('Invitation created') },
    PotcastsInvitationController.inviteHost,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/host-invitations/:invitationId/revoke',
    { preHandler: admin, schema: ok('Invitation revoked') },
    PotcastsInvitationController.revokeHost,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/host-invitations/:invitationId/resend',
    { preHandler: admin, schema: ok('Invitation resent') },
    PotcastsInvitationController.resendHost,
  );
  fastify.post(
    '/potcasts/admin/episodes/:episodeId/guest-invitations/:invitationId/resend',
    { preHandler: admin, schema: ok('Invitation resent') },
    PotcastsInvitationController.resendGuest,
  );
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
  fastify.get(
    '/potcasts/guest/assignments',
    { preHandler: signedIn, schema: ok('Guest assignments loaded') },
    PotcastsGuestController.assignments,
  );
  fastify.post(
    '/potcasts/guest/invitations/:invitationId/accept',
    { preHandler: signedIn, schema: ok('Guest waiting room joined') },
    PotcastsGuestController.acceptAccount,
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
  fastify.post(
    '/potcasts/host/join',
    { preHandler: [authenticateOptional], schema: ok('Host waiting room joined') },
    PotcastsInvitationController.acceptHost,
  );
  fastify.get(
    '/potcasts/host/join',
    { schema: ok('Host waiting room loaded') },
    PotcastsInvitationController.hostStatus,
  );
  fastify.post(
    '/potcasts/host/invitations/:invitationId/accept',
    { preHandler: signedIn, schema: ok('Host waiting room joined') },
    PotcastsInvitationController.acceptHostAccount,
  );
  fastify.post(
    '/potcasts/host/join-requests/:joinId/decision',
    { preHandler: admin, schema: ok('Host review recorded') },
    PotcastsInvitationController.decideHost,
  );
  fastify.get(
    '/potcasts/host/waiting',
    { preHandler: signedIn, schema: ok('Waiting guests loaded', listData) },
    PotcastsGuestController.hostQueue,
  );
}
