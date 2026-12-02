-- PC-M01 host audition. Does not change contest finalization.

CREATE TYPE "PotcastsAuditionStatus" AS ENUM ('SUBMITTED', 'NEEDS_INFORMATION', 'APPROVED', 'REJECTED');

CREATE TABLE "potcasts_audition_applications" (
    "id" TEXT NOT NULL,
    "applicantId" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "status" "PotcastsAuditionStatus" NOT NULL DEFAULT 'SUBMITTED',
    "statement" TEXT NOT NULL,
    "feedback" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "potcasts_audition_applications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_audition_materials" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "byteSize" INTEGER,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_audition_materials_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_host_eligibilities" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_host_eligibilities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_audition_audits" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "previousStatus" "PotcastsAuditionStatus" NOT NULL,
    "newStatus" "PotcastsAuditionStatus" NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_audition_audits_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "potcasts_audition_notices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "potcasts_audition_notices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "potcasts_audition_applications_applicantId_contestId_key" ON "potcasts_audition_applications"("applicantId", "contestId");
CREATE INDEX "potcasts_audition_applications_status_createdAt_idx" ON "potcasts_audition_applications"("status", "createdAt");
CREATE INDEX "potcasts_audition_applications_applicantId_createdAt_idx" ON "potcasts_audition_applications"("applicantId", "createdAt");
CREATE UNIQUE INDEX "potcasts_audition_materials_objectKey_key" ON "potcasts_audition_materials"("objectKey");
CREATE INDEX "potcasts_audition_materials_applicationId_createdAt_idx" ON "potcasts_audition_materials"("applicationId", "createdAt");
CREATE UNIQUE INDEX "potcasts_host_eligibilities_userId_key" ON "potcasts_host_eligibilities"("userId");
CREATE UNIQUE INDEX "potcasts_host_eligibilities_applicationId_key" ON "potcasts_host_eligibilities"("applicationId");
CREATE INDEX "potcasts_audition_audits_applicationId_createdAt_idx" ON "potcasts_audition_audits"("applicationId", "createdAt");
CREATE INDEX "potcasts_audition_audits_actorUserId_createdAt_idx" ON "potcasts_audition_audits"("actorUserId", "createdAt");
CREATE INDEX "potcasts_audition_notices_userId_createdAt_idx" ON "potcasts_audition_notices"("userId", "createdAt");

ALTER TABLE "potcasts_audition_applications" ADD CONSTRAINT "potcasts_audition_applications_applicantId_fkey" FOREIGN KEY ("applicantId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_audition_applications" ADD CONSTRAINT "potcasts_audition_applications_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "contests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_audition_materials" ADD CONSTRAINT "potcasts_audition_materials_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "potcasts_audition_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_eligibilities" ADD CONSTRAINT "potcasts_host_eligibilities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_host_eligibilities" ADD CONSTRAINT "potcasts_host_eligibilities_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "potcasts_audition_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_audition_audits" ADD CONSTRAINT "potcasts_audition_audits_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "potcasts_audition_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "potcasts_audition_audits" ADD CONSTRAINT "potcasts_audition_audits_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "potcasts_audition_notices" ADD CONSTRAINT "potcasts_audition_notices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "potcasts_audition_notices" ADD CONSTRAINT "potcasts_audition_notices_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "potcasts_audition_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
