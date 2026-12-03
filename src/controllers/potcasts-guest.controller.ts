import { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { PotcastsGuestService } from '../services/potcasts-guest.service.js';
import { PotcastsInvitationService } from '../services/potcasts-invitation.service.js';
import { sendSuccess, UnauthorizedError, ValidationError } from '../utils/response.js';

function actor(request: FastifyRequest) {
  if (!request.user) throw new UnauthorizedError('Unauthorized: Authentication required');
  return request.user;
}

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new ValidationError('Validation failed', result.error.flatten());
  return result.data;
}

const inviteSchema = z
  .object({
    userId: z.string().uuid().optional(),
    email: z.string().optional(),
    displayName: z.string().optional(),
  })
  .refine((value) => Boolean(value.userId) || Boolean(value.email && value.displayName), {
    message: 'Confirm an account or an external name and email',
  });
const redeemSchema = z.object({
  token: z.string().min(20),
  displayName: z.string(),
  contactEmail: z.string().optional(),
});
const decideSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().optional(),
});

export class PotcastsGuestController {
  static async invite(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(inviteSchema, request.body);
    const { episodeId } = request.params as { episodeId: string };
    const data = await PotcastsInvitationService.invite(
      actor(request).id,
      episodeId,
      'GUEST',
      body,
    );
    return sendSuccess(reply, data, 'Invitation created', 201);
  }

  static async list(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsGuestService.list(episodeId),
      'Guest status loaded',
    );
  }

  static async revoke(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId, invitationId } = request.params as {
      episodeId: string;
      invitationId: string;
    };
    const data = await PotcastsGuestService.revoke(invitationId, episodeId);
    return sendSuccess(reply, data, 'Invitation revoked');
  }

  static async redeem(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(redeemSchema, request.body);
    const data = await PotcastsGuestService.redeem(
      body.token,
      request.user ?? null,
      body.displayName,
      body.contactEmail,
    );
    return sendSuccess(reply, data, 'Waiting room joined', 201);
  }

  static async status(request: FastifyRequest, reply: FastifyReply) {
    const header = request.headers['x-potcasts-guest-session'];
    const token = Array.isArray(header) ? header[0] : header;
    if (!token) throw new UnauthorizedError('A guest session is required');
    return sendSuccess(
      reply,
      await PotcastsGuestService.status(token),
      'Waiting room loaded',
    );
  }

  static async decide(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(decideSchema, request.body);
    const { joinId } = request.params as { joinId: string };
    const data = await PotcastsGuestService.decide(
      actor(request),
      joinId,
      body.decision,
      body.reason,
    );
    return sendSuccess(reply, data, 'Guest review recorded');
  }

  static async assignments(request: FastifyRequest, reply: FastifyReply) {
    return sendSuccess(
      reply,
      await PotcastsGuestService.assignments(actor(request).id),
      'Guest assignments loaded',
    );
  }

  static async acceptAccount(request: FastifyRequest, reply: FastifyReply) {
    const { invitationId } = request.params as { invitationId: string };
    return sendSuccess(
      reply,
      await PotcastsGuestService.acceptByAccount(actor(request), invitationId),
      'Guest waiting room joined',
      201,
    );
  }

  static async hostQueue(request: FastifyRequest, reply: FastifyReply) {
    return sendSuccess(
      reply,
      await PotcastsGuestService.hostQueue(actor(request).id),
      'Waiting guests loaded',
    );
  }
}
