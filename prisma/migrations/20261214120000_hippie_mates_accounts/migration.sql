-- Additive Hippie Mates accounts. Does not copy, merge, or delete dating rows.
-- Existing profiles keep userId and a null accountId, which satisfies the XOR check.
-- Do not apply this to production without a separate approval.
-- A later claim migration must replace dating_*_owner_xor before a row can hold both ids.

CREATE TYPE "DatingAccountRole" AS ENUM ('MEMBER', 'STAFF');
CREATE TYPE "DatingAccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

CREATE TABLE "dating_accounts" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "DatingAccountRole" NOT NULL DEFAULT 'MEMBER',
    "status" "DatingAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "dating_accounts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "dating_accounts_email_key" ON "dating_accounts"("email");

CREATE TABLE "dating_sessions" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dating_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "dating_sessions_accountId_idx" ON "dating_sessions"("accountId");

ALTER TABLE "dating_sessions"
    ADD CONSTRAINT "dating_sessions_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "dating_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "dating_profiles" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "dating_profiles" ADD COLUMN "accountId" TEXT;
CREATE UNIQUE INDEX "dating_profiles_accountId_key" ON "dating_profiles"("accountId");
ALTER TABLE "dating_profiles"
    ADD CONSTRAINT "dating_profiles_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "dating_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dating_profiles"
    ADD CONSTRAINT "dating_profiles_owner_xor"
    CHECK (("userId" IS NULL) <> ("accountId" IS NULL));

ALTER TABLE "dating_onboarding" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "dating_onboarding" ADD COLUMN "accountId" TEXT;
CREATE UNIQUE INDEX "dating_onboarding_accountId_key" ON "dating_onboarding"("accountId");
ALTER TABLE "dating_onboarding"
    ADD CONSTRAINT "dating_onboarding_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "dating_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dating_onboarding"
    ADD CONSTRAINT "dating_onboarding_owner_xor"
    CHECK (("userId" IS NULL) <> ("accountId" IS NULL));

ALTER TABLE "dating_reports" ADD COLUMN "reviewedByAccountId" TEXT;
ALTER TABLE "dating_reports"
    ADD CONSTRAINT "dating_reports_reviewedByAccountId_fkey"
    FOREIGN KEY ("reviewedByAccountId") REFERENCES "dating_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
