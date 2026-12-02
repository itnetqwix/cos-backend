import { FastifyReply, FastifyRequest } from 'fastify';
import { PotcastsAuditionStatus } from '@prisma/client';
import { z } from 'zod';
import { PotcastsAuditionService } from '../services/potcasts-audition.service.js';
import { sendSuccess, UnauthorizedError, ValidationError } from '../utils/response.js';

function actor(request: FastifyRequest) {
  if (!request.user) throw new UnauthorizedError('Unauthorized: Authentication required');
  return request.user;
}

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ValidationError('Validation failed', result.error.flatten());
  }
  return result.data;
}

const submitSchema = z.object({
  contestId: z.string().uuid(),
  statement: z.string(),
});

const statementSchema = z.object({ statement: z.string() });

const presignSchema = z.object({
  contentType: z.string(),
  byteSize: z.number().int(),
});

const confirmSchema = z.object({ objectKey: z.string().min(1) });

const reviewSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_INFORMATION']),
  feedback: z.string(),
});

const statusSchema = z.enum(['SUBMITTED', 'NEEDS_INFORMATION', 'APPROVED', 'REJECTED']);

function decisionStatus(decision: 'APPROVE' | 'REJECT' | 'REQUEST_INFORMATION') {
  if (decision === 'APPROVE') return PotcastsAuditionStatus.APPROVED;
  if (decision === 'REJECT') return PotcastsAuditionStatus.REJECTED;
  return PotcastsAuditionStatus.NEEDS_INFORMATION;
}

export class PotcastsAuditionController {
  static async eligibility(request: FastifyRequest, reply: FastifyReply) {
    const data = await PotcastsAuditionService.eligibility(actor(request).id);
    return sendSuccess(reply, data, 'Eligibility loaded');
  }

  static async mine(request: FastifyRequest, reply: FastifyReply) {
    const data = await PotcastsAuditionService.listMine(actor(request).id);
    return sendSuccess(reply, data, 'Applications loaded');
  }

  static async notices(request: FastifyRequest, reply: FastifyReply) {
    const data = await PotcastsAuditionService.listNotices(actor(request).id);
    return sendSuccess(reply, data, 'Notices loaded');
  }

  static async submit(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(submitSchema, request.body);
    const data = await PotcastsAuditionService.submit(
      actor(request).id,
      body.contestId,
      body.statement,
    );
    return sendSuccess(reply, data, 'Application submitted', 201);
  }

  static async resubmit(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(statementSchema, request.body);
    const { applicationId } = request.params as { applicationId: string };
    const data = await PotcastsAuditionService.resubmit(
      actor(request).id,
      applicationId,
      body.statement,
    );
    return sendSuccess(reply, data, 'Application resubmitted');
  }

  static async presign(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(presignSchema, request.body);
    const { applicationId } = request.params as { applicationId: string };
    const data = await PotcastsAuditionService.presign(
      actor(request).id,
      applicationId,
      body.contentType,
      body.byteSize,
    );
    return sendSuccess(reply, data, 'Upload URL issued');
  }

  static async confirm(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(confirmSchema, request.body);
    const { applicationId } = request.params as { applicationId: string };
    const data = await PotcastsAuditionService.confirmMedia(
      actor(request).id,
      applicationId,
      body.objectKey,
    );
    return sendSuccess(reply, data, 'Audition file stored');
  }

  static async mediaUrl(request: FastifyRequest, reply: FastifyReply) {
    const { materialId } = request.params as { materialId: string };
    const data = await PotcastsAuditionService.mediaUrl(actor(request), materialId);
    return sendSuccess(reply, data, 'Playback URL issued');
  }

  static async adminList(request: FastifyRequest, reply: FastifyReply) {
    const query = request.query as { status?: string };
    const status = query.status ? parsed(statusSchema, query.status) : undefined;
    const data = await PotcastsAuditionService.adminList(status);
    return sendSuccess(reply, data, 'Applications loaded');
  }

  static async adminGet(request: FastifyRequest, reply: FastifyReply) {
    const { applicationId } = request.params as { applicationId: string };
    const data = await PotcastsAuditionService.adminGet(applicationId);
    return sendSuccess(reply, data, 'Application loaded');
  }

  static async review(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(reviewSchema, request.body);
    const { applicationId } = request.params as { applicationId: string };
    const data = await PotcastsAuditionService.review(
      actor(request).id,
      applicationId,
      decisionStatus(body.decision),
      body.feedback,
    );
    return sendSuccess(reply, data, 'Review recorded');
  }
}
