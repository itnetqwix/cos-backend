import { FastifyReply, FastifyRequest } from 'fastify';
import { HTTP_STATUS } from '../config/constants.js';
import { datingActorId } from './dating-profile.controller.js';
import { DatingMembershipService } from '../services/dating-membership.service.js';
import { DatingSaveService } from '../services/dating-save.service.js';
import { DatingMatchService } from '../services/dating-match.service.js';
import { sendSuccess } from '../utils/response.js';
import { z } from 'zod';

const activateSchema = z
  .object({
    tier: z.enum(['GROOVE', 'BLOOM', 'COSMIC', 'FOUNDING']),
    duration: z.enum(['1w', '1m', '3m', '6m', '1y']),
  })
  .strict();

const saveSchema = z.object({ profileId: z.string().uuid() }).strict();
const saveParamSchema = z.object({ id: z.string().uuid() });

export class DatingMembershipController {
  static async catalog(request: FastifyRequest, reply: FastifyReply) {
    const query = request.query as { country?: string; locale?: string };
    return sendSuccess(
      reply,
      DatingMembershipService.catalog(query.country, query.locale),
      'Membership plans retrieved',
      HTTP_STATUS.OK,
    );
  }

  static async mine(request: FastifyRequest, reply: FastifyReply) {
    const data = await DatingMembershipService.mine(datingActorId(request));
    return sendSuccess(reply, data, 'Membership retrieved', HTTP_STATUS.OK);
  }

  static async activate(request: FastifyRequest, reply: FastifyReply) {
    const body = activateSchema.parse(request.body ?? {});
    const data = await DatingMembershipService.activate(datingActorId(request), body);
    return sendSuccess(reply, data, 'Test plan activated', HTTP_STATUS.OK);
  }

  static async listSaves(request: FastifyRequest, reply: FastifyReply) {
    const data = await DatingSaveService.list(datingActorId(request));
    return sendSuccess(reply, data, 'Saved profiles retrieved', HTTP_STATUS.OK);
  }

  static async save(request: FastifyRequest, reply: FastifyReply) {
    const body = saveSchema.parse(request.body ?? {});
    const data = await DatingSaveService.save(datingActorId(request), body.profileId);
    return sendSuccess(reply, data, 'Profile saved', HTTP_STATUS.CREATED);
  }

  static async unsave(request: FastifyRequest, reply: FastifyReply) {
    const { id } = saveParamSchema.parse(request.params);
    const data = await DatingSaveService.remove(datingActorId(request), id);
    return sendSuccess(reply, data, 'Saved profile removed', HTTP_STATUS.OK);
  }

  static async rewind(request: FastifyRequest, reply: FastifyReply) {
    const data = await DatingMatchService.rewind(datingActorId(request));
    return sendSuccess(reply, data, 'Last skip restored', HTTP_STATUS.OK);
  }
}
