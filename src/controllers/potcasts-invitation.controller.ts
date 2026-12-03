import { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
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

const lookupSchema = z.object({ email: z.string() });
const inviteSchema = z
  .object({
    userId: z.string().uuid().optional(),
    email: z.string().optional(),
    displayName: z.string().optional(),
  })
  .refine((value) => Boolean(value.userId) || Boolean(value.email && value.displayName), {
    message: 'Confirm an account or an external name and email',
  });

export class PotcastsInvitationController {
  static async lookup(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(lookupSchema, request.body);
    return sendSuccess(
      reply,
      await PotcastsInvitationService.lookup(body.email),
      'Participant lookup completed',
    );
  }

  static async preview(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(z.object({ token: z.string().min(20) }), request.body);
    return sendSuccess(
      reply,
      await PotcastsInvitationService.preview(body.token),
      'Invitation loaded',
    );
  }

  static async listHost(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsInvitationService.listHost(episodeId),
      'Host invitations loaded',
    );
  }

  static async hostAssignments(request: FastifyRequest, reply: FastifyReply) {
    return sendSuccess(
      reply,
      await PotcastsInvitationService.hostAssignments(actor(request).id),
      'Host assignments loaded',
    );
  }

  static async inviteHost(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(inviteSchema, request.body);
    const { episodeId } = request.params as { episodeId: string };
    const data = await PotcastsInvitationService.invite(
      actor(request).id,
      episodeId,
      'HOST',
      body,
    );
    return sendSuccess(reply, data, 'Invitation created', 201);
  }

  static async revokeHost(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId, invitationId } = request.params as {
      episodeId: string;
      invitationId: string;
    };
    return sendSuccess(
      reply,
      await PotcastsInvitationService.revokeHost(invitationId, episodeId),
      'Invitation revoked',
    );
  }

  static async resendHost(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId, invitationId } = request.params as {
      episodeId: string;
      invitationId: string;
    };
    return sendSuccess(
      reply,
      await PotcastsInvitationService.resend(episodeId, invitationId, 'HOST'),
      'Invitation resent',
    );
  }

  static async resendGuest(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId, invitationId } = request.params as {
      episodeId: string;
      invitationId: string;
    };
    return sendSuccess(
      reply,
      await PotcastsInvitationService.resend(episodeId, invitationId, 'GUEST'),
      'Invitation resent',
    );
  }

  static async acceptHost(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(
      z.object({ token: z.string().min(20), displayName: z.string().optional() }),
      request.body,
    );
    const data = await PotcastsInvitationService.acceptHostToken(
      body.token,
      request.user ?? null,
      body.displayName,
    );
    return sendSuccess(reply, data, 'Host waiting room joined', 201);
  }

  static async acceptHostAccount(request: FastifyRequest, reply: FastifyReply) {
    const { invitationId } = request.params as { invitationId: string };
    const data = await PotcastsInvitationService.acceptHostByAccount(
      actor(request),
      invitationId,
    );
    return sendSuccess(reply, data, 'Host waiting room joined', 201);
  }

  static async hostStatus(request: FastifyRequest, reply: FastifyReply) {
    const header = request.headers['x-potcasts-host-session'];
    const token = Array.isArray(header) ? header[0] : header;
    if (!token) throw new UnauthorizedError('A host session is required');
    return sendSuccess(
      reply,
      await PotcastsInvitationService.hostStatus(token),
      'Host waiting room loaded',
    );
  }

  static async decideHost(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(
      z.object({
        decision: z.enum(['APPROVE', 'REJECT']),
        reason: z.string().optional(),
      }),
      request.body,
    );
    const { joinId } = request.params as { joinId: string };
    return sendSuccess(
      reply,
      await PotcastsInvitationService.decideHost(
        actor(request),
        joinId,
        body.decision,
        body.reason,
      ),
      'Host review recorded',
    );
  }
}
