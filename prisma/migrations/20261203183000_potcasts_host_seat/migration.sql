-- REV-1 host seat. Depends on potcasts_episodes, potcasts_invitations,
-- potcasts_join_requests, potcasts_guest_identities, and users.
-- Does not drop tables, delete rows, or edit hostUserId values.
-- Host invitations are a separate table because PC-M03 treats every open
-- potcasts_invitations row as the guest seat.

CREATE TYPE "PotcastsSeat" AS ENUM ('HOST', 'GUEST');

CREATE TYPE "PotcastsParticipantKind" AS ENUM ('REGISTERED', 'EXTERNAL');

ALTER TABLE "potcasts_invitations" ADD COLUMN "inviteEmail" TEXT;
ALTER TABLE "potcasts_invitations" ADD COLUMN "rotatedAt" TIMESTAMP(3);

CREATE TABLE "potcasts_host_identities" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "kind" "PotcastsParticipantKind" NOT NULL,
    "userId" TEXT,
    "displayName" TEXT NOT NULL,
    "contactEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_host_identities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_host_invitations" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "hostIdentityId" TEXT,
    "kind" "PotcastsInvitationKind" NOT NULL,
    "boundUserId" TEXT,
    "inviteEmail" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "rotatedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_host_invitations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_host_join_requests" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "hostIdentityId" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "status" "PotcastsJoinStatus" NOT NULL DEFAULT 'WAITING',
    "approverUserId" TEXT,
    "approverKind" "PotcastsApproverKind",
    "reason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "potcasts_host_join_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_host_sessions" (
    "id" TEXT NOT NULL,
    "hostIdentityId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_host_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_retired_invitation_secrets" (
    "id" TEXT NOT NULL,
    "seat" "PotcastsSeat" NOT NULL,
    "invitationId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "retiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_retired_invitation_secrets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "potcasts_host_identities_episode_user_key" ON "potcasts_host_identities"("episodeId", "userId") WHERE "userId" IS NOT NULL;
CREATE INDEX "potcasts_host_identities_episodeId_createdAt_idx" ON "potcasts_host_identities"("episodeId", "createdAt");
CREATE UNIQUE INDEX "potcasts_host_invitations_hostIdentityId_key" ON "potcasts_host_invitations"("hostIdentityId");
CREATE UNIQUE INDEX "potcasts_host_invitations_tokenHash_key" ON "potcasts_host_invitations"("tokenHash");
CREATE INDEX "potcasts_host_invitations_episodeId_createdAt_idx" ON "potcasts_host_invitations"("episodeId", "createdAt");
CREATE UNIQUE INDEX "potcasts_host_invitations_one_open" ON "potcasts_host_invitations"("episodeId") WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;
CREATE UNIQUE INDEX "potcasts_host_join_requests_hostIdentityId_key" ON "potcasts_host_join_requests"("hostIdentityId");
CREATE UNIQUE INDEX "potcasts_host_join_requests_invitationId_key" ON "potcasts_host_join_requests"("invitationId");
CREATE INDEX "potcasts_host_join_requests_episodeId_status_idx" ON "potcasts_host_join_requests"("episodeId", "status");
CREATE UNIQUE INDEX "potcasts_host_join_requests_one_active_host" ON "potcasts_host_join_requests"("episodeId") WHERE status IN ('WAITING', 'APPROVED');
CREATE UNIQUE INDEX "potcasts_host_sessions_hostIdentityId_key" ON "potcasts_host_sessions"("hostIdentityId");
CREATE UNIQUE INDEX "potcasts_host_sessions_tokenHash_key" ON "potcasts_host_sessions"("tokenHash");
CREATE UNIQUE INDEX "potcasts_retired_invitation_secrets_tokenHash_key" ON "potcasts_retired_invitation_secrets"("tokenHash");
CREATE INDEX "potcasts_retired_invitation_secrets_invitationId_retiredAt_idx" ON "potcasts_retired_invitation_secrets"("invitationId", "retiredAt");

ALTER TABLE "potcasts_host_identities" ADD CONSTRAINT "potcasts_host_identities_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_identities" ADD CONSTRAINT "potcasts_host_identities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_invitations" ADD CONSTRAINT "potcasts_host_invitations_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_invitations" ADD CONSTRAINT "potcasts_host_invitations_hostIdentityId_fkey" FOREIGN KEY ("hostIdentityId") REFERENCES "potcasts_host_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_invitations" ADD CONSTRAINT "potcasts_host_invitations_boundUserId_fkey" FOREIGN KEY ("boundUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_invitations" ADD CONSTRAINT "potcasts_host_invitations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_join_requests" ADD CONSTRAINT "potcasts_host_join_requests_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "potcasts_episodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_join_requests" ADD CONSTRAINT "potcasts_host_join_requests_hostIdentityId_fkey" FOREIGN KEY ("hostIdentityId") REFERENCES "potcasts_host_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_join_requests" ADD CONSTRAINT "potcasts_host_join_requests_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "potcasts_host_invitations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_join_requests" ADD CONSTRAINT "potcasts_host_join_requests_approverUserId_fkey" FOREIGN KEY ("approverUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_sessions" ADD CONSTRAINT "potcasts_host_sessions_hostIdentityId_fkey" FOREIGN KEY ("hostIdentityId") REFERENCES "potcasts_host_identities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION potcasts_normalize_email(value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT NULLIF(lower(btrim(value)), '');
$$;

CREATE OR REPLACE FUNCTION potcasts_reject_ineligible_user(user_id text)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  account_status "AccountStatus";
  tester_status "TesterStatus";
BEGIN
  IF user_id IS NULL THEN
    RETURN;
  END IF;
  SELECT u."accountStatus", u."testerStatus"
    INTO account_status, tester_status
    FROM "users" u
    WHERE u.id = user_id;
  IF account_status IS NULL THEN
    RAISE EXCEPTION 'invited user does not exist';
  END IF;
  IF account_status = 'BLOCKED' OR tester_status = 'SUSPENDED' THEN
    RAISE EXCEPTION 'blocked or suspended accounts cannot be invited';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION potcasts_reject_cross_seat(
  episode_id text,
  self_seat "PotcastsSeat",
  self_user_id text,
  self_email text,
  self_invitation_id text,
  self_identity_id text
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  normalized text;
  account_email text;
  host_user text;
  host_email text;
BEGIN
  normalized := potcasts_normalize_email(self_email);
  account_email := NULL;
  IF self_user_id IS NOT NULL THEN
    SELECT potcasts_normalize_email(u.email)
      INTO account_email
      FROM "users" u
      WHERE u.id = self_user_id;
  END IF;
  IF self_user_id IS NULL AND normalized IS NULL AND account_email IS NULL THEN
    RETURN;
  END IF;

  IF self_seat = 'GUEST' THEN
    SELECT e."hostUserId", potcasts_normalize_email(u.email)
      INTO host_user, host_email
      FROM "potcasts_episodes" e
      LEFT JOIN "users" u ON u.id = e."hostUserId"
      WHERE e.id = episode_id;
    IF host_user IS NOT NULL AND (
      (self_user_id IS NOT NULL AND host_user = self_user_id)
      OR (normalized IS NOT NULL AND host_email = normalized)
      OR (account_email IS NOT NULL AND host_email = account_email)
    ) THEN
      RAISE EXCEPTION 'the same person cannot occupy both seats';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM "potcasts_host_invitations" i
      LEFT JOIN "users" u ON u.id = i."boundUserId"
      WHERE i."episodeId" = episode_id
        AND i."acceptedAt" IS NULL
        AND i."revokedAt" IS NULL
        AND (self_invitation_id IS NULL OR i.id <> self_invitation_id)
        AND (
          (self_user_id IS NOT NULL AND i."boundUserId" = self_user_id)
          OR (normalized IS NOT NULL AND potcasts_normalize_email(i."inviteEmail") = normalized)
          OR (account_email IS NOT NULL AND potcasts_normalize_email(i."inviteEmail") = account_email)
          OR (normalized IS NOT NULL AND potcasts_normalize_email(u.email) = normalized)
          OR (account_email IS NOT NULL AND potcasts_normalize_email(u.email) = account_email)
        )
    ) THEN
      RAISE EXCEPTION 'the same person cannot occupy both seats';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM "potcasts_host_join_requests" j
      JOIN "potcasts_host_identities" h ON h.id = j."hostIdentityId"
      LEFT JOIN "users" u ON u.id = h."userId"
      WHERE j."episodeId" = episode_id
        AND j.status IN ('WAITING', 'APPROVED')
        AND (self_identity_id IS NULL OR h.id <> self_identity_id)
        AND (
          (self_user_id IS NOT NULL AND h."userId" = self_user_id)
          OR (normalized IS NOT NULL AND potcasts_normalize_email(h."contactEmail") = normalized)
          OR (account_email IS NOT NULL AND potcasts_normalize_email(h."contactEmail") = account_email)
          OR (normalized IS NOT NULL AND potcasts_normalize_email(u.email) = normalized)
          OR (account_email IS NOT NULL AND potcasts_normalize_email(u.email) = account_email)
        )
    ) THEN
      RAISE EXCEPTION 'the same person cannot occupy both seats';
    END IF;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "potcasts_invitations" i
    LEFT JOIN "users" u ON u.id = i."boundUserId"
    WHERE i."episodeId" = episode_id
      AND i."acceptedAt" IS NULL
      AND i."revokedAt" IS NULL
      AND (self_invitation_id IS NULL OR i.id <> self_invitation_id)
      AND (
        (self_user_id IS NOT NULL AND i."boundUserId" = self_user_id)
        OR (normalized IS NOT NULL AND potcasts_normalize_email(i."inviteEmail") = normalized)
        OR (account_email IS NOT NULL AND potcasts_normalize_email(i."inviteEmail") = account_email)
        OR (normalized IS NOT NULL AND potcasts_normalize_email(u.email) = normalized)
        OR (account_email IS NOT NULL AND potcasts_normalize_email(u.email) = account_email)
      )
  ) THEN
    RAISE EXCEPTION 'the same person cannot occupy both seats';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM "potcasts_join_requests" j
    JOIN "potcasts_guest_identities" g ON g.id = j."guestIdentityId"
    LEFT JOIN "users" u ON u.id = g."userId"
    WHERE j."episodeId" = episode_id
      AND j.status IN ('WAITING', 'APPROVED')
      AND (self_identity_id IS NULL OR g.id <> self_identity_id)
      AND (
        (self_user_id IS NOT NULL AND g."userId" = self_user_id)
        OR (normalized IS NOT NULL AND potcasts_normalize_email(g."contactEmail") = normalized)
        OR (account_email IS NOT NULL AND potcasts_normalize_email(g."contactEmail") = account_email)
        OR (normalized IS NOT NULL AND potcasts_normalize_email(u.email) = normalized)
        OR (account_email IS NOT NULL AND potcasts_normalize_email(u.email) = account_email)
      )
  ) THEN
    RAISE EXCEPTION 'the same person cannot occupy both seats';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION potcasts_reject_second_host(
  episode_id text,
  self_user_id text,
  self_email text
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  host_user text;
  host_email text;
  normalized text;
  account_email text;
BEGIN
  SELECT e."hostUserId", potcasts_normalize_email(u.email)
    INTO host_user, host_email
    FROM "potcasts_episodes" e
    LEFT JOIN "users" u ON u.id = e."hostUserId"
    WHERE e.id = episode_id;
  IF host_user IS NULL THEN
    RETURN;
  END IF;
  normalized := potcasts_normalize_email(self_email);
  account_email := NULL;
  IF self_user_id IS NOT NULL THEN
    SELECT potcasts_normalize_email(u.email)
      INTO account_email
      FROM "users" u
      WHERE u.id = self_user_id;
  END IF;
  IF self_user_id IS NOT NULL AND self_user_id = host_user THEN
    RETURN;
  END IF;
  IF normalized IS NOT NULL AND normalized = host_email THEN
    RETURN;
  END IF;
  IF account_email IS NOT NULL AND account_email = host_email THEN
    RETURN;
  END IF;
  RAISE EXCEPTION 'episode already has a host';
END;
$$;

CREATE OR REPLACE FUNCTION potcasts_guard_guest_invitation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  email text;
BEGIN
  NEW."inviteEmail" := potcasts_normalize_email(NEW."inviteEmail");
  email := NEW."inviteEmail";
  IF TG_OP = 'UPDATE'
    AND NEW."boundUserId" IS NOT DISTINCT FROM OLD."boundUserId"
    AND NEW."tokenHash" IS NOT DISTINCT FROM OLD."tokenHash"
    AND NEW."inviteEmail" IS NOT DISTINCT FROM potcasts_normalize_email(OLD."inviteEmail")
  THEN
    RETURN NEW;
  END IF;
  IF NEW."boundUserId" IS NOT NULL THEN
    PERFORM potcasts_reject_ineligible_user(NEW."boundUserId");
  END IF;
  PERFORM potcasts_reject_cross_seat(
    NEW."episodeId",
    'GUEST',
    NEW."boundUserId",
    email,
    NEW.id,
    NULL
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION potcasts_guard_host_invitation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  email text;
BEGIN
  NEW."inviteEmail" := potcasts_normalize_email(NEW."inviteEmail");
  email := NEW."inviteEmail";
  IF TG_OP = 'UPDATE'
    AND NEW."boundUserId" IS NOT DISTINCT FROM OLD."boundUserId"
    AND NEW."tokenHash" IS NOT DISTINCT FROM OLD."tokenHash"
    AND NEW."inviteEmail" IS NOT DISTINCT FROM potcasts_normalize_email(OLD."inviteEmail")
  THEN
    RETURN NEW;
  END IF;
  IF NEW."boundUserId" IS NOT NULL THEN
    PERFORM potcasts_reject_ineligible_user(NEW."boundUserId");
  END IF;
  PERFORM potcasts_reject_second_host(NEW."episodeId", NEW."boundUserId", email);
  PERFORM potcasts_reject_cross_seat(
    NEW."episodeId",
    'HOST',
    NEW."boundUserId",
    email,
    NEW.id,
    NULL
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION potcasts_guard_guest_join()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  identity_user text;
  identity_email text;
BEGIN
  IF NEW.status NOT IN ('WAITING', 'APPROVED') THEN
    RETURN NEW;
  END IF;
  SELECT g."userId", g."contactEmail"
    INTO identity_user, identity_email
    FROM "potcasts_guest_identities" g
    WHERE g.id = NEW."guestIdentityId";
  PERFORM potcasts_reject_cross_seat(
    NEW."episodeId",
    'GUEST',
    identity_user,
    identity_email,
    NULL,
    NEW."guestIdentityId"
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION potcasts_guard_host_join()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  identity_user text;
  identity_email text;
BEGIN
  IF NEW.status NOT IN ('WAITING', 'APPROVED') THEN
    RETURN NEW;
  END IF;
  SELECT h."userId", h."contactEmail"
    INTO identity_user, identity_email
    FROM "potcasts_host_identities" h
    WHERE h.id = NEW."hostIdentityId";
  PERFORM potcasts_reject_second_host(NEW."episodeId", identity_user, identity_email);
  PERFORM potcasts_reject_cross_seat(
    NEW."episodeId",
    'HOST',
    identity_user,
    identity_email,
    NULL,
    NEW."hostIdentityId"
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION potcasts_guard_episode_host()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW."hostUserId" IS NOT DISTINCT FROM OLD."hostUserId" THEN
    RETURN NEW;
  END IF;
  IF NEW."hostUserId" IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM potcasts_reject_cross_seat(NEW.id, 'HOST', NEW."hostUserId", NULL, NULL, NULL);
  RETURN NEW;
END;
$$;

-- Replaces the live hash. Does not set revokedAt. The old hash is retained so it
-- cannot be stored again as a live secret. Accepted or revoked rows cannot rotate.
CREATE OR REPLACE FUNCTION potcasts_archive_invitation_secret()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  seat "PotcastsSeat";
BEGIN
  seat := TG_ARGV[0]::"PotcastsSeat";
  IF TG_OP = 'UPDATE' AND NEW."tokenHash" IS DISTINCT FROM OLD."tokenHash" THEN
    IF OLD."acceptedAt" IS NOT NULL OR OLD."revokedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'only an open invitation secret can be rotated';
    END IF;
    INSERT INTO "potcasts_retired_invitation_secrets" (
      "id", "seat", "invitationId", "tokenHash", "retiredAt"
    ) VALUES (
      gen_random_uuid()::text, seat, OLD.id, OLD."tokenHash", CURRENT_TIMESTAMP
    );
    NEW."rotatedAt" := CURRENT_TIMESTAMP;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM "potcasts_retired_invitation_secrets" retired
    WHERE retired."tokenHash" = NEW."tokenHash"
  ) THEN
    RAISE EXCEPTION 'invitation secret was retired';
  END IF;
  IF seat = 'GUEST' AND EXISTS (
    SELECT 1
    FROM "potcasts_host_invitations" other
    WHERE other."tokenHash" = NEW."tokenHash"
  ) THEN
    RAISE EXCEPTION 'invitation secret is already in use';
  END IF;
  IF seat = 'HOST' AND EXISTS (
    SELECT 1
    FROM "potcasts_invitations" other
    WHERE other."tokenHash" = NEW."tokenHash"
  ) THEN
    RAISE EXCEPTION 'invitation secret is already in use';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "potcasts_guest_invite_archive_secret"
BEFORE INSERT OR UPDATE OF "tokenHash" ON "potcasts_invitations"
FOR EACH ROW EXECUTE FUNCTION potcasts_archive_invitation_secret('GUEST');

CREATE TRIGGER "potcasts_host_invite_archive_secret"
BEFORE INSERT OR UPDATE OF "tokenHash" ON "potcasts_host_invitations"
FOR EACH ROW EXECUTE FUNCTION potcasts_archive_invitation_secret('HOST');

CREATE TRIGGER "potcasts_guest_invite_guard"
BEFORE INSERT OR UPDATE ON "potcasts_invitations"
FOR EACH ROW EXECUTE FUNCTION potcasts_guard_guest_invitation();

CREATE TRIGGER "potcasts_host_invite_guard"
BEFORE INSERT OR UPDATE ON "potcasts_host_invitations"
FOR EACH ROW EXECUTE FUNCTION potcasts_guard_host_invitation();

CREATE TRIGGER "potcasts_guest_join_guard"
BEFORE INSERT OR UPDATE OF "status" ON "potcasts_join_requests"
FOR EACH ROW EXECUTE FUNCTION potcasts_guard_guest_join();

CREATE TRIGGER "potcasts_host_join_guard"
BEFORE INSERT OR UPDATE OF "status" ON "potcasts_host_join_requests"
FOR EACH ROW EXECUTE FUNCTION potcasts_guard_host_join();

CREATE TRIGGER "potcasts_episode_host_guard"
BEFORE UPDATE OF "hostUserId" ON "potcasts_episodes"
FOR EACH ROW EXECUTE FUNCTION potcasts_guard_episode_host();
