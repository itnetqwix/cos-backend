import { DatingAccountStatus, Role } from '@prisma/client';
import { FastifyReply, FastifyRequest } from 'fastify';
import { HTTP_STATUS } from '../config/constants.js';
import {
  DatingAccountRepository,
  DatingSessionRepository,
} from '../repositories/dating-account.repository.js';
import {
  HM_CSRF_HEADER,
  csrfMatches,
  datingTokenRole,
  readHmSessionCookie,
  verifyDatingToken,
} from '../services/dating-session.js';
import { sendError } from '../utils/response.js';

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function deny(reply: FastifyReply): void {
  sendError(reply, 'Unauthorized: Authentication required', HTTP_STATUS.UNAUTHORIZED);
}

/**
 * Hippie Mates session. Reads only the hm_session cookie.
 * A Ripskis Bearer JWT is ignored.
 */
export async function authenticateDating(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const token = readHmSessionCookie(request.headers.cookie);
  const claims = token ? verifyDatingToken(token) : null;
  if (!claims) {
    deny(reply);
    return;
  }
  const session = await DatingSessionRepository.findById(claims.jti);
  if (!session || session.accountId !== claims.sub || session.expiresAt.getTime() <= Date.now()) {
    if (session) await DatingSessionRepository.deleteById(session.id);
    deny(reply);
    return;
  }
  const account = await DatingAccountRepository.findById(session.accountId);
  if (!account || account.status !== DatingAccountStatus.ACTIVE) {
    await DatingSessionRepository.deleteById(session.id);
    deny(reply);
    return;
  }
  if (datingTokenRole(account.role) !== claims.role) {
    deny(reply);
    return;
  }
  if (UNSAFE.has(request.method.toUpperCase())) {
    const header = request.headers[HM_CSRF_HEADER];
    const presented = Array.isArray(header) ? header[0] : header;
    if (!csrfMatches(presented, claims.csrf)) {
      sendError(reply, 'Forbidden: CSRF check failed', HTTP_STATUS.FORBIDDEN);
      return;
    }
  }
  request.datingAccount = {
    id: account.id,
    email: account.email,
    role: claims.role,
    csrf: claims.csrf,
    sessionId: session.id,
  };
}

/**
 * Existing staff cookie, or a Ripskis ADMIN bearer token.
 * A creator or member JWT stays unauthorized. Member dating routes are unchanged.
 */
export async function authenticateDatingModerator(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const claims = verifyDatingToken(readHmSessionCookie(request.headers.cookie) ?? '');
  if (claims?.role === 'STAFF') {
    await authenticateDating(request, reply);
    return;
  }
  const authorization = request.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    try {
      await request.jwtVerify();
    } catch {
      sendError(reply, 'Unauthorized: Authentication required', HTTP_STATUS.UNAUTHORIZED);
      return;
    }
    if (request.user?.role === Role.ADMIN) return;
  }
  sendError(reply, 'Unauthorized: Authentication required', HTTP_STATUS.UNAUTHORIZED);
}
