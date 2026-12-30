/**
 * In-process fanout for 420 Dating.
 *
 * Primary transport is Socket.IO at `/api/v1/socket.io` (cookie path is
 * `/api/v1`, so the handshake must stay under that prefix). GET
 * `/api/v1/dating/chat/stream` remains the SSE fallback.
 *
 * Sinks are keyed by Hippie Mates account id (the session JWT subject).
 *
 * Single API process only unless a shared adapter is added. Until that
 * exists, run one API process or sticky sessions.
 */

export type DatingRealtimeEvent =
  | { type: 'message'; conversationId: string; matchId?: string; message: unknown }
  | {
      type: 'delivered';
      conversationId: string;
      matchId?: string;
      profileId: string;
      deliveredAt: string;
    }
  | {
      type: 'read';
      conversationId: string;
      matchId?: string;
      userId: string;
      profileId: string;
      lastReadAt: string;
    }
  | { type: 'match'; match: unknown }
  | {
      type: 'like_received';
      likeId: string;
      senderProfileId: string;
      receiverProfileId: string;
    }
  | {
      type: 'unmatched';
      matchId: string;
      conversationId: string | null;
    }
  | {
      type: 'typing';
      matchId: string;
      profileId: string;
      typing: boolean;
    };

type Sink = (event: DatingRealtimeEvent) => void;
type SocketFanout = (userIds: string[], event: DatingRealtimeEvent) => void;

const listeners = new Map<string, Set<Sink>>();
let socketFanout: SocketFanout | null = null;

export function setDatingSocketFanout(fanout: SocketFanout | null): void {
  socketFanout = fanout;
}

export function subscribeDating(userId: string, sink: Sink): () => void {
  let set = listeners.get(userId);
  if (!set) {
    set = new Set();
    listeners.set(userId, set);
  }
  set.add(sink);
  return () => {
    const current = listeners.get(userId);
    if (!current) return;
    current.delete(sink);
    if (current.size === 0) listeners.delete(userId);
  };
}

export function publishDating(userIds: string[], event: DatingRealtimeEvent): void {
  for (const userId of userIds) {
    const set = listeners.get(userId);
    if (!set) continue;
    for (const sink of set) sink(event);
  }
  socketFanout?.(userIds, event);
}

export function datingSubscriberCount(userId?: string): number {
  if (userId) return listeners.get(userId)?.size ?? 0;
  let total = 0;
  for (const set of listeners.values()) total += set.size;
  return total;
}

export function resetDatingListeners(): void {
  listeners.clear();
}
