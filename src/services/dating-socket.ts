import type { FastifyInstance } from 'fastify';
import { Server, type Socket } from 'socket.io';
import { DatingAccountStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { corsOriginDecision } from '../config/cors-policy.js';
import {
  DatingAccountRepository,
  DatingSessionRepository,
} from '../repositories/dating-account.repository.js';
import { DatingMatchRepository } from '../repositories/dating-match.repository.js';
import { requireDatingProfile } from './dating-access.js';
import {
  datingTokenRole,
  readHmSessionCookie,
  verifyDatingToken,
} from './dating-session.js';
import { type DatingRealtimeEvent, setDatingSocketFanout } from './dating-realtime.js';
import {
  datingAccountConnected,
  resetDatingPresence,
  trackDatingSocket,
  untrackDatingSocket,
} from './dating-presence.js';

export const DATING_SOCKET_PATH = '/api/v1/socket.io';

type DatingSocketData = {
  accountId: string;
  profileId: string;
};

let io: Server | null = null;

function userRoom(accountId: string) {
  return `user:${accountId}`;
}

function matchRoom(matchId: string) {
  return `match:${matchId}`;
}

function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return Boolean(corsOriginDecision(origin, env.CORS_ORIGINS.split(',')));
}

function socketEventName(event: DatingRealtimeEvent): string {
  if (event.type === 'message') return 'message:new';
  if (event.type === 'delivered') return 'message:delivered';
  if (event.type === 'read') return 'message:read';
  if (event.type === 'match') return 'match:new';
  if (event.type === 'like_received') return 'like:new';
  if (event.type === 'unmatched') return 'match:unmatched';
  if (event.type === 'typing') return event.typing ? 'typing:start' : 'typing:stop';
  return 'dating:event';
}

export function emitDatingSocket(userIds: string[], event: DatingRealtimeEvent): void {
  if (!io) return;
  const name = socketEventName(event);
  const seen = new Set<string>();
  const emitTo = (room: string) => {
    if (seen.has(room)) return;
    seen.add(room);
    io!.to(room).emit(name, event);
    io!.to(room).emit('dating:event', event);
  };
  for (const userId of userIds) emitTo(userRoom(userId));
  const matchId =
    'matchId' in event && typeof event.matchId === 'string'
      ? event.matchId
      : event.type === 'match' &&
          event.match &&
          typeof event.match === 'object' &&
          event.match !== null &&
          'id' in event.match
        ? String((event.match as { id: string }).id)
        : null;
  if (matchId) emitTo(matchRoom(matchId));
}

async function authenticateSocket(socket: Socket): Promise<DatingSocketData> {
  const cookieToken = readHmSessionCookie(socket.request.headers.cookie);
  const authToken =
    typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
  const header = socket.handshake.headers.authorization;
  const bearer =
    typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
  const token = cookieToken || authToken || bearer;
  const claims = token ? verifyDatingToken(token) : null;
  if (!claims) throw new Error('Unauthorized');
  const session = await DatingSessionRepository.findById(claims.jti);
  if (
    !session ||
    session.accountId !== claims.sub ||
    session.expiresAt.getTime() <= Date.now()
  ) {
    throw new Error('Unauthorized');
  }
  const account = await DatingAccountRepository.findById(session.accountId);
  if (!account || account.status !== DatingAccountStatus.ACTIVE) {
    throw new Error('Unauthorized');
  }
  if (datingTokenRole(account.role) !== claims.role) throw new Error('Unauthorized');
  const profile = await requireDatingProfile(account.id);
  return { accountId: account.id, profileId: profile.id };
}

async function joinMatchIfMember(socket: Socket, matchId: string): Promise<boolean> {
  const data = socket.data as DatingSocketData;
  const match = await DatingMatchRepository.findById(matchId);
  if (
    !match ||
    !match.isActive ||
    (match.profileLowId !== data.profileId && match.profileHighId !== data.profileId)
  ) {
    return false;
  }
  await socket.join(matchRoom(match.id));
  return true;
}

export async function attachDatingSocket(app: FastifyInstance): Promise<Server | null> {
  if (process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test') return null;
  if (io) return io;

  io = new Server(app.server, {
    path: DATING_SOCKET_PATH,
    cors: {
      origin: (origin, callback) => {
        callback(null, allowedOrigin(origin));
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  io.use((socket, next) => {
    void authenticateSocket(socket)
      .then((data) => {
        socket.data = data;
        next();
      })
      .catch(() => next(new Error('Unauthorized')));
  });

  io.on('connection', (socket) => {
    const data = socket.data as DatingSocketData;
    void socket.join(userRoom(data.accountId));
    trackDatingSocket(data.accountId, socket.id);
    void import('./dating-chat.service.js')
      .then(({ DatingChatService }) =>
        DatingChatService.markDeliveredForOnlineRecipient(data.accountId),
      )
      .catch(() => {
        /* Delivery is retried when the thread is fetched. */
      });

    socket.on(
      'match:join',
      (payload: { matchId?: string }, ack?: (ok: boolean) => void) => {
        const matchId = payload?.matchId;
        if (!matchId) {
          ack?.(false);
          return;
        }
        void joinMatchIfMember(socket, matchId).then((ok) => ack?.(ok));
      },
    );

    socket.on('match:leave', (payload: { matchId?: string }) => {
      if (payload?.matchId) void socket.leave(matchRoom(payload.matchId));
    });

    const relayTyping = (typing: boolean) => (payload: { matchId?: string }) => {
      const matchId = payload?.matchId;
      if (!matchId) return;
      void joinMatchIfMember(socket, matchId).then((ok) => {
        if (!ok) return;
        socket.to(matchRoom(matchId)).emit(typing ? 'typing:start' : 'typing:stop', {
          type: 'typing',
          matchId,
          profileId: data.profileId,
          typing,
        });
      });
    };
    socket.on('typing:start', relayTyping(true));
    socket.on('typing:stop', relayTyping(false));

    socket.on('disconnect', () => {
      untrackDatingSocket(data.accountId, socket.id);
    });
  });

  setDatingSocketFanout(emitDatingSocket);

  const closeSocket = async () => {
    setDatingSocketFanout(null);
    resetDatingPresence();
    if (!io) return;
    await io.close();
    io = null;
  };
  if (app.server.listening) {
    app.server.once('close', () => {
      void closeSocket();
    });
  } else {
    app.addHook('onClose', closeSocket);
  }

  return io;
}

export function datingSocketServer(): Server | null {
  return io;
}

export { datingAccountConnected };
