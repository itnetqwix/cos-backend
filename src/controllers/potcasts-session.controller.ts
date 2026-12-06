import { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { PotcastsSessionService } from '../services/potcasts-session.service.js';
import { sendSuccess, UnauthorizedError, ValidationError } from '../utils/response.js';

function actor(request: FastifyRequest) {
  if (!request.user) throw new UnauthorizedError('Unauthorized: Authentication required');
  return request.user;
}

function guestHeader(request: FastifyRequest): string | null {
  const header = request.headers['x-potcasts-guest-session'];
  const token = Array.isArray(header) ? header[0] : header;
  return token?.trim() || null;
}

function hostHeader(request: FastifyRequest): string | null {
  const header = request.headers['x-potcasts-host-session'];
  const token = Array.isArray(header) ? header[0] : header;
  return token?.trim() || null;
}

const versionSchema = z.object({ version: z.string().min(1) });

export class PotcastsSessionController {
  static async consentText(_request: FastifyRequest, reply: FastifyReply) {
    return sendSuccess(
      reply,
      PotcastsSessionService.consentText(),
      'Consent text loaded',
    );
  }

  static async get(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    return sendSuccess(
      reply,
      await PotcastsSessionService.get(episodeId),
      'Session loaded',
    );
  }

  static async prepare(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    const data = await PotcastsSessionService.prepare(actor(request), episodeId);
    return sendSuccess(reply, data, 'Session prepared', 201);
  }

  static async accept(request: FastifyRequest, reply: FastifyReply) {
    const parsed = versionSchema.safeParse(request.body);
    if (!parsed.success)
      throw new ValidationError('Validation failed', parsed.error.flatten());
    const { episodeId } = request.params as { episodeId: string };
    const data = await PotcastsSessionService.acceptConsent(
      episodeId,
      parsed.data.version,
      request.user ?? null,
      guestHeader(request),
      hostHeader(request),
    );
    return sendSuccess(reply, data, 'Consent recorded');
  }

  static async start(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    const hostSession = hostHeader(request);
    return sendSuccess(
      reply,
      await PotcastsSessionService.start(
        hostSession ? null : actor(request),
        episodeId,
        hostSession,
      ),
      'Session started',
    );
  }

  static async end(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    const hostSession = hostHeader(request);
    const guestSession = guestHeader(request);
    return sendSuccess(
      reply,
      await PotcastsSessionService.end(
        hostSession || guestSession ? null : actor(request),
        episodeId,
        hostSession,
        guestSession,
      ),
      'Session ended',
    );
  }

  static async interrupt(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    const hostSession = hostHeader(request);
    return sendSuccess(
      reply,
      await PotcastsSessionService.interrupt(
        hostSession ? null : actor(request),
        episodeId,
        hostSession,
      ),
      'Session interrupted',
    );
  }

  static async token(request: FastifyRequest, reply: FastifyReply) {
    const { episodeId } = request.params as { episodeId: string };
    const data = await PotcastsSessionService.token(
      episodeId,
      request.user ?? null,
      guestHeader(request),
      hostHeader(request),
    );
    return sendSuccess(reply, data, 'Live token issued');
  }
}
