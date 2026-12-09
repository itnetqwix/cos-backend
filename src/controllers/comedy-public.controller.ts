import { FastifyReply, FastifyRequest } from 'fastify';
import {
  comedyHighlightIdParamSchema,
  featuredComedyHighlightsQuerySchema,
  listComedyHighlightsQuerySchema,
} from '../schemas/comedy-public.schema.js';
import { ComedyPublicService } from '../services/comedy-public.service.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';

function viewerId(request: FastifyRequest): string | null {
  return request.user?.id ?? null;
}

export class ComedyPublicController {
  static async list(request: FastifyRequest, reply: FastifyReply) {
    const query = listComedyHighlightsQuerySchema.parse(request.query ?? {});
    const result = await ComedyPublicService.list(query, viewerId(request));
    return sendPaginated(
      reply,
      result.items,
      result.totalCount,
      result.page,
      result.limit,
      'Comedy highlights retrieved successfully',
    );
  }

  static async featured(request: FastifyRequest, reply: FastifyReply) {
    const query = featuredComedyHighlightsQuerySchema.parse(request.query ?? {});
    const result = await ComedyPublicService.featured(query.limit, viewerId(request));
    return sendSuccess(reply, result, 'Featured comedy highlights retrieved successfully');
  }

  static async categories(_request: FastifyRequest, reply: FastifyReply) {
    const result = await ComedyPublicService.categories();
    return sendSuccess(reply, result, 'Comedy categories retrieved successfully');
  }

  static async detail(request: FastifyRequest, reply: FastifyReply) {
    const params = comedyHighlightIdParamSchema.parse(request.params);
    const item = await ComedyPublicService.detail(params.id, viewerId(request));
    return sendSuccess(reply, item, 'Comedy highlight retrieved successfully');
  }
}
