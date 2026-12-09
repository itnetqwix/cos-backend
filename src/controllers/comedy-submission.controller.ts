import { FastifyReply, FastifyRequest } from 'fastify';
import { HTTP_STATUS } from '../config/constants.js';
import {
  adminComedySubmissionBodySchema,
  comedySubmissionBodySchema,
  comedySubmissionIdParamSchema,
  comedySubmissionPatchSchema,
  comedyThumbnailPresignSchema,
  creatorSubmissionListQuerySchema,
} from '../schemas/comedy-submission.schema.js';
import { ComedySubmissionService } from '../services/comedy-submission.service.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';

export class ComedySubmissionController {
  static async presign(request: FastifyRequest, reply: FastifyReply) {
    const body = comedyThumbnailPresignSchema.parse(request.body ?? {});
    const result = await ComedySubmissionService.presignThumbnail(
      request.user.id,
      body.contentType,
    );
    return sendSuccess(reply, result, 'Thumbnail upload prepared');
  }

  static async create(request: FastifyRequest, reply: FastifyReply) {
    const body = comedySubmissionBodySchema.parse(request.body);
    const result = await ComedySubmissionService.createAsCreator(request.user.id, body);
    return sendSuccess(reply, result, 'Comedy highlight submitted', HTTP_STATUS.CREATED);
  }

  static async listMine(request: FastifyRequest, reply: FastifyReply) {
    const query = creatorSubmissionListQuerySchema.parse(request.query ?? {});
    const result = await ComedySubmissionService.listOwn(request.user.id, query);
    return sendPaginated(
      reply,
      result.items,
      result.totalCount,
      result.page,
      result.limit,
      'Comedy submissions retrieved successfully',
    );
  }

  static async getMine(request: FastifyRequest, reply: FastifyReply) {
    const params = comedySubmissionIdParamSchema.parse(request.params);
    const result = await ComedySubmissionService.getOwn(request.user.id, params.id);
    return sendSuccess(reply, result, 'Comedy submission retrieved successfully');
  }

  static async updateMine(request: FastifyRequest, reply: FastifyReply) {
    const params = comedySubmissionIdParamSchema.parse(request.params);
    const body = comedySubmissionPatchSchema.parse(request.body ?? {});
    const result = await ComedySubmissionService.updateOwn(request.user.id, params.id, body);
    return sendSuccess(reply, result, 'Comedy submission updated');
  }

  static async createAsAdmin(request: FastifyRequest, reply: FastifyReply) {
    const body = adminComedySubmissionBodySchema.parse(request.body);
    const result = await ComedySubmissionService.createAsAdmin(request.user.id, body);
    return sendSuccess(reply, result, 'Comedy highlight submitted', HTTP_STATUS.CREATED);
  }

  static async updateAsAdmin(request: FastifyRequest, reply: FastifyReply) {
    const params = comedySubmissionIdParamSchema.parse(request.params);
    const body = comedySubmissionPatchSchema.parse(request.body ?? {});
    const result = await ComedySubmissionService.updateAsAdmin(request.user.id, params.id, body);
    return sendSuccess(reply, result, 'Comedy highlight updated');
  }
}
