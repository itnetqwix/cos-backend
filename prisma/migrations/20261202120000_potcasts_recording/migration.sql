-- PC-M05 automatic recording and replay publication. New tables only.
-- Depends on potcasts_episodes and potcasts_live_sessions.
-- Does not alter Planet Zooteer tables, episode status, or live-session status.

CREATE TYPE "PotcastsRecordingProcessingStatus" AS ENUM ('PENDING', 'STARTING', 'RECORDING', 'STOPPING', 'COMPLETE', 'FAILED', 'ABORTED');
CREATE TYPE "PotcastsReplayPublication" AS ENUM ('UNPUBLISHED', 'PUBLIC', 'RESTRICTED');

CREATE TABLE "potcasts_recordings" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "processingStatus" "PotcastsRecordingProcessingStatus" NOT NULL DEFAULT 'PENDING',
    "publication" "PotcastsReplayPublication" NOT NULL DEFAULT 'UNPUBLISHED',
    "egressId" TEXT,
    "objectKey" TEXT,
    "failureReason" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "interrupted" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "potcasts_recordings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_recording_events" (
    "id" TEXT NOT NULL,
    "recordingId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_recording_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "potcasts_recordings_sessionId_key" ON "potcasts_recordings"("sessionId");
CREATE UNIQUE INDEX "potcasts_recordings_episodeId_key" ON "potcasts_recordings"("episodeId");
CREATE UNIQUE INDEX "potcasts_recordings_egressId_key" ON "potcasts_recordings"("egressId");
CREATE INDEX "potcasts_recordings_processingStatus_createdAt_idx" ON "potcasts_recordings"("processingStatus", "createdAt");
CREATE UNIQUE INDEX "potcasts_recording_events_eventId_key" ON "potcasts_recording_events"("eventId");
CREATE INDEX "potcasts_recording_events_recordingId_createdAt_idx" ON "potcasts_recording_events"("recordingId", "createdAt");

ALTER TABLE "potcasts_recordings" ADD CONSTRAINT "potcasts_recordings_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "potcasts_live_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_recordings" ADD CONSTRAINT "potcasts_recordings_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_recordings" ADD CONSTRAINT "potcasts_recordings_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_recording_events" ADD CONSTRAINT "potcasts_recording_events_recordingId_fkey" FOREIGN KEY ("recordingId") REFERENCES "potcasts_recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
