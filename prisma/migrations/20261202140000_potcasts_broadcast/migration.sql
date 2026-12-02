-- PC-M06 public live broadcast. New tables only.
-- Depends on potcasts_episodes and potcasts_live_sessions.
-- Does not alter Planet Zooteer, episode status, live-session status, or recording tables.

CREATE TYPE "PotcastsBroadcastStatus" AS ENUM ('PENDING', 'STARTING', 'LIVE', 'STOPPING', 'ENDED', 'FAILED', 'INTERRUPTED');

CREATE TABLE "potcasts_broadcasts" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "status" "PotcastsBroadcastStatus" NOT NULL DEFAULT 'PENDING',
    "egressId" TEXT,
    "playlistKey" TEXT,
    "failureReason" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "potcasts_broadcasts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_broadcast_events" (
    "id" TEXT NOT NULL,
    "broadcastId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_broadcast_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "potcasts_broadcasts_sessionId_key" ON "potcasts_broadcasts"("sessionId");
CREATE UNIQUE INDEX "potcasts_broadcasts_episodeId_key" ON "potcasts_broadcasts"("episodeId");
CREATE UNIQUE INDEX "potcasts_broadcasts_egressId_key" ON "potcasts_broadcasts"("egressId");
CREATE INDEX "potcasts_broadcasts_status_createdAt_idx" ON "potcasts_broadcasts"("status", "createdAt");
CREATE UNIQUE INDEX "potcasts_broadcast_events_eventId_key" ON "potcasts_broadcast_events"("eventId");
CREATE INDEX "potcasts_broadcast_events_broadcastId_createdAt_idx" ON "potcasts_broadcast_events"("broadcastId", "createdAt");

ALTER TABLE "potcasts_broadcasts" ADD CONSTRAINT "potcasts_broadcasts_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "potcasts_live_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_broadcasts" ADD CONSTRAINT "potcasts_broadcasts_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_broadcast_events" ADD CONSTRAINT "potcasts_broadcast_events_broadcastId_fkey" FOREIGN KEY ("broadcastId") REFERENCES "potcasts_broadcasts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
