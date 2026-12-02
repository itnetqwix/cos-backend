import { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { PotcastsEpisodeService } from '../services/potcasts-episode.service.js';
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

const scheduleSchema = z.object({
  title: z.string(),
  description: z.string().nullable().optional(),
  scheduledAt: z.coerce.date(),
  durationMinutes: z.number().int(),
});

const cancelSchema = z.object({ reason: z.string() });
const assignSchema = z.object({ hostUserId: z.string().uuid() });

export class PotcastsEpisodeController {
  static async list(_request: FastifyRequest, reply: FastifyReply) {
    return sendSuccess(reply, await PotcastsEpisodeService.list(), 'Episodes loaded');
  }

  static async get(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsEpisodeService.get(episodeId),
      'Episode loaded',
    );
  }

  static async eligibleHosts(_request: FastifyRequest, reply: FastifyReply) {
    return sendSuccess(
      reply,
      await PotcastsEpisodeService.listEligibleHosts(),
      'Eligible hosts loaded',
    );
  }

  static async create(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(scheduleSchema, request.body);
    const data = await PotcastsEpisodeService.create(actor(request).id, body);
    return sendSuccess(reply, data, 'Episode created', 201);
  }

  static async update(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(scheduleSchema, request.body);
    const { episodeId } = request.params as { episodeId: string };
    const data = await PotcastsEpisodeService.update(actor(request).id, episodeId, body);
    return sendSuccess(reply, data, 'Episode updated');
  }

  static async cancel(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(cancelSchema, request.body);
    const { episodeId } = request.params as { episodeId: string };
    const data = await PotcastsEpisodeService.cancel(
      actor(request).id,
      episodeId,
      body.reason,
    );
    return sendSuccess(reply, data, 'Episode cancelled');
  }

  static async assignHost(request: FastifyRequest, reply: FastifyReply) {
    const body = parsed(assignSchema, request.body);
    const { episodeId } = request.params as { episodeId: string };
    const data = await PotcastsEpisodeService.assignHost(
      actor(request).id,
      episodeId,
      body.hostUserId,
    );
    return sendSuccess(reply, data, 'Host assigned');
  }
}
