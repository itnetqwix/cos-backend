-- REV-2 closure. Depends on 20261203183000_potcasts_host_seat.
-- Adds nullable display names. Does not rewrite existing invitation rows.
-- Does not drop tables or delete rows. REV-1 is unchanged.

ALTER TABLE "potcasts_invitations" ADD COLUMN "displayName" TEXT;
ALTER TABLE "potcasts_host_invitations" ADD COLUMN "displayName" TEXT;

-- One invitation notice per person, episode, and kind.
-- Older assignment notices use different kind values and are not in this index.
CREATE UNIQUE INDEX "potcasts_episode_notices_one_invite"
ON "potcasts_episode_notices" ("userId", "episodeId", "kind")
WHERE "kind" IN ('HOST_INVITED', 'GUEST_INVITED');
