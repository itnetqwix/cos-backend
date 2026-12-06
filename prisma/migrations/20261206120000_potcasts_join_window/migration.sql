-- Final POTCasts participant workflow.
-- Tracks each seat's explicit end, and claims join-window notices once.
-- Does not drop tables, delete rows, or edit earlier migrations.
-- Not applied by this change.

ALTER TABLE "potcasts_live_sessions" ADD COLUMN "hostEndedAt" TIMESTAMP(3);
ALTER TABLE "potcasts_live_sessions" ADD COLUMN "guestEndedAt" TIMESTAMP(3);

CREATE TABLE "potcasts_delivery_claims" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "seat" "PotcastsSeat" NOT NULL,
    "channel" TEXT NOT NULL,
    "recipientKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_delivery_claims_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "potcasts_delivery_claims_episodeId_seat_channel_recipientKey_kind_key"
ON "potcasts_delivery_claims"("episodeId", "seat", "channel", "recipientKey", "kind");

CREATE INDEX "potcasts_delivery_claims_episodeId_idx"
ON "potcasts_delivery_claims"("episodeId");

ALTER TABLE "potcasts_delivery_claims"
ADD CONSTRAINT "potcasts_delivery_claims_episodeId_fkey"
FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "potcasts_episode_notices_one_join_ready"
ON "potcasts_episode_notices" ("userId", "episodeId", "kind")
WHERE "kind" IN ('HOST_JOIN_READY', 'GUEST_JOIN_READY');
