const socketsByAccount = new Map<string, Set<string>>();

export function trackDatingSocket(accountId: string, socketId: string): void {
  let set = socketsByAccount.get(accountId);
  if (!set) {
    set = new Set();
    socketsByAccount.set(accountId, set);
  }
  set.add(socketId);
}

export function untrackDatingSocket(accountId: string, socketId: string): void {
  const set = socketsByAccount.get(accountId);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) socketsByAccount.delete(accountId);
}

export function datingAccountConnected(accountId: string): boolean {
  return (socketsByAccount.get(accountId)?.size ?? 0) > 0;
}

export function resetDatingPresence(): void {
  socketsByAccount.clear();
}
