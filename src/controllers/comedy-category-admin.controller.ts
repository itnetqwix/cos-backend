import { FastifyReply, FastifyRequest } from 'fastify';
import { HTTP_STATUS } from '../config/constants.js';
import {
  comedyCategoryIdParamSchema,
  comedyCategoryPageQuerySchema,
  comedyCategoryStatusSchema,
  createComedyCategorySchema,
  updateComedyCategorySchema,
} from '../schemas/comedy-category-admin.schema.js';
import { ComedyCategoryAdminService } from '../services/comedy-category-admin.service.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';

function idOf(request: FastifyRequest): string {
  return comedyCategoryIdParamSchema.parse(request.params).id;
}

export class ComedyCategoryAdminController {
  static async list(request: FastifyRequest, reply: FastifyReply) {
    const query = comedyCategoryPageQuerySchema.parse(request.query ?? {});
    const result = await ComedyCategoryAdminService.list(query);
    return sendPaginated(
      reply,
      result.items,
      result.totalCount,
      query.page,
      query.limit,
      'Comedy categories retrieved successfully',
    );
  }

  static async create(request: FastifyRequest, reply: FastifyReply) {
    const body = createComedyCategorySchema.parse(request.body);
    const result = await ComedyCategoryAdminService.create(body);
    return sendSuccess(reply, result, 'Comedy category created', HTTP_STATUS.CREATED);
  }

  static async update(request: FastifyRequest, reply: FastifyReply) {
    const body = updateComedyCategorySchema.parse(request.body ?? {});
    const result = await ComedyCategoryAdminService.update(idOf(request), body);
    return sendSuccess(reply, result, 'Comedy category updated');
  }

  static async setStatus(request: FastifyRequest, reply: FastifyReply) {
    const body = comedyCategoryStatusSchema.parse(request.body);
    const result = await ComedyCategoryAdminService.setStatus(idOf(request), body.isActive);
    return sendSuccess(reply, result, 'Comedy category status updated');
  }
}
