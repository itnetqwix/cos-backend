# Postgres to MongoDB Mapping

Status: Phase 4 draft for review. No backend code changes.
Source: `prisma/schema.prisma` on `migration/postgres-to-mongodb` (`f8b7800`).
Live Neon catalog: **not verified** (quota exceeded).

## Global conversion rules

| Postgres / Prisma | MongoDB |
|---|---|
| Table `@@map("snake_case")` | Collection of the same name |
| `id String @id` UUID | `_id` string, same UUID. Repositories map `_id` back to `id` in API payloads |
| `RipskisCounter.id = "singleton"` | `_id: "singleton"` |
| `ChatRead @@id([friendshipId, userId])` | `_id: friendshipId + ":" + userId`; keep both fields |
| `DatingSession.id` | Keep existing string as `_id` |
| `String` / `@db.Text` | UTF-8 string |
| `Int` | BSON int32 unless a live value exceeds int32 |
| `Float` | BSON double. Score rounding stays in application code |
| Counter totals stored as `String` | Keep string |
| `Boolean` | bool |
| `DateTime` | BSON Date, UTC |
| `Json` | embedded object or array, same keys |
| `String[]` | array of strings |
| Enum | string of the current enum value |
| Optional Prisma field | omit or `null`; reads treat missing and `null` as equivalent where Postgres used NULL |
| Relation field | not stored; keep the FK scalar |
| `onDelete` | application transaction in the owning repository/service |

## API identity rule

Frontend JSON currently uses `id`, not `_id`. Every repository read must project `id: doc._id`. Writes accept `id` and persist it as `_id`.

## `users` (`User`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `email` | `String` | `email` | string | no | unique |
| `passwordHash` | `String` | `passwordHash` | string | no |  |
| `name` | `String` | `name` | string | no |  |
| `role` | `Role` | `role` | string enum | no | default CREATOR |
| `accountStatus` | `AccountStatus` | `accountStatus` | string enum | no | default ACTIVE |
| `testerStatus` | `TesterStatus` | `testerStatus` | string enum | no | default NOT_VERIFIED |
| `reviewApprovalEnabled` | `Boolean` | `reviewApprovalEnabled` | bool | no | default false |
| `testerBio` | `String?` | `testerBio` | string | yes | text |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |
| `emailVerifiedAt` | `DateTime?` | `emailVerifiedAt` | date | yes |  |
| `avatarObjectKey` | `String?` | `avatarObjectKey` | string | yes |  |
| `pledgeIntroSeenAt` | `DateTime?` | `pledgeIntroSeenAt` | date | yes |  |
| `pledgeIntroVersion` | `String?` | `pledgeIntroVersion` | string | yes |  |

