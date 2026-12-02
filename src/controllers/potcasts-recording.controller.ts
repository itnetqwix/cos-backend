import { FastifyReply, FastifyRequest } from 'fastify';
import { PotcastsRecordingService } from '../services/potcasts-recording.service.js';
import { sendSuccess, UnauthorizedError } from '../utils/response.js';

function actor(request: FastifyRequest) {
  if (!request.user) throw new UnauthorizedError('Unauthorized: Authentication required');
  return request.user;
}

export class PotcastsRecordingController {
  static async admin(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsRecordingService.adminView(episodeId),
      'Recording loaded',
    );
  }

  static async retry(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsRecordingService.retry(actor(request), episodeId),
      'Recording retry requested',
    );
  }

  static async reconcile(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsRecordingService.reconcile(actor(request), episodeId),
      'Recording reconciled',
    );
  }

  static async publish(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsRecordingService.publish(actor(request), episodeId),
      'Replay published',
    );
  }

  static async unpublish(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsRecordingService.unpublish(actor(request), episodeId),
      'Replay unpublished',
    );
  }

  static async restrict(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsRecordingService.restrict(actor(request), episodeId),
      'Replay restricted',
    );
  }

  static async replay(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsRecordingService.publicReplay(episodeId),
      'Replay ready',
    );
  }

  static async webhook(request: FastifyRequest, reply: FastifyReply) {
    const body = typeof request.body === 'string' ? request.body : '';
    return sendSuccess(
      reply,
      await PotcastsRecordingService.receiveWebhook(body, request.headers.authorization),
      'Webhook received',
    );
  }
}
