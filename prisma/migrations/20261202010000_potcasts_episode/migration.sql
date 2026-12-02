-- PC-M02 episodes. New tables only. Does not change auditions, contests, or eligibility rows.

CREATE TYPE "PotcastsEpisodeStatus" AS ENUM ('SCHEDULED', 'CANCELLED');

CREATE TABLE "potcasts_episodes" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "status" "PotcastsEpisodeStatus" NOT NULL DEFAULT 'SCHEDULED',
    "hostUserId" TEXT,
    "createdById" TEXT NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "potcasts_episodes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_episode_audits" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previousStatus" "PotcastsEpisodeStatus" NOT NULL,
    "newStatus" "PotcastsEpisodeStatus" NOT NULL,
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_episode_audits_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_episode_notices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_episode_notices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "potcasts_episodes_status_scheduledAt_idx" ON "potcasts_episodes"("status", "scheduledAt");
CREATE INDEX "potcasts_episodes_hostUserId_idx" ON "potcasts_episodes"("hostUserId");
CREATE INDEX "potcasts_episode_audits_episodeId_createdAt_idx" ON "potcasts_episode_audits"("episodeId", "createdAt");
CREATE INDEX "potcasts_episode_audits_actorUserId_createdAt_idx" ON "potcasts_episode_audits"("actorUserId", "createdAt");
CREATE INDEX "potcasts_episode_notices_userId_createdAt_idx" ON "potcasts_episode_notices"("userId", "createdAt");

ALTER TABLE "potcasts_episodes" ADD CONSTRAINT "potcasts_episodes_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_episodes" ADD CONSTRAINT "potcasts_episodes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_episode_audits" ADD CONSTRAINT "potcasts_episode_audits_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "potcasts_episode_audits" ADD CONSTRAINT "potcasts_episode_audits_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_episode_notices" ADD CONSTRAINT "potcasts_episode_notices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "potcasts_episode_notices" ADD CONSTRAINT "potcasts_episode_notices_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
