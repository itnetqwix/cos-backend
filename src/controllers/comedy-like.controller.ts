import { FastifyReply, FastifyRequest } from 'fastify';
import { comedyHighlightIdParamSchema } from '../schemas/comedy-public.schema.js';
import { ComedyLikeService } from '../services/comedy-like.service.js';
import { sendSuccess } from '../utils/response.js';

export class ComedyLikeController {
  static async like(request: FastifyRequest, reply: FastifyReply) {
    const params = comedyHighlightIdParamSchema.parse(request.params);
    const result = await ComedyLikeService.like(params.id, request.user.id);
    return sendSuccess(reply, result, 'Comedy highlight liked');
  }

  static async unlike(request: FastifyRequest, reply: FastifyReply) {
    const params = comedyHighlightIdParamSchema.parse(request.params);
    const result = await ComedyLikeService.unlike(params.id, request.user.id);
    return sendSuccess(reply, result, 'Comedy highlight unliked');
  }
}
