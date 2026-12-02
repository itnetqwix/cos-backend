-- PC-M03 guest join. New tables only. Does not change audition, eligibility, or episode columns.

CREATE TYPE "PotcastsGuestKind" AS ENUM ('REGISTERED', 'EXTERNAL');
CREATE TYPE "PotcastsInvitationKind" AS ENUM ('LINK', 'ADMIN_ASSIGNMENT');
CREATE TYPE "PotcastsJoinStatus" AS ENUM ('WAITING', 'APPROVED', 'REJECTED');
CREATE TYPE "PotcastsApproverKind" AS ENUM ('HOST', 'ADMIN');

CREATE TABLE "potcasts_guest_identities" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "kind" "PotcastsGuestKind" NOT NULL,
    "userId" TEXT,
    "displayName" TEXT NOT NULL,
    "contactEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_guest_identities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_invitations" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "guestIdentityId" TEXT,
    "kind" "PotcastsInvitationKind" NOT NULL,
    "boundUserId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_invitations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_join_requests" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "guestIdentityId" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "status" "PotcastsJoinStatus" NOT NULL DEFAULT 'WAITING',
    "approverUserId" TEXT,
    "approverKind" "PotcastsApproverKind",
    "reason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "potcasts_join_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_guest_sessions" (
    "id" TEXT NOT NULL,
    "guestIdentityId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_guest_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "potcasts_guest_identities_episode_user_key" ON "potcasts_guest_identities"("episodeId", "userId") WHERE "userId" IS NOT NULL;
CREATE INDEX "potcasts_guest_identities_episodeId_createdAt_idx" ON "potcasts_guest_identities"("episodeId", "createdAt");
CREATE UNIQUE INDEX "potcasts_invitations_guestIdentityId_key" ON "potcasts_invitations"("guestIdentityId");
CREATE UNIQUE INDEX "potcasts_invitations_tokenHash_key" ON "potcasts_invitations"("tokenHash");
CREATE INDEX "potcasts_invitations_episodeId_createdAt_idx" ON "potcasts_invitations"("episodeId", "createdAt");
CREATE UNIQUE INDEX "potcasts_join_requests_guestIdentityId_key" ON "potcasts_join_requests"("guestIdentityId");
CREATE UNIQUE INDEX "potcasts_join_requests_invitationId_key" ON "potcasts_join_requests"("invitationId");
CREATE INDEX "potcasts_join_requests_episodeId_status_idx" ON "potcasts_join_requests"("episodeId", "status");
CREATE UNIQUE INDEX "potcasts_join_requests_one_active_guest" ON "potcasts_join_requests"("episodeId") WHERE status IN ('WAITING', 'APPROVED');
CREATE UNIQUE INDEX "potcasts_guest_sessions_guestIdentityId_key" ON "potcasts_guest_sessions"("guestIdentityId");
CREATE UNIQUE INDEX "potcasts_guest_sessions_tokenHash_key" ON "potcasts_guest_sessions"("tokenHash");

ALTER TABLE "potcasts_guest_identities" ADD CONSTRAINT "potcasts_guest_identities_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_guest_identities" ADD CONSTRAINT "potcasts_guest_identities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_invitations" ADD CONSTRAINT "potcasts_invitations_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_invitations" ADD CONSTRAINT "potcasts_invitations_guestIdentityId_fkey" FOREIGN KEY ("guestIdentityId") REFERENCES "potcasts_guest_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_invitations" ADD CONSTRAINT "potcasts_invitations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_join_requests" ADD CONSTRAINT "potcasts_join_requests_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_join_requests" ADD CONSTRAINT "potcasts_join_requests_guestIdentityId_fkey" FOREIGN KEY ("guestIdentityId") REFERENCES "potcasts_guest_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_join_requests" ADD CONSTRAINT "potcasts_join_requests_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "potcasts_invitations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_join_requests" ADD CONSTRAINT "potcasts_join_requests_approverUserId_fkey" FOREIGN KEY ("approverUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_guest_sessions" ADD CONSTRAINT "potcasts_guest_sessions_guestIdentityId_fkey" FOREIGN KEY ("guestIdentityId") REFERENCES "potcasts_guest_identities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
