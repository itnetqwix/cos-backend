import { FastifyReply, FastifyRequest } from 'fastify';
import {
  approveComedyHighlightSchema,
  comedyCatalogQuerySchema,
  comedyModerationIdParamSchema,
  comedyModerationPageQuerySchema,
  emptyModerationBodySchema,
  rejectComedyHighlightSchema,
} from '../schemas/comedy-moderation.schema.js';
import { ComedyModerationService } from '../services/comedy-moderation.service.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';

function idOf(request: FastifyRequest): string {
  return comedyModerationIdParamSchema.parse(request.params).id;
}

export class ComedyModerationController {
  static async catalog(request: FastifyRequest, reply: FastifyReply) {
    const query = comedyCatalogQuerySchema.parse(request.query ?? {});
    const result = await ComedyModerationService.catalog(query);
    return sendPaginated(
      reply,
      result.items,
      result.totalCount,
      query.page,
      query.limit,
      'Comedy highlights retrieved successfully',
    );
  }

  static async queue(request: FastifyRequest, reply: FastifyReply) {
    const query = comedyModerationPageQuerySchema.parse(request.query ?? {});
    const result = await ComedyModerationService.queue(query);
    return sendPaginated(
      reply,
      result.items,
      result.totalCount,
      query.page,
      query.limit,
      'Comedy moderation queue retrieved successfully',
    );
  }

  static async review(request: FastifyRequest, reply: FastifyReply) {
    const item = await ComedyModerationService.review(idOf(request));
    return sendSuccess(reply, item, 'Comedy highlight retrieved successfully');
  }

  static async history(request: FastifyRequest, reply: FastifyReply) {
    const query = comedyModerationPageQuerySchema.parse(request.query ?? {});
    const result = await ComedyModerationService.history(idOf(request), query);
    return sendPaginated(
      reply,
      result.items,
      result.totalCount,
      query.page,
      query.limit,
      'Comedy moderation history retrieved successfully',
    );
  }

  static async approve(request: FastifyRequest, reply: FastifyReply) {
    const body = approveComedyHighlightSchema.parse(request.body ?? {});
    const result = await ComedyModerationService.approve(
      idOf(request),
      request.user.id,
      body.note,
    );
    return sendSuccess(reply, result, 'Comedy highlight approved');
  }

  static async reject(request: FastifyRequest, reply: FastifyReply) {
    const body = rejectComedyHighlightSchema.parse(request.body);
    const result = await ComedyModerationService.reject(
      idOf(request),
      request.user.id,
      body.reason,
    );
    return sendSuccess(reply, result, 'Comedy highlight rejected');
  }

  static async publish(request: FastifyRequest, reply: FastifyReply) {
    emptyModerationBodySchema.parse(request.body ?? {});
    const result = await ComedyModerationService.publish(idOf(request), request.user.id);
    return sendSuccess(reply, result, 'Comedy highlight published');
  }

  static async unpublish(request: FastifyRequest, reply: FastifyReply) {
    emptyModerationBodySchema.parse(request.body ?? {});
    const result = await ComedyModerationService.unpublish(
      idOf(request),
      request.user.id,
    );
    return sendSuccess(reply, result, 'Comedy highlight unpublished');
  }

  static async feature(request: FastifyRequest, reply: FastifyReply) {
    emptyModerationBodySchema.parse(request.body ?? {});
    const result = await ComedyModerationService.feature(idOf(request), request.user.id);
    return sendSuccess(reply, result, 'Comedy highlight featured');
  }

  static async remove(request: FastifyRequest, reply: FastifyReply) {
    emptyModerationBodySchema.parse(request.body ?? {});
    const result = await ComedyModerationService.remove(idOf(request), request.user.id);
    return sendSuccess(reply, result, 'Comedy highlight removed');
  }

  static async unfeature(request: FastifyRequest, reply: FastifyReply) {
    emptyModerationBodySchema.parse(request.body ?? {});
    const result = await ComedyModerationService.unfeature(
      idOf(request),
      request.user.id,
    );
    return sendSuccess(reply, result, 'Comedy highlight unfeatured');
  }
}
