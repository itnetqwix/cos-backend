-- Ripmates onboarding rebuild: resumable onboarding, phone verification, profile details,
-- and liveness verification sessions. Additive only. No existing column is changed.

-- CreateEnum
CREATE TYPE "DatingLivenessStatus" AS ENUM ('PENDING', 'PROCESSING', 'FULFILLED', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DatingLivenessChannel" AS ENUM ('DESKTOP', 'MOBILE_HANDOFF');

-- AlterEnum (PostgreSQL 12+ allows several ADD VALUE statements in one migration)
ALTER TYPE "DatingIntention" ADD VALUE 'SHORT_TERM';
ALTER TYPE "DatingIntention" ADD VALUE 'OPEN_TO_EXPLORING';

-- AlterEnum
ALTER TYPE "CannabisExperienceLevel" ADD VALUE 'OCCASIONAL_CONSUMER';
ALTER TYPE "CannabisExperienceLevel" ADD VALUE 'REGULAR_CONSUMER';

-- AlterTable
ALTER TABLE "dating_profiles" ADD COLUMN     "cannabisVibes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "childrenStatus" TEXT,
ADD COLUMN     "connectionTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "educationLevel" TEXT,
ADD COLUMN     "ethnicity" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "familyPlans" TEXT,
ADD COLUMN     "fieldVisibility" JSONB,
ADD COLUMN     "firstName" TEXT,
ADD COLUMN     "genderIdentity" TEXT,
ADD COLUMN     "genderSelfDescription" TEXT,
ADD COLUMN     "heightCm" INTEGER,
ADD COLUMN     "hometownCity" TEXT,
ADD COLUMN     "hometownCountry" TEXT,
ADD COLUMN     "hometownState" TEXT,
ADD COLUMN     "jobTitle" TEXT,
ADD COLUMN     "lastName" TEXT,
ADD COLUMN     "politics" TEXT,
ADD COLUMN     "pronouns" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "religion" TEXT,
ADD COLUMN     "schoolEndYear" INTEGER,
ADD COLUMN     "schoolStartYear" INTEGER,
ADD COLUMN     "sexCharacteristics" TEXT,
ADD COLUMN     "sexuality" TEXT,
ADD COLUMN     "workplace" TEXT;

ALTER TABLE "dating_profiles" ADD CONSTRAINT "chk_dating_profile_height" CHECK ("heightCm" IS NULL OR ("heightCm" >= 90 AND "heightCm" <= 250));

-- CreateTable
CREATE TABLE "dating_onboarding" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "currentStep" TEXT NOT NULL DEFAULT 'phone',
    "answers" JSONB NOT NULL DEFAULT '{}',
    "phoneE164" TEXT,
    "phoneVerifiedAt" TIMESTAMP(3),
    "pendingPhone" TEXT,
    "otpCodeHash" TEXT,
    "otpExpiresAt" TIMESTAMP(3),
    "otpSentAt" TIMESTAMP(3),
    "otpAttempts" INTEGER NOT NULL DEFAULT 0,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dating_onboarding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dating_verification_sessions" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "status" "DatingLivenessStatus" NOT NULL DEFAULT 'PENDING',
    "channel" "DatingLivenessChannel" NOT NULL DEFAULT 'DESKTOP',
    "provider" TEXT NOT NULL,
    "providerReference" TEXT,
    "challenge" TEXT NOT NULL,
    "selfieObjectKey" TEXT,
    "clipObjectKey" TEXT,
    "failureReason" TEXT,
    "consentedAt" TIMESTAMP(3) NOT NULL,
    "handoffEmail" TEXT,
    "handoffCodeHash" TEXT,
    "handoffCodeExpiresAt" TIMESTAMP(3),
    "handoffAttempts" INTEGER NOT NULL DEFAULT 0,
    "handoffTokenHash" TEXT,
    "handoffTokenExpiresAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dating_verification_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dating_onboarding_userId_key" ON "dating_onboarding"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "dating_onboarding_phoneE164_key" ON "dating_onboarding"("phoneE164");

-- CreateIndex
CREATE UNIQUE INDEX "dating_verification_sessions_selfieObjectKey_key" ON "dating_verification_sessions"("selfieObjectKey");

-- CreateIndex
CREATE UNIQUE INDEX "dating_verification_sessions_clipObjectKey_key" ON "dating_verification_sessions"("clipObjectKey");

-- CreateIndex
CREATE UNIQUE INDEX "dating_verification_sessions_handoffCodeHash_key" ON "dating_verification_sessions"("handoffCodeHash");

-- CreateIndex
CREATE UNIQUE INDEX "dating_verification_sessions_handoffTokenHash_key" ON "dating_verification_sessions"("handoffTokenHash");

-- CreateIndex
CREATE INDEX "dating_verification_sessions_profileId_createdAt_idx" ON "dating_verification_sessions"("profileId", "createdAt");

-- CreateIndex
CREATE INDEX "dating_verification_sessions_status_submittedAt_idx" ON "dating_verification_sessions"("status", "submittedAt");

-- AddForeignKey
ALTER TABLE "dating_onboarding" ADD CONSTRAINT "dating_onboarding_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dating_verification_sessions" ADD CONSTRAINT "dating_verification_sessions_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "dating_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
