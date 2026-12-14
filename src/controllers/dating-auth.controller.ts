import { FastifyReply, FastifyRequest } from 'fastify';
import { HTTP_STATUS } from '../config/constants.js';
import { datingLoginSchema, datingRegisterSchema } from '../schemas/dating-auth.schema.js';
import { DatingAuthService } from '../services/dating-auth.service.js';
import { hmSessionClearCookie, hmSessionSetCookie } from '../services/dating-session.js';
import { sendSuccess, UnauthorizedError } from '../utils/response.js';

function applySession(reply: FastifyReply, token: string, maxAgeSeconds: number): void {
  reply.header('set-cookie', hmSessionSetCookie(token, maxAgeSeconds));
}

export class DatingAuthController {
  static async register(request: FastifyRequest, reply: FastifyReply) {
    const body = datingRegisterSchema.parse(request.body ?? {});
    const issued = await DatingAuthService.register(body.email, body.password);
    applySession(reply, issued.token, issued.maxAgeSeconds);
    return sendSuccess(
      reply,
      { account: issued.account, csrfToken: issued.csrfToken },
      'Hippie Mates account created',
      HTTP_STATUS.CREATED,
    );
  }

  static async login(request: FastifyRequest, reply: FastifyReply) {
    const body = datingLoginSchema.parse(request.body ?? {});
    const issued = await DatingAuthService.login(body.email, body.password);
    applySession(reply, issued.token, issued.maxAgeSeconds);
    return sendSuccess(
      reply,
      { account: issued.account, csrfToken: issued.csrfToken },
      'Signed in to Hippie Mates',
      HTTP_STATUS.OK,
    );
  }

  static async session(request: FastifyRequest, reply: FastifyReply) {
    const account = request.datingAccount;
    if (!account) throw new UnauthorizedError('Unauthorized: Authentication required');
    return sendSuccess(
      reply,
      {
        account: { id: account.id, email: account.email, role: account.role },
        csrfToken: account.csrf,
      },
      'Hippie Mates session',
      HTTP_STATUS.OK,
    );
  }

  static async logout(request: FastifyRequest, reply: FastifyReply) {
    const account = request.datingAccount;
    if (!account) throw new UnauthorizedError('Unauthorized: Authentication required');
    await DatingAuthService.logout(account.sessionId);
    reply.header('set-cookie', hmSessionClearCookie());
    return sendSuccess(reply, { loggedOut: true }, 'Signed out of Hippie Mates', HTTP_STATUS.OK);
  }
}
