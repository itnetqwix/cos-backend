-- CH-1 Comedy Highlights foundation. New tables only.
-- Does not alter contest, POTCasts, Ripmates, Zooteer, Pledge, or One Toke tables.
-- Does not drop indexes, constraints, or rows.
-- Partial unique index: one active (deletedAt IS NULL) row per normalizedUrl.
-- A removed highlight can be submitted again. Prisma cannot model this WHERE clause.

-- CreateEnum
CREATE TYPE "ComedySourcePlatform" AS ENUM ('YOUTUBE', 'INSTAGRAM', 'TIKTOK');

-- CreateEnum
CREATE TYPE "ComedyContentStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'PUBLISHED', 'UNPUBLISHED');

-- CreateTable
CREATE TABLE "comedy_categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "comedy_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comedy_contents" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "submitterId" TEXT NOT NULL,
    "submittedByRole" "Role" NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "normalizedUrl" TEXT NOT NULL,
    "platform" "ComedySourcePlatform" NOT NULL,
    "externalId" TEXT NOT NULL,
    "embedPath" TEXT,
    "sourceCreatorName" TEXT,
    "sourceCreatorUrl" TEXT,
    "thumbnailObjectKey" TEXT,
    "status" "ComedyContentStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "rejectionReason" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "unpublishedAt" TIMESTAMP(3),
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "featuredAt" TIMESTAMP(3),
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "deletedById" TEXT,
    "removalReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "comedy_contents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comedy_likes" (
    "id" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comedy_likes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comedy_moderation_events" (
    "id" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previousStatus" "ComedyContentStatus",
    "newStatus" "ComedyContentStatus",
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comedy_moderation_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "comedy_categories_slug_key" ON "comedy_categories"("slug");

-- CreateIndex
CREATE INDEX "comedy_categories_isActive_sortOrder_idx" ON "comedy_categories"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "comedy_contents_status_publishedAt_idx" ON "comedy_contents"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "comedy_contents_submitterId_createdAt_idx" ON "comedy_contents"("submitterId", "createdAt");

-- CreateIndex
CREATE INDEX "comedy_contents_categoryId_status_idx" ON "comedy_contents"("categoryId", "status");

-- CreateIndex
CREATE INDEX "comedy_contents_isFeatured_featuredAt_idx" ON "comedy_contents"("isFeatured", "featuredAt");

-- CreateIndex
CREATE INDEX "comedy_contents_likeCount_idx" ON "comedy_contents"("likeCount");

-- CreateIndex
CREATE INDEX "comedy_contents_platform_externalId_idx" ON "comedy_contents"("platform", "externalId");

-- CreateIndex
CREATE INDEX "comedy_contents_normalizedUrl_idx" ON "comedy_contents"("normalizedUrl");

-- Active source URLs are unique. Soft-deleted rows keep normalizedUrl and do not block a new submission.
CREATE UNIQUE INDEX "comedy_contents_normalizedUrl_active_key"
ON "comedy_contents"("normalizedUrl")
WHERE "deletedAt" IS NULL;

ALTER TABLE "comedy_contents" ADD CONSTRAINT "comedy_contents_like_count_nonnegative"
CHECK ("likeCount" >= 0);

-- CreateIndex
CREATE INDEX "comedy_likes_contentId_createdAt_idx" ON "comedy_likes"("contentId", "createdAt");

-- CreateIndex
CREATE INDEX "comedy_likes_userId_createdAt_idx" ON "comedy_likes"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "comedy_likes_contentId_userId_key" ON "comedy_likes"("contentId", "userId");

-- CreateIndex
CREATE INDEX "comedy_moderation_events_contentId_createdAt_idx" ON "comedy_moderation_events"("contentId", "createdAt");

-- CreateIndex
CREATE INDEX "comedy_moderation_events_actorId_createdAt_idx" ON "comedy_moderation_events"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "comedy_contents" ADD CONSTRAINT "comedy_contents_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "comedy_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comedy_contents" ADD CONSTRAINT "comedy_contents_submitterId_fkey" FOREIGN KEY ("submitterId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comedy_contents" ADD CONSTRAINT "comedy_contents_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comedy_contents" ADD CONSTRAINT "comedy_contents_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comedy_likes" ADD CONSTRAINT "comedy_likes_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "comedy_contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comedy_likes" ADD CONSTRAINT "comedy_likes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comedy_moderation_events" ADD CONSTRAINT "comedy_moderation_events_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "comedy_contents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comedy_moderation_events" ADD CONSTRAINT "comedy_moderation_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