## `categories` (`Category`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `name` | `String` | `name` | string | no |  |
| `slug` | `String` | `slug` | string | no | unique |
| `description` | `String?` | `description` | string | yes |  |
| `isActive` | `Boolean` | `isActive` | bool | no | default true |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `contests` (`Contest`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `categoryId` | `String?` | `categoryId` | string | yes |  |
| `title` | `String` | `title` | string | no |  |
| `description` | `String` | `description` | string | no | text |
| `tagline` | `String?` | `tagline` | string | yes |  |
| `bannerUrl` | `String?` | `bannerUrl` | string | yes |  |
| `bannerObjectKey` | `String?` | `bannerObjectKey` | string | yes |  |
| `thumbnailUrl` | `String?` | `thumbnailUrl` | string | yes |  |
| `status` | `ContestStatus` | `status` | string enum | no | default DRAFT |
| `timezone` | `String` | `timezone` | string | no | default "Asia/Kolkata" |
| `startDate` | `DateTime` | `startDate` | date | no |  |
| `endDate` | `DateTime` | `endDate` | date | no |  |
| `votingClosesAt` | `DateTime?` | `votingClosesAt` | date | yes |  |
| `seriesSlug` | `String?` | `seriesSlug` | string | yes |  |
| `cycleMonth` | `String?` | `cycleMonth` | string | yes |  |
| `isRecurringMonthly` | `Boolean` | `isRecurringMonthly` | bool | no | default false |
| `minOverallVoters` | `Int` | `minOverallVoters` | int | no | default 10 |
| `minCategoryVoters` | `Int` | `minCategoryVoters` | int | no | default 5 |
| `configFrozenAt` | `DateTime?` | `configFrozenAt` | date | yes |  |
| `isWinnersFinalized` | `Boolean` | `isWinnersFinalized` | bool | no | default false |
| `winnersFinalizedAt` | `DateTime?` | `winnersFinalizedAt` | date | yes |  |
| `winnersData` | `Json?` | `winnersData` | object|array | yes |  |
| `scoringCategories` | `Json?` | `scoringCategories` | object|array | yes |  |
| `combinedScoreEnabled` | `Boolean` | `combinedScoreEnabled` | bool | no | default false |
| `winnerCount` | `Int?` | `winnerCount` | int | yes |  |
| `maxVideoSizeMb` | `Int?` | `maxVideoSizeMb` | int | yes |  |
| `maxVideoDurationSeconds` | `Int?` | `maxVideoDurationSeconds` | int | yes |  |
| `allowedVideoFormats` | `Json?` | `allowedVideoFormats` | object|array | yes |  |
| `rankingNeedsReview` | `Boolean` | `rankingNeedsReview` | bool | no | default false |
| `prizeSummary` | `String?` | `prizeSummary` | string | yes |  |
| `rules` | `Json?` | `rules` | object|array | yes |  |
| `autoAdvanceDelayMs` | `Int` | `autoAdvanceDelayMs` | int | no | default 1800 |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `submissions` (`Submission`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `domain` | `VideoDomain` | `domain` | string enum | no | default REGULAR |
| `contestId` | `String` | `contestId` | string | no |  |
| `creatorId` | `String` | `creatorId` | string | no |  |
| `title` | `String` | `title` | string | no |  |
| `description` | `String?` | `description` | string | yes | text |
| `videoUrl` | `String` | `videoUrl` | string | no |  |
| `objectKey` | `String` | `objectKey` | string | no | unique |
| `thumbnailUrl` | `String?` | `thumbnailUrl` | string | yes |  |
| `durationSeconds` | `Int` | `durationSeconds` | int | no |  |
| `status` | `SubmissionStatus` | `status` | string enum | no | default PENDING_REVIEW |
| `rejectionReason` | `String?` | `rejectionReason` | string | yes | text |
| `moderatedById` | `String?` | `moderatedById` | string | yes |  |
| `moderatedAt` | `DateTime?` | `moderatedAt` | date | yes |  |
| `tags` | `String[]` | `tags` | array | no |  |
| `communityScore` | `Float` | `communityScore` | double | no | default 0 |
| `totalVotes` | `Int` | `totalVotes` | int | no | default 0 |
| `deletedAt` | `DateTime?` | `deletedAt` | date | yes |  |
| `deletedById` | `String?` | `deletedById` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |
| `categoryId` | `String?` | `categoryId` | string | yes |  |
| `otherCategoryLabel` | `String?` | `otherCategoryLabel` | string | yes |  |

## `audit_logs` (`AuditLog`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `submissionId` | `String?` | `submissionId` | string | yes |  |
| `actorId` | `String` | `actorId` | string | no |  |
| `action` | `AuditAction` | `action` | string enum | no |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `metadata` | `Json?` | `metadata` | object|array | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `ratings` (`Rating`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `submissionId` | `String` | `submissionId` | string | no |  |
| `userId` | `String?` | `userId` | string | yes |  |
| `guestVoterId` | `String?` | `guestVoterId` | string | yes |  |
| `voterFingerprint` | `String?` | `voterFingerprint` | string | yes |  |
| `voterIpHash` | `String?` | `voterIpHash` | string | yes |  |
| `rating` | `Int` | `rating` | int | no |  |
| `categoryScores` | `Json?` | `categoryScores` | object|array | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `comments` (`Comment`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `submissionId` | `String` | `submissionId` | string | no |  |
| `authorId` | `String` | `authorId` | string | no |  |
| `body` | `String` | `body` | string | no | text |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `creator_warnings` (`CreatorWarning`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `creatorId` | `String` | `creatorId` | string | no |  |
| `issuedById` | `String` | `issuedById` | string | no |  |
| `reason` | `String` | `reason` | string | no | text |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `creator_activity_logs` (`CreatorActivityLog`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `creatorId` | `String` | `creatorId` | string | no |  |
| `action` | `CreatorActivityAction` | `action` | string enum | no |  |
| `description` | `String?` | `description` | string | yes | text |
| `metadata` | `Json?` | `metadata` | object|array | yes |  |
| `relatedSubmissionId` | `String?` | `relatedSubmissionId` | string | yes |  |
| `relatedContestId` | `String?` | `relatedContestId` | string | yes |  |
| `performedByUserId` | `String?` | `performedByUserId` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `friendships` (`Friendship`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userLowId` | `String` | `userLowId` | string | no |  |
| `userHighId` | `String` | `userHighId` | string | no |  |
| `requesterId` | `String` | `requesterId` | string | no |  |
| `status` | `FriendshipStatus` | `status` | string enum | no | default PENDING |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `chat_messages` (`ChatMessage`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `friendshipId` | `String` | `friendshipId` | string | no |  |
| `senderId` | `String` | `senderId` | string | no |  |
| `body` | `String?` | `body` | string | yes | text |
| `attachmentKey` | `String?` | `attachmentKey` | string | yes | unique |
| `attachmentKind` | `ChatAttachmentKind?` | `attachmentKind` | string enum | yes |  |
| `attachmentMime` | `String?` | `attachmentMime` | string | yes |  |
| `attachmentBytes` | `Int?` | `attachmentBytes` | int | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `chat_reads` (`ChatRead`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `friendshipId` | `String` | `friendshipId` | string | no |  |
| `userId` | `String` | `userId` | string | no |  |
| `lastReadAt` | `DateTime` | `lastReadAt` | date | no | default now() |
| composite PK | `friendshipId, userId` | `_id` | string | no | `friendshipId:userId` |

## `notifications` (`Notification`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String` | `userId` | string | no |  |
| `type` | `NotificationType` | `type` | string enum | no |  |
| `title` | `String` | `title` | string | no |  |
| `body` | `String?` | `body` | string | yes | text |
| `submissionId` | `String?` | `submissionId` | string | yes |  |
| `readAt` | `DateTime?` | `readAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `ripskis_counter` (`RipskisCounter`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default "singleton"; API still returns id |
| `startingEstimate` | `String` | `startingEstimate` | string | no |  |
| `remainderMicros` | `Int` | `remainderMicros` | int | no | default 0 |
| `anchorAt` | `DateTime` | `anchorAt` | date | no |  |
| `paused` | `Boolean` | `paused` | bool | no | default false |
| `frozenHits` | `String?` | `frozenHits` | string | yes |  |
| `baseRatePerSecond` | `Float` | `baseRatePerSecond` | double | no |  |
| `estimatedUsers` | `String` | `estimatedUsers` | string | no | default "256000000" |
| `averageUsesPerUserPerDay` | `Float` | `averageUsesPerUserPerDay` | double | no | default 3.2 |
| `manualRatePerSecond` | `Float?` | `manualRatePerSecond` | double | yes |  |
| `useAssumptions` | `Boolean` | `useAssumptions` | bool | no | default false |
| `weekdayMultipliers` | `Json` | `weekdayMultipliers` | object|array | no |  |
| `fridayBoost` | `Float` | `fridayBoost` | double | no |  |
| `weekendBoost` | `Float` | `weekendBoost` | double | no |  |
| `april20Multiplier` | `Float` | `april20Multiplier` | double | no |  |
| `specialMonth` | `Int` | `specialMonth` | int | no | default 4 |
| `specialDay` | `Int` | `specialDay` | int | no | default 20 |
| `specialMode` | `String` | `specialMode` | string | no | default "override" |
| `specialDates` | `Json` | `specialDates` | object|array | no | default "[]" |
| `pendingConfig` | `Json?` | `pendingConfig` | object|array | yes |  |
| `enabled` | `Boolean` | `enabled` | bool | no | default true |
| `timezone` | `String` | `timezone` | string | no |  |
| `provisional` | `Boolean` | `provisional` | bool | no | default true |
| `title` | `String` | `title` | string | no |  |
| `subtitle` | `String` | `subtitle` | string | no |  |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |
| `updatedById` | `String?` | `updatedById` | string | yes |  |

## `ripskis_counter_audits` (`RipskisCounterAudit`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `actorId` | `String` | `actorId` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `before` | `Json` | `before` | object|array | no |  |
| `after` | `Json` | `after` | object|array | no |  |

## `product_types` (`ProductType`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `name` | `String` | `name` | string | no |  |
| `slug` | `String` | `slug` | string | no | unique |
| `isActive` | `Boolean` | `isActive` | bool | no | default true |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `products` (`Product`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `name` | `String` | `name` | string | no |  |
| `brandName` | `String` | `brandName` | string | no |  |
| `productTypeId` | `String` | `productTypeId` | string | no |  |
| `description` | `String?` | `description` | string | yes | text |
| `imageUrl` | `String?` | `imageUrl` | string | yes |  |
| `imageObjectKey` | `String?` | `imageObjectKey` | string | yes |  |
| `strain` | `String?` | `strain` | string | yes |  |
| `batchNumber` | `String?` | `batchNumber` | string | yes |  |
| `reportedThcPercent` | `Float?` | `reportedThcPercent` | double | yes |  |
| `reportedCbdPercent` | `Float?` | `reportedCbdPercent` | double | yes |  |
| `isActive` | `Boolean` | `isActive` | bool | no | default true |
| `approvalStatus` | `ProductApprovalStatus` | `approvalStatus` | string enum | no | default APPROVED |
| `submittedById` | `String?` | `submittedById` | string | yes |  |
| `rejectionReason` | `String?` | `rejectionReason` | string | yes | text |
| `reviewedById` | `String?` | `reviewedById` | string | yes |  |
| `reviewedAt` | `DateTime?` | `reviewedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `review_categories` (`ReviewCategory`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `name` | `String` | `name` | string | no |  |
| `slug` | `String` | `slug` | string | no | unique |
| `description` | `String?` | `description` | string | yes | text |
| `defaultWeight` | `Float` | `defaultWeight` | double | no | default 1.0 |
| `sortOrder` | `Int` | `sortOrder` | int | no | default 0 |
| `isActive` | `Boolean` | `isActive` | bool | no | default true |
| `mergedIntoId` | `String?` | `mergedIntoId` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `review_category_proposals` (`ReviewCategoryProposal`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `name` | `String` | `name` | string | no |  |
| `description` | `String` | `description` | string | no | text |
| `status` | `CategoryProposalStatus` | `status` | string enum | no | default PENDING |
| `proposerId` | `String` | `proposerId` | string | no |  |
| `reviewedById` | `String?` | `reviewedById` | string | yes |  |
| `reviewReason` | `String?` | `reviewReason` | string | yes | text |
| `reviewedAt` | `DateTime?` | `reviewedAt` | date | yes |  |
| `approvedCategoryId` | `String?` | `approvedCategoryId` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `product_reviews` (`ProductReview`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `productId` | `String` | `productId` | string | no |  |
| `testerId` | `String` | `testerId` | string | no |  |
| `status` | `ReviewStatus` | `status` | string enum | no | default DRAFT |
| `dispensaryName` | `String?` | `dispensaryName` | string | yes |  |
| `dispensaryAddress` | `String?` | `dispensaryAddress` | string | yes |  |
| `city` | `String?` | `city` | string | yes |  |
| `state` | `String?` | `state` | string | yes |  |
| `country` | `String?` | `country` | string | yes | default "USA" |
| `videoUrl` | `String` | `videoUrl` | string | no |  |
| `videoObjectKey` | `String` | `videoObjectKey` | string | no | unique |
| `thumbnailUrl` | `String?` | `thumbnailUrl` | string | yes |  |
| `durationSeconds` | `Int` | `durationSeconds` | int | no |  |
| `overallScore` | `Float` | `overallScore` | double | no | default 0 |
| `weightsSnapshot` | `Json` | `weightsSnapshot` | object|array | no |  |
| `reviewNotes` | `String?` | `reviewNotes` | string | yes | text |
| `changeRequestNotes` | `String?` | `changeRequestNotes` | string | yes | text |
| `rejectionReason` | `String?` | `rejectionReason` | string | yes | text |
| `createdByAdminId` | `String?` | `createdByAdminId` | string | yes |  |
| `approvedById` | `String?` | `approvedById` | string | yes |  |
| `approvedAt` | `DateTime?` | `approvedAt` | date | yes |  |
| `publishedAt` | `DateTime?` | `publishedAt` | date | yes |  |
| `publishedRevisionId` | `String?` | `publishedRevisionId` | string | yes |  |
| `deletedAt` | `DateTime?` | `deletedAt` | date | yes |  |
| `deletedById` | `String?` | `deletedById` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `review_category_scores` (`ReviewCategoryScore`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `reviewId` | `String` | `reviewId` | string | no |  |
| `categoryId` | `String` | `categoryId` | string | no |  |
| `score` | `Int` | `score` | int | no |  |
| `weightApplied` | `Float` | `weightApplied` | double | no |  |

## `review_revisions` (`ReviewRevision`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `reviewId` | `String` | `reviewId` | string | no |  |
| `version` | `Int` | `version` | int | no |  |
| `productId` | `String` | `productId` | string | no |  |
| `overallScore` | `Float` | `overallScore` | double | no |  |
| `scoresSnapshot` | `Json` | `scoresSnapshot` | object|array | no |  |
| `weightsSnapshot` | `Json` | `weightsSnapshot` | object|array | no |  |
| `productSnapshot` | `Json` | `productSnapshot` | object|array | no |  |
| `videoObjectKey` | `String` | `videoObjectKey` | string | no |  |
| `videoUrl` | `String` | `videoUrl` | string | no |  |
| `thumbnailUrl` | `String?` | `thumbnailUrl` | string | yes |  |
| `durationSeconds` | `Int` | `durationSeconds` | int | no |  |
| `reviewNotes` | `String?` | `reviewNotes` | string | yes | text |
| `changeRequestNotes` | `String?` | `changeRequestNotes` | string | yes | text |
| `dispensaryName` | `String?` | `dispensaryName` | string | yes |  |
| `dispensaryAddress` | `String?` | `dispensaryAddress` | string | yes |  |
| `city` | `String?` | `city` | string | yes |  |
| `state` | `String?` | `state` | string | yes |  |
| `country` | `String?` | `country` | string | yes | default "USA" |
| `changedById` | `String` | `changedById` | string | no |  |
| `changeReason` | `String?` | `changeReason` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `tester_applications` (`TesterApplication`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String` | `userId` | string | no |  |
| `status` | `TesterApplicationStatus` | `status` | string enum | no | default PENDING |
| `fullName` | `String` | `fullName` | string | no |  |
| `email` | `String` | `email` | string | no |  |
| `phoneNumber` | `String?` | `phoneNumber` | string | yes |  |
| `avatarUrl` | `String?` | `avatarUrl` | string | yes |  |
| `city` | `String?` | `city` | string | yes |  |
| `state` | `String?` | `state` | string | yes |  |
| `country` | `String?` | `country` | string | yes | default "USA" |
| `bio` | `String?` | `bio` | string | yes | text |
| `experienceYears` | `Int?` | `experienceYears` | int | yes |  |
| `preferredProductTypes` | `String[]` | `preferredProductTypes` | array | no | default [] |
| `languages` | `String[]` | `languages` | array | no | default [] |
| `credentials` | `String?` | `credentials` | string | yes | text |
| `sampleReviewUrl` | `String?` | `sampleReviewUrl` | string | yes |  |
| `portfolioUrls` | `String[]` | `portfolioUrls` | array | no | default [] |
| `applicantNotes` | `String?` | `applicantNotes` | string | yes | text |
| `informationRequestedNotes` | `String?` | `informationRequestedNotes` | string | yes | text |
| `informationResponseNotes` | `String?` | `informationResponseNotes` | string | yes | text |
| `rejectionReason` | `String?` | `rejectionReason` | string | yes | text |
| `reviewedById` | `String?` | `reviewedById` | string | yes |  |
| `reviewedAt` | `DateTime?` | `reviewedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `tester_audit_logs` (`TesterAuditLog`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `actorId` | `String` | `actorId` | string | no |  |
| `targetUserId` | `String` | `targetUserId` | string | no |  |
| `applicationId` | `String?` | `applicationId` | string | yes |  |
| `action` | `String` | `action` | string | no |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `metadata` | `Json?` | `metadata` | object|array | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `toke_audit_logs` (`TokeAuditLog`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `actorId` | `String` | `actorId` | string | no |  |
| `entityType` | `String` | `entityType` | string | no |  |
| `entityId` | `String` | `entityId` | string | no |  |
| `action` | `String` | `action` | string | no |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `details` | `Json?` | `details` | object|array | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `password_reset_tokens` (`PasswordResetToken`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String` | `userId` | string | no |  |
| `tokenHash` | `String` | `tokenHash` | string | no | unique |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `usedAt` | `DateTime?` | `usedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `email_verification_tokens` (`EmailVerificationToken`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String` | `userId` | string | no |  |
| `tokenHash` | `String` | `tokenHash` | string | no | unique |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `usedAt` | `DateTime?` | `usedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `zooteer_rooms` (`ZooteerRoom`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `code` | `String` | `code` | string | no | unique |
| `name` | `String` | `name` | string | no |  |
| `description` | `String?` | `description` | string | yes | text |
| `status` | `ZooteerRoomStatus` | `status` | string enum | no | default OPEN |
| `hostId` | `String` | `hostId` | string | no |  |
| `createdById` | `String` | `createdById` | string | no |  |
| `maxParticipants` | `Int` | `maxParticipants` | int | no | default 20 |
| `idleTimeoutSeconds` | `Int` | `idleTimeoutSeconds` | int | no | default 3600 |
| `closedAt` | `DateTime?` | `closedAt` | date | yes |  |
| `closedById` | `String?` | `closedById` | string | yes |  |
| `deletedAt` | `DateTime?` | `deletedAt` | date | yes |  |
| `deletedById` | `String?` | `deletedById` | string | yes |  |
| `livekitRoomName` | `String?` | `livekitRoomName` | string | yes | unique |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `zooteer_participants` (`ZooteerParticipant`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `roomId` | `String` | `roomId` | string | no |  |
| `userId` | `String` | `userId` | string | no |  |
| `status` | `ZooteerParticipantStatus` | `status` | string enum | no | default ACTIVE |
| `participantRole` | `ZooteerParticipantRole` | `participantRole` | string enum | no |  |
| `firstJoinedAt` | `DateTime` | `firstJoinedAt` | date | no |  |
| `lastJoinedAt` | `DateTime` | `lastJoinedAt` | date | no |  |
| `leftAt` | `DateTime?` | `leftAt` | date | yes |  |
| `disconnectedAt` | `DateTime?` | `disconnectedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `zooteer_room_events` (`ZooteerRoomEvent`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `roomId` | `String` | `roomId` | string | no |  |
| `actorUserId` | `String` | `actorUserId` | string | no |  |
| `type` | `ZooteerRoomEventType` | `type` | string enum | no |  |
| `payload` | `Json?` | `payload` | object|array | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `zooteer_audit_logs` (`ZooteerAuditLog`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `roomId` | `String` | `roomId` | string | no |  |
| `actorUserId` | `String` | `actorUserId` | string | no |  |
| `action` | `ZooteerAuditAction` | `action` | string enum | no |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `metadata` | `Json?` | `metadata` | object|array | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `zooteer_invitations` (`ZooteerInvitation`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `roomId` | `String` | `roomId` | string | no |  |
| `inviteeUserId` | `String` | `inviteeUserId` | string | no |  |
| `tokenHash` | `String` | `tokenHash` | string | no | unique |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `acceptedAt` | `DateTime?` | `acceptedAt` | date | yes |  |
| `revokedAt` | `DateTime?` | `revokedAt` | date | yes |  |
| `createdById` | `String` | `createdById` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `zooteer_abuse_reports` (`ZooteerAbuseReport`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `roomId` | `String` | `roomId` | string | no |  |
| `reporterId` | `String` | `reporterId` | string | no |  |
| `reportedUserId` | `String` | `reportedUserId` | string | no |  |
| `category` | `ZooteerReportCategory` | `category` | string enum | no |  |
| `description` | `String?` | `description` | string | yes | text |
| `status` | `ZooteerReportStatus` | `status` | string enum | no | default OPEN |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |
| `reviewedAt` | `DateTime?` | `reviewedAt` | date | yes |  |
| `reviewedById` | `String?` | `reviewedById` | string | yes |  |

## `dating_accounts` (`DatingAccount`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `email` | `String` | `email` | string | no | unique |
| `passwordHash` | `String` | `passwordHash` | string | no |  |
| `role` | `DatingAccountRole` | `role` | string enum | no | default MEMBER |
| `status` | `DatingAccountStatus` | `status` | string enum | no | default ACTIVE |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `dating_sessions` (`DatingSession`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | API still returns id |
| `accountId` | `String` | `accountId` | string | no |  |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `dating_profiles` (`DatingProfile`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String?` | `userId` | string | yes | unique |
| `accountId` | `String?` | `accountId` | string | yes | unique |
| `displayName` | `String` | `displayName` | string | no |  |
| `birthDate` | `DateTime?` | `birthDate` | date | yes |  |
| `statedAge` | `Int?` | `statedAge` | int | yes |  |
| `gender` | `DatingGender` | `gender` | string enum | no |  |
| `interestedIn` | `String[]` | `interestedIn` | array | no |  |
| `bio` | `String?` | `bio` | string | yes | text |
| `datingIntention` | `DatingIntention` | `datingIntention` | string enum | no | default NOT_SURE |
| `consumptionHabits` | `String[]` | `consumptionHabits` | array | no |  |
| `favoriteStrains` | `String[]` | `favoriteStrains` | array | no |  |
| `cannabisExperienceLevel` | `CannabisExperienceLevel` | `cannabisExperienceLevel` | string enum | no | default CASUAL_PUFFER |
| `favoriteMethods` | `String[]` | `favoriteMethods` | array | no |  |
| `lifestyleInterests` | `String[]` | `lifestyleInterests` | array | no |  |
| `city` | `String` | `city` | string | no |  |
| `state` | `String` | `state` | string | no |  |
| `country` | `String` | `country` | string | no | default "USA" |
| `latitudeFuzzy` | `Float?` | `latitudeFuzzy` | double | yes |  |
| `longitudeFuzzy` | `Float?` | `longitudeFuzzy` | double | yes |  |
| `voiceIntroObjectKey` | `String?` | `voiceIntroObjectKey` | string | yes | unique |
| `voiceIntroDurationSeconds` | `Int?` | `voiceIntroDurationSeconds` | int | yes |  |
| `vibeAnswers` | `Json?` | `vibeAnswers` | object|array | yes |  |
| `profilePrompts` | `Json?` | `profilePrompts` | object|array | yes |  |
| `verificationStatus` | `DatingVerificationStatus` | `verificationStatus` | string enum | no | default UNVERIFIED |
| `verificationPhotoKey` | `String?` | `verificationPhotoKey` | string | yes |  |
| `status` | `DatingProfileStatus` | `status` | string enum | no | default DRAFT |
| `isIncognito` | `Boolean` | `isIncognito` | bool | no | default false |
| `isDistanceHidden` | `Boolean` | `isDistanceHidden` | bool | no | default false |
| `isAgeHidden` | `Boolean` | `isAgeHidden` | bool | no | default false |
| `firstName` | `String?` | `firstName` | string | yes |  |
| `lastName` | `String?` | `lastName` | string | yes |  |
| `genderIdentity` | `String?` | `genderIdentity` | string | yes |  |
| `genderSelfDescription` | `String?` | `genderSelfDescription` | string | yes |  |
| `sexCharacteristics` | `String?` | `sexCharacteristics` | string | yes |  |
| `pronouns` | `String[]` | `pronouns` | array | no | default [] |
| `heightCm` | `Int?` | `heightCm` | int | yes |  |
| `ethnicity` | `String[]` | `ethnicity` | array | no | default [] |
| `sexuality` | `String?` | `sexuality` | string | yes |  |
| `connectionTypes` | `String[]` | `connectionTypes` | array | no | default [] |
| `cannabisVibes` | `String[]` | `cannabisVibes` | array | no | default [] |
| `schoolStartYear` | `Int?` | `schoolStartYear` | int | yes |  |
| `schoolEndYear` | `Int?` | `schoolEndYear` | int | yes |  |
| `educationLevel` | `String?` | `educationLevel` | string | yes |  |
| `workplace` | `String?` | `workplace` | string | yes |  |
| `jobTitle` | `String?` | `jobTitle` | string | yes |  |
| `hometownCity` | `String?` | `hometownCity` | string | yes |  |
| `hometownState` | `String?` | `hometownState` | string | yes |  |
| `hometownCountry` | `String?` | `hometownCountry` | string | yes |  |
| `childrenStatus` | `String?` | `childrenStatus` | string | yes |  |
| `familyPlans` | `String?` | `familyPlans` | string | yes |  |
| `religion` | `String?` | `religion` | string | yes |  |
| `politics` | `String?` | `politics` | string | yes |  |
| `fieldVisibility` | `Json?` | `fieldVisibility` | object|array | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `dating_onboarding` (`DatingOnboarding`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String?` | `userId` | string | yes | unique |
| `accountId` | `String?` | `accountId` | string | yes | unique |
| `currentStep` | `String` | `currentStep` | string | no | default "phone" |
| `answers` | `Json` | `answers` | object|array | no | default "{}" |
| `phoneE164` | `String?` | `phoneE164` | string | yes | unique |
| `phoneVerifiedAt` | `DateTime?` | `phoneVerifiedAt` | date | yes |  |
| `pendingPhone` | `String?` | `pendingPhone` | string | yes |  |
| `otpCodeHash` | `String?` | `otpCodeHash` | string | yes |  |
| `otpExpiresAt` | `DateTime?` | `otpExpiresAt` | date | yes |  |
| `otpSentAt` | `DateTime?` | `otpSentAt` | date | yes |  |
| `otpAttempts` | `Int` | `otpAttempts` | int | no | default 0 |
| `completedAt` | `DateTime?` | `completedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `dating_verification_sessions` (`DatingVerificationSession`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `profileId` | `String` | `profileId` | string | no |  |
| `status` | `DatingLivenessStatus` | `status` | string enum | no | default PENDING |
| `channel` | `DatingLivenessChannel` | `channel` | string enum | no | default DESKTOP |
| `provider` | `String` | `provider` | string | no |  |
| `providerReference` | `String?` | `providerReference` | string | yes |  |
| `challenge` | `String` | `challenge` | string | no |  |
| `selfieObjectKey` | `String?` | `selfieObjectKey` | string | yes | unique |
| `clipObjectKey` | `String?` | `clipObjectKey` | string | yes | unique |
| `failureReason` | `String?` | `failureReason` | string | yes |  |
| `consentedAt` | `DateTime` | `consentedAt` | date | no |  |
| `handoffEmail` | `String?` | `handoffEmail` | string | yes |  |
| `handoffCodeHash` | `String?` | `handoffCodeHash` | string | yes | unique |
| `handoffCodeExpiresAt` | `DateTime?` | `handoffCodeExpiresAt` | date | yes |  |
| `handoffAttempts` | `Int` | `handoffAttempts` | int | no | default 0 |
| `handoffTokenHash` | `String?` | `handoffTokenHash` | string | yes | unique |
| `handoffTokenExpiresAt` | `DateTime?` | `handoffTokenExpiresAt` | date | yes |  |
| `submittedAt` | `DateTime?` | `submittedAt` | date | yes |  |
| `completedAt` | `DateTime?` | `completedAt` | date | yes |  |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `dating_photos` (`DatingPhoto`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `profileId` | `String` | `profileId` | string | no |  |
| `objectKey` | `String` | `objectKey` | string | no | unique |
| `sortOrder` | `Int` | `sortOrder` | int | no | default 0 |
| `isPrimary` | `Boolean` | `isPrimary` | bool | no | default false |
| `caption` | `String?` | `caption` | string | yes |  |
| `moderationStatus` | `PhotoModerationStatus` | `moderationStatus` | string enum | no | default APPROVED |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `dating_preferences` (`DatingPreferences`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `profileId` | `String` | `profileId` | string | no | unique |
| `minAge` | `Int` | `minAge` | int | no | default 18 |
| `maxAge` | `Int` | `maxAge` | int | no | default 99 |
| `ageDealbreaker` | `Boolean` | `ageDealbreaker` | bool | no | default false |
| `maxDistanceMiles` | `Int` | `maxDistanceMiles` | int | no | default 50 |
| `distanceDealbreaker` | `Boolean` | `distanceDealbreaker` | bool | no | default false |
| `targetGenders` | `String[]` | `targetGenders` | array | no |  |
| `genderDealbreaker` | `Boolean` | `genderDealbreaker` | bool | no | default false |
| `cannabisHabitsFilter` | `String[]` | `cannabisHabitsFilter` | array | no | default [] |
| `cannabisHabitsDealbreaker` | `Boolean` | `cannabisHabitsDealbreaker` | bool | no | default false |
| `intentionsFilter` | `String[]` | `intentionsFilter` | array | no | default [] |
| `intentionsDealbreaker` | `Boolean` | `intentionsDealbreaker` | bool | no | default false |
| `verifiedOnly` | `Boolean` | `verifiedOnly` | bool | no | default false |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `dating_likes` (`DatingLike`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `senderProfileId` | `String` | `senderProfileId` | string | no |  |
| `receiverProfileId` | `String` | `receiverProfileId` | string | no |  |
| `isPass` | `Boolean` | `isPass` | bool | no | default false |
| `comment` | `String?` | `comment` | string | yes |  |
| `targetType` | `LikeTargetType` | `targetType` | string enum | no | default PROFILE |
| `targetId` | `String?` | `targetId` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `dating_matches` (`DatingMatch`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `profileLowId` | `String` | `profileLowId` | string | no |  |
| `profileHighId` | `String` | `profileHighId` | string | no |  |
| `originatingLikeId` | `String?` | `originatingLikeId` | string | yes |  |
| `matchedAt` | `DateTime` | `matchedAt` | date | no | default now() |
| `isActive` | `Boolean` | `isActive` | bool | no | default true |
| `unmatchedAt` | `DateTime?` | `unmatchedAt` | date | yes |  |
| `unmatchedById` | `String?` | `unmatchedById` | string | yes |  |
| `unmatchReason` | `String?` | `unmatchReason` | string | yes | text |

## `dating_conversations` (`DatingConversation`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `matchId` | `String` | `matchId` | string | no | unique |
| `lastMessageAt` | `DateTime?` | `lastMessageAt` | date | yes |  |
| `lastMessageSnippet` | `String?` | `lastMessageSnippet` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `dating_messages` (`DatingMessage`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `conversationId` | `String` | `conversationId` | string | no |  |
| `senderProfileId` | `String` | `senderProfileId` | string | no |  |
| `body` | `String?` | `body` | string | yes | text |
| `attachmentKey` | `String?` | `attachmentKey` | string | yes | unique |
| `attachmentKind` | `ChatAttachmentKind?` | `attachmentKind` | string enum | yes |  |
| `attachmentMime` | `String?` | `attachmentMime` | string | yes |  |
| `attachmentBytes` | `Int?` | `attachmentBytes` | int | yes |  |
| `isRead` | `Boolean` | `isRead` | bool | no | default false |
| `readAt` | `DateTime?` | `readAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `dating_blocks` (`DatingBlock`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `blockerProfileId` | `String` | `blockerProfileId` | string | no |  |
| `blockedProfileId` | `String` | `blockedProfileId` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `dating_reports` (`DatingReport`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `reporterProfileId` | `String` | `reporterProfileId` | string | no |  |
| `reportedProfileId` | `String` | `reportedProfileId` | string | no |  |
| `reasonCategory` | `DatingReportCategory` | `reasonCategory` | string enum | no |  |
| `details` | `String?` | `details` | string | yes | text |
| `evidencePhotoKeys` | `String[]` | `evidencePhotoKeys` | array | no | default [] |
| `status` | `DatingReportStatus` | `status` | string enum | no | default PENDING |
| `resolutionNotes` | `String?` | `resolutionNotes` | string | yes | text |
| `reviewedById` | `String?` | `reviewedById` | string | yes |  |
| `reviewedByAccountId` | `String?` | `reviewedByAccountId` | string | yes |  |
| `reviewedAt` | `DateTime?` | `reviewedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `dating_notifications` (`DatingNotification`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `profileId` | `String` | `profileId` | string | no |  |
| `type` | `DatingNotificationType` | `type` | string enum | no |  |
| `title` | `String` | `title` | string | no |  |
| `body` | `String?` | `body` | string | yes | text |
| `relatedEntityId` | `String?` | `relatedEntityId` | string | yes |  |
| `readAt` | `DateTime?` | `readAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_audition_applications` (`PotcastsAuditionApplication`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `applicantId` | `String` | `applicantId` | string | no |  |
| `contestId` | `String` | `contestId` | string | no |  |
| `status` | `PotcastsAuditionStatus` | `status` | string enum | no | default SUBMITTED |
| `statement` | `String` | `statement` | string | no | text |
| `feedback` | `String?` | `feedback` | string | yes | text |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `potcasts_audition_materials` (`PotcastsAuditionMaterial`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `applicationId` | `String` | `applicationId` | string | no |  |
| `objectKey` | `String` | `objectKey` | string | no | unique |
| `contentType` | `String` | `contentType` | string | no |  |
| `byteSize` | `Int?` | `byteSize` | int | yes |  |
| `confirmedAt` | `DateTime?` | `confirmedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_host_eligibilities` (`PotcastsHostEligibility`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String` | `userId` | string | no | unique |
| `applicationId` | `String` | `applicationId` | string | no | unique |
| `grantedAt` | `DateTime` | `grantedAt` | date | no | default now() |

## `potcasts_audition_audits` (`PotcastsAuditionAudit`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `applicationId` | `String` | `applicationId` | string | no |  |
| `actorUserId` | `String` | `actorUserId` | string | no |  |
| `previousStatus` | `PotcastsAuditionStatus` | `previousStatus` | string enum | no |  |
| `newStatus` | `PotcastsAuditionStatus` | `newStatus` | string enum | no |  |
| `action` | `String` | `action` | string | no |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_audition_notices` (`PotcastsAuditionNotice`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String` | `userId` | string | no |  |
| `applicationId` | `String` | `applicationId` | string | no |  |
| `kind` | `String` | `kind` | string | no |  |
| `message` | `String` | `message` | string | no | text |
| `readAt` | `DateTime?` | `readAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_episodes` (`PotcastsEpisode`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `title` | `String` | `title` | string | no |  |
| `description` | `String?` | `description` | string | yes | text |
| `scheduledAt` | `DateTime` | `scheduledAt` | date | no |  |
| `durationMinutes` | `Int` | `durationMinutes` | int | no |  |
| `status` | `PotcastsEpisodeStatus` | `status` | string enum | no | default SCHEDULED |
| `hostUserId` | `String?` | `hostUserId` | string | yes |  |
| `createdById` | `String` | `createdById` | string | no |  |
| `cancelledAt` | `DateTime?` | `cancelledAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `potcasts_episode_audits` (`PotcastsEpisodeAudit`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `actorUserId` | `String` | `actorUserId` | string | no |  |
| `action` | `String` | `action` | string | no |  |
| `previousStatus` | `PotcastsEpisodeStatus` | `previousStatus` | string enum | no |  |
| `newStatus` | `PotcastsEpisodeStatus` | `newStatus` | string enum | no |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `metadata` | `Json?` | `metadata` | object|array | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_episode_notices` (`PotcastsEpisodeNotice`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `userId` | `String` | `userId` | string | no |  |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `kind` | `String` | `kind` | string | no |  |
| `message` | `String` | `message` | string | no | text |
| `readAt` | `DateTime?` | `readAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_guest_identities` (`PotcastsGuestIdentity`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `kind` | `PotcastsGuestKind` | `kind` | string enum | no |  |
| `userId` | `String?` | `userId` | string | yes |  |
| `displayName` | `String` | `displayName` | string | no |  |
| `contactEmail` | `String?` | `contactEmail` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_invitations` (`PotcastsInvitation`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `guestIdentityId` | `String?` | `guestIdentityId` | string | yes | unique |
| `kind` | `PotcastsInvitationKind` | `kind` | string enum | no |  |
| `boundUserId` | `String?` | `boundUserId` | string | yes |  |
| `inviteEmail` | `String?` | `inviteEmail` | string | yes |  |
| `displayName` | `String?` | `displayName` | string | yes |  |
| `tokenHash` | `String` | `tokenHash` | string | no | unique |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `acceptedAt` | `DateTime?` | `acceptedAt` | date | yes |  |
| `revokedAt` | `DateTime?` | `revokedAt` | date | yes |  |
| `rotatedAt` | `DateTime?` | `rotatedAt` | date | yes |  |
| `createdById` | `String` | `createdById` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_join_requests` (`PotcastsJoinRequest`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `guestIdentityId` | `String` | `guestIdentityId` | string | no | unique |
| `invitationId` | `String` | `invitationId` | string | no | unique |
| `status` | `PotcastsJoinStatus` | `status` | string enum | no | default WAITING |
| `approverUserId` | `String?` | `approverUserId` | string | yes |  |
| `approverKind` | `PotcastsApproverKind?` | `approverKind` | string enum | yes |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `decidedAt` | `DateTime?` | `decidedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `potcasts_guest_sessions` (`PotcastsGuestSession`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `guestIdentityId` | `String` | `guestIdentityId` | string | no | unique |
| `tokenHash` | `String` | `tokenHash` | string | no | unique |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_host_identities` (`PotcastsHostIdentity`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `kind` | `PotcastsParticipantKind` | `kind` | string enum | no |  |
| `userId` | `String?` | `userId` | string | yes |  |
| `displayName` | `String` | `displayName` | string | no |  |
| `contactEmail` | `String?` | `contactEmail` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_host_invitations` (`PotcastsHostInvitation`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `hostIdentityId` | `String?` | `hostIdentityId` | string | yes | unique |
| `kind` | `PotcastsInvitationKind` | `kind` | string enum | no |  |
| `boundUserId` | `String?` | `boundUserId` | string | yes |  |
| `inviteEmail` | `String?` | `inviteEmail` | string | yes |  |
| `displayName` | `String?` | `displayName` | string | yes |  |
| `tokenHash` | `String` | `tokenHash` | string | no | unique |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `acceptedAt` | `DateTime?` | `acceptedAt` | date | yes |  |
| `revokedAt` | `DateTime?` | `revokedAt` | date | yes |  |
| `rotatedAt` | `DateTime?` | `rotatedAt` | date | yes |  |
| `createdById` | `String` | `createdById` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_host_join_requests` (`PotcastsHostJoinRequest`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `hostIdentityId` | `String` | `hostIdentityId` | string | no | unique |
| `invitationId` | `String` | `invitationId` | string | no | unique |
| `status` | `PotcastsJoinStatus` | `status` | string enum | no | default WAITING |
| `approverUserId` | `String?` | `approverUserId` | string | yes |  |
| `approverKind` | `PotcastsApproverKind?` | `approverKind` | string enum | yes |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `decidedAt` | `DateTime?` | `decidedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `potcasts_host_sessions` (`PotcastsHostSession`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `hostIdentityId` | `String` | `hostIdentityId` | string | no | unique |
| `tokenHash` | `String` | `tokenHash` | string | no | unique |
| `expiresAt` | `DateTime` | `expiresAt` | date | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_retired_invitation_secrets` (`PotcastsRetiredInvitationSecret`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `seat` | `PotcastsSeat` | `seat` | string enum | no |  |
| `invitationId` | `String` | `invitationId` | string | no |  |
| `tokenHash` | `String` | `tokenHash` | string | no | unique |
| `retiredAt` | `DateTime` | `retiredAt` | date | no | default now() |

## `potcasts_live_sessions` (`PotcastsLiveSession`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no | unique |
| `status` | `PotcastsLiveSessionStatus` | `status` | string enum | no | default PREPARING |
| `livekitRoomName` | `String?` | `livekitRoomName` | string | yes | unique |
| `startedAt` | `DateTime?` | `startedAt` | date | yes |  |
| `endedAt` | `DateTime?` | `endedAt` | date | yes |  |
| `hostEndedAt` | `DateTime?` | `hostEndedAt` | date | yes |  |
| `guestEndedAt` | `DateTime?` | `guestEndedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `potcasts_consents` (`PotcastsConsent`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `sessionId` | `String` | `sessionId` | string | no |  |
| `participantKey` | `String` | `participantKey` | string | no |  |
| `participantKind` | `PotcastsConsentParticipant` | `participantKind` | string enum | no |  |
| `consentVersion` | `String` | `consentVersion` | string | no |  |
| `acceptedAt` | `DateTime` | `acceptedAt` | date | no | default now() |

## `potcasts_delivery_claims` (`PotcastsDeliveryClaim`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `episodeId` | `String` | `episodeId` | string | no |  |
| `seat` | `PotcastsSeat` | `seat` | string enum | no |  |
| `channel` | `String` | `channel` | string | no |  |
| `recipientKey` | `String` | `recipientKey` | string | no |  |
| `kind` | `String` | `kind` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_recordings` (`PotcastsRecording`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `sessionId` | `String` | `sessionId` | string | no | unique |
| `episodeId` | `String` | `episodeId` | string | no | unique |
| `processingStatus` | `PotcastsRecordingProcessingStatus` | `processingStatus` | string enum | no | default PENDING |
| `publication` | `PotcastsReplayPublication` | `publication` | string enum | no | default UNPUBLISHED |
| `egressId` | `String?` | `egressId` | string | yes | unique |
| `objectKey` | `String?` | `objectKey` | string | yes |  |
| `failureReason` | `String?` | `failureReason` | string | yes | text |
| `attemptCount` | `Int` | `attemptCount` | int | no | default 0 |
| `interrupted` | `Boolean` | `interrupted` | bool | no | default false |
| `startedAt` | `DateTime?` | `startedAt` | date | yes |  |
| `completedAt` | `DateTime?` | `completedAt` | date | yes |  |
| `publishedAt` | `DateTime?` | `publishedAt` | date | yes |  |
| `publishedById` | `String?` | `publishedById` | string | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `potcasts_recording_events` (`PotcastsRecordingEvent`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `recordingId` | `String` | `recordingId` | string | no |  |
| `eventId` | `String` | `eventId` | string | no | unique |
| `kind` | `String` | `kind` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `potcasts_broadcasts` (`PotcastsBroadcast`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `sessionId` | `String` | `sessionId` | string | no | unique |
| `episodeId` | `String` | `episodeId` | string | no | unique |
| `status` | `PotcastsBroadcastStatus` | `status` | string enum | no | default PENDING |
| `egressId` | `String?` | `egressId` | string | yes | unique |
| `playlistKey` | `String?` | `playlistKey` | string | yes |  |
| `failureReason` | `String?` | `failureReason` | string | yes | text |
| `attemptCount` | `Int` | `attemptCount` | int | no | default 0 |
| `startedAt` | `DateTime?` | `startedAt` | date | yes |  |
| `endedAt` | `DateTime?` | `endedAt` | date | yes |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `potcasts_broadcast_events` (`PotcastsBroadcastEvent`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `broadcastId` | `String` | `broadcastId` | string | no |  |
| `eventId` | `String` | `eventId` | string | no | unique |
| `kind` | `String` | `kind` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `comedy_categories` (`ComedyCategory`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `name` | `String` | `name` | string | no |  |
| `slug` | `String` | `slug` | string | no | unique |
| `description` | `String?` | `description` | string | yes | text |
| `sortOrder` | `Int` | `sortOrder` | int | no | default 0 |
| `isActive` | `Boolean` | `isActive` | bool | no | default true |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `comedy_contents` (`ComedyContent`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `title` | `String` | `title` | string | no |  |
| `description` | `String` | `description` | string | no | text |
| `categoryId` | `String` | `categoryId` | string | no |  |
| `submitterId` | `String` | `submitterId` | string | no |  |
| `submittedByRole` | `Role` | `submittedByRole` | string enum | no |  |
| `sourceUrl` | `String` | `sourceUrl` | string | no |  |
| `normalizedUrl` | `String` | `normalizedUrl` | string | no |  |
| `platform` | `ComedySourcePlatform` | `platform` | string enum | no |  |
| `externalId` | `String` | `externalId` | string | no |  |
| `embedPath` | `String?` | `embedPath` | string | yes |  |
| `sourceCreatorName` | `String?` | `sourceCreatorName` | string | yes |  |
| `sourceCreatorUrl` | `String?` | `sourceCreatorUrl` | string | yes |  |
| `thumbnailObjectKey` | `String?` | `thumbnailObjectKey` | string | yes |  |
| `status` | `ComedyContentStatus` | `status` | string enum | no | default PENDING_REVIEW |
| `rejectionReason` | `String?` | `rejectionReason` | string | yes | text |
| `reviewedById` | `String?` | `reviewedById` | string | yes |  |
| `reviewedAt` | `DateTime?` | `reviewedAt` | date | yes |  |
| `publishedAt` | `DateTime?` | `publishedAt` | date | yes |  |
| `unpublishedAt` | `DateTime?` | `unpublishedAt` | date | yes |  |
| `isFeatured` | `Boolean` | `isFeatured` | bool | no | default false |
| `featuredAt` | `DateTime?` | `featuredAt` | date | yes |  |
| `likeCount` | `Int` | `likeCount` | int | no | default 0 |
| `deletedAt` | `DateTime?` | `deletedAt` | date | yes |  |
| `deletedById` | `String?` | `deletedById` | string | yes |  |
| `removalReason` | `String?` | `removalReason` | string | yes | text |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |
| `updatedAt` | `DateTime` | `updatedAt` | date | no | set on write |

## `comedy_likes` (`ComedyLike`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `contentId` | `String` | `contentId` | string | no |  |
| `userId` | `String` | `userId` | string | no |  |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## `comedy_moderation_events` (`ComedyModerationEvent`)

| Prisma field | Prisma type | MongoDB field | MongoDB type | Null | Notes |
|---|---|---|---|---|---|
| `id` | `String` | `_id` | string | no | default uuid(); API still returns id |
| `contentId` | `String` | `contentId` | string | no |  |
| `actorId` | `String` | `actorId` | string | no |  |
| `action` | `String` | `action` | string | no |  |
| `previousStatus` | `ComedyContentStatus?` | `previousStatus` | string enum | yes |  |
| `newStatus` | `ComedyContentStatus?` | `newStatus` | string enum | yes |  |
| `reason` | `String?` | `reason` | string | yes | text |
| `createdAt` | `DateTime` | `createdAt` | date | no | default now() |

## Enum values

- `Role`: `ADMIN`, `CREATOR`
- `TesterApplicationStatus`: `PENDING`, `UNDER_REVIEW`, `NEEDS_INFORMATION`, `APPROVED`, `REJECTED`
- `TesterStatus`: `NOT_VERIFIED`, `VERIFIED`, `SUSPENDED`, `REVOKED`
- `AccountStatus`: `ACTIVE`, `BLOCKED`
- `CreatorActivityAction`: `REGISTERED`, `LOGGED_IN`, `SUBMISSION_UPLOADED`, `SUBMISSION_APPROVED`, `SUBMISSION_REJECTED`, `SUBMISSION_FLAGGED`, `SUBMISSION_DELETED`, `BLOCKED`, `UNBLOCKED`, `WARNED`
- `ContestStatus`: `DRAFT`, `SCHEDULED`, `ACTIVE`, `JUDGING`, `COMPLETED`, `ARCHIVED`
- `SubmissionStatus`: `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `FLAGGED`
- `VideoDomain`: `REGULAR`, `PLEDGE`
- `AuditAction`: `APPROVE`, `REJECT`, `FLAG`, `ISSUE_WARNING`, `SUSPEND_CREATOR`, `CORRECT_WINNER`, `RECURRENCE_CREATE`, `RECURRENCE_UPDATE`, `RECURRENCE_PAUSE`, `RECURRENCE_RESUME`
- `FriendshipStatus`: `PENDING`, `ACCEPTED`
- `ChatAttachmentKind`: `IMAGE`, `VIDEO`
- `NotificationType`: `SUBMISSION_PENDING_REVIEW`, `SUBMISSION_APPROVED`, `SUBMISSION_DELETED`
- `ReviewStatus`: `DRAFT`, `SUBMITTED`, `CHANGES_REQUESTED`, `APPROVED`, `PUBLISHED`, `REJECTED`, `DISQUALIFIED`
- `ProductApprovalStatus`: `PENDING`, `APPROVED`, `REJECTED`
- `CategoryProposalStatus`: `PENDING`, `APPROVED`, `REJECTED`
- `ZooteerRoomStatus`: `OPEN`, `CLOSED`
- `ZooteerParticipantStatus`: `ACTIVE`, `LEFT`
- `ZooteerParticipantRole`: `HOST`, `PARTICIPANT`
- `ZooteerRoomEventType`: `ROOM_CREATED`, `ROOM_CLOSED`, `ROOM_ARCHIVED`, `INVITATION_CREATED`, `INVITATION_REVOKED`, `INVITATION_ACCEPTED`, `MEDIA_PROVISIONED`, `PARTICIPANT_DISCONNECTED`, `PARTICIPANT_RECONNECTED`, `PARTICIPANT_GRACE_EXPIRED`
- `ZooteerAuditAction`: `ROOM_CREATE`, `ROOM_CLOSE`, `ROOM_ARCHIVE`, `INVITE_CREATE`, `INVITE_REVOKE`, `INVITE_ACCEPT`, `INVITE_EMAIL`, `MEDIA_TOKEN`, `MEDIA_CLEANUP`, `REPORT_CREATE`, `REPORT_REVIEW`, `REPORT_RESOLVE`
- `ZooteerReportCategory`: `HARASSMENT`, `HATE`, `SEXUAL`, `VIOLENCE`, `SPAM`, `OTHER`
- `ZooteerReportStatus`: `OPEN`, `REVIEWED`, `RESOLVED`
- `DatingGender`: `MAN`, `WOMAN`, `NON_BINARY`, `TRANSGENDER`, `OTHER`
- `DatingIntention`: `LONG_TERM`, `CASUAL`, `PUFF_AND_PASS_FRIEND`, `NEW_FRIENDS`, `NOT_SURE`, `SHORT_TERM`, `OPEN_TO_EXPLORING`
- `CannabisExperienceLevel`: `CANNA_CURIOUS`, `CASUAL_PUFFER`, `CONNOISSEUR`, `BUDTENDER_PRO`, `OCCASIONAL_CONSUMER`, `REGULAR_CONSUMER`
- `DatingLivenessStatus`: `PENDING`, `PROCESSING`, `FULFILLED`, `FAILED`, `EXPIRED`
- `DatingLivenessChannel`: `DESKTOP`, `MOBILE_HANDOFF`
- `DatingProfileStatus`: `DRAFT`, `ACTIVE`, `PAUSED`, `BANNED`
- `DatingVerificationStatus`: `UNVERIFIED`, `PENDING_SELFIE`, `VERIFIED`, `REJECTED`
- `PhotoModerationStatus`: `PENDING`, `APPROVED`, `FLAGGED`, `REJECTED`
- `LikeTargetType`: `PROFILE`, `PHOTO`, `PROMPT`
- `DatingReportCategory`: `UNDERAGE`, `HARASSMENT`, `SOLICITATION_OR_DRUG_DEALING`, `INAPPROPRIATE_CONTENT`, `FAKE_PROFILE`, `SPAM`, `OTHER`
- `DatingReportStatus`: `PENDING`, `INVESTIGATING`, `RESOLVED`, `DISMISSED`
- `DatingNotificationType`: `NEW_MATCH`, `NEW_LIKE`, `NEW_MESSAGE`, `VERIFICATION_APPROVED`, `VERIFICATION_REJECTED`, `SYSTEM_NOTICE`
- `DatingAccountRole`: `MEMBER`, `STAFF`
- `DatingAccountStatus`: `ACTIVE`, `SUSPENDED`
- `PotcastsAuditionStatus`: `SUBMITTED`, `NEEDS_INFORMATION`, `APPROVED`, `REJECTED`
- `PotcastsEpisodeStatus`: `SCHEDULED`, `CANCELLED`
- `PotcastsGuestKind`: `REGISTERED`, `EXTERNAL`
- `PotcastsInvitationKind`: `LINK`, `ADMIN_ASSIGNMENT`
- `PotcastsJoinStatus`: `WAITING`, `APPROVED`, `REJECTED`
- `PotcastsApproverKind`: `HOST`, `ADMIN`
- `PotcastsSeat`: `HOST`, `GUEST`
- `PotcastsParticipantKind`: `REGISTERED`, `EXTERNAL`
- `PotcastsLiveSessionStatus`: `PREPARING`, `READY`, `LIVE`, `ENDED`, `INTERRUPTED`
- `PotcastsConsentParticipant`: `HOST`, `REGISTERED_GUEST`, `EXTERNAL_GUEST`
- `PotcastsRecordingProcessingStatus`: `PENDING`, `STARTING`, `RECORDING`, `STOPPING`, `COMPLETE`, `FAILED`, `ABORTED`
- `PotcastsReplayPublication`: `UNPUBLISHED`, `PUBLIC`, `RESTRICTED`
- `PotcastsBroadcastStatus`: `PENDING`, `STARTING`, `LIVE`, `STOPPING`, `ENDED`, `FAILED`, `INTERRUPTED`
- `ComedySourcePlatform`: `YOUTUBE`, `INSTAGRAM`, `TIKTOK`
- `ComedyContentStatus`: `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `PUBLISHED`, `UNPUBLISHED`

## Referential actions

MongoDB will not cascade. Each current `onDelete: Cascade | SetNull | Restrict` stays a repository responsibility. Restrict rejects the delete while children exist. SetNull clears the FK field. Cascade deletes or soft-deletes children in the same transaction, matching current product behavior.

## Verification still required

Neon catalog audit must confirm live columns, defaults, and partial indexes before ETL. This mapping is from `schema.prisma` plus migration SQL in the repo.
