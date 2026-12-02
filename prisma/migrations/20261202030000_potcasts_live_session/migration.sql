-- PC-M04 live session and consent. New tables only.
-- Depends on potcasts_episodes. Does not alter Zooteer or episode status values.

CREATE TYPE "PotcastsLiveSessionStatus" AS ENUM ('PREPARING', 'READY', 'LIVE', 'ENDED', 'INTERRUPTED');
CREATE TYPE "PotcastsConsentParticipant" AS ENUM ('HOST', 'REGISTERED_GUEST', 'EXTERNAL_GUEST');

CREATE TABLE "potcasts_live_sessions" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "status" "PotcastsLiveSessionStatus" NOT NULL DEFAULT 'PREPARING',
    "livekitRoomName" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "potcasts_live_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_consents" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "participantKey" TEXT NOT NULL,
    "participantKind" "PotcastsConsentParticipant" NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_consents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "potcasts_live_sessions_episodeId_key" ON "potcasts_live_sessions"("episodeId");
CREATE UNIQUE INDEX "potcasts_live_sessions_livekitRoomName_key" ON "potcasts_live_sessions"("livekitRoomName");
CREATE INDEX "potcasts_live_sessions_status_createdAt_idx" ON "potcasts_live_sessions"("status", "createdAt");
CREATE UNIQUE INDEX "potcasts_consents_sessionId_participantKey_consentVersion_key" ON "potcasts_consents"("sessionId", "participantKey", "consentVersion");
CREATE INDEX "potcasts_consents_sessionId_consentVersion_idx" ON "potcasts_consents"("sessionId", "consentVersion");

ALTER TABLE "potcasts_live_sessions" ADD CONSTRAINT "potcasts_live_sessions_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_consents" ADD CONSTRAINT "potcasts_consents_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "potcasts_live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
