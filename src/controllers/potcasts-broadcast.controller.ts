import { FastifyReply, FastifyRequest } from 'fastify';
import { PotcastsBroadcastService } from '../services/potcasts-broadcast.service.js';
import { sendSuccess, UnauthorizedError } from '../utils/response.js';

function actor(request: FastifyRequest) {
  if (!request.user) throw new UnauthorizedError('Unauthorized: Authentication required');
  return request.user;
}

export class PotcastsBroadcastController {
  static async admin(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsBroadcastService.adminView(episodeId),
      'Broadcast loaded',
    );
  }

  static async retry(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsBroadcastService.retry(actor(request), episodeId),
      'Broadcast retry requested',
    );
  }

  static async reconcile(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsBroadcastService.reconcile(actor(request), episodeId),
      'Broadcast reconciled',
    );
  }

  static async live(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsBroadcastService.publicLive(episodeId),
      'Live broadcast ready',
    );
  }

  static async webhook(request: FastifyRequest, reply: FastifyReply) {
    const body = typeof request.body === 'string' ? request.body : '';
    return sendSuccess(
      reply,
      await PotcastsBroadcastService.receiveWebhook(body, request.headers.authorization),
      'Webhook received',
    );
  }
}
