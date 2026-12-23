# MongoDB Schema Design

Status: Phase 4 draft. `ripskis_staging` and 75 collections exist. Non-unique `idx_*` indexes exist. Unique, partial unique, and collation indexes are created by `scripts/mongodb-migration/01_create_indexes.ts` once `MONGODB_URI` is available.
Cluster: Atlas project `Ripskis`, cluster `Cluster0` (M0, MongoDB 8.0.40, AWS `AP_SOUTH_1`, 3-node replica set, state IDLE).
Rename: Atlas MCP cannot rename an existing cluster. Keep `Cluster0` for staging. Production target name: `ripskis-production`.

## Databases

| Use | Database |
|---|---|
| Staging / migration verification | `ripskis_staging` |
| Production target | `ripskis_production` |

`ripskis_production` must not be created on the M0 staging cluster.

## Document conventions

- Collection names: existing `@@map` values, 75 collections.
- Field names: Prisma camelCase.
- `_id`: existing UUID string, except `ripskis_counter._id = "singleton"` and `chat_reads._id = "<friendshipId>:<userId>"`.
- Relations stay referenced. Do not embed unbounded arrays.
- Bounded JSON already stored as JSON stays embedded.
- Media stays in S3. Documents store object keys only.

## Collections

### `users`

Prisma model: `User`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `email` | `String` | `string` | unique |
| `passwordHash` | `String` | `string` |  |
| `name` | `String` | `string` |  |
| `role` | `Role` | `string enum` | default CREATOR |
| `accountStatus` | `AccountStatus` | `string enum` | default ACTIVE |
| `testerStatus` | `TesterStatus` | `string enum` | default NOT_VERIFIED |
| `reviewApprovalEnabled` | `Boolean` | `bool` | default false |
| `testerBio` | `String?` | `string` | text |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |
| `emailVerifiedAt` | `DateTime?` | `date` |  |
| `avatarObjectKey` | `String?` | `string` |  |
| `pledgeIntroSeenAt` | `DateTime?` | `date` |  |
| `pledgeIntroVersion` | `String?` | `string` |  |

Indexes:
- `uidx_users_email` unique on `email`
- `idx_users_role_accountStatus` index on (`role`, `accountStatus`)
- `idx_users_role_createdAt` index on (`role`, `createdAt`)
- `idx_users_testerStatus` index on (`testerStatus`)
- `idx_users_reviewApprovalEnabled` index on (`reviewApprovalEnabled`)

### `categories`

Prisma model: `Category`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `name` | `String` | `string` |  |
| `slug` | `String` | `string` | unique |
| `description` | `String?` | `string` |  |
| `isActive` | `Boolean` | `bool` | default true |
| `updatedAt` | `DateTime` | `date` | set on write |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_categories_slug` unique on `slug`

### `contests`

Prisma model: `Contest`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `categoryId` | `String?` | `string` |  |
| `title` | `String` | `string` |  |
| `description` | `String` | `string` | text |
| `tagline` | `String?` | `string` |  |
| `bannerUrl` | `String?` | `string` |  |
| `bannerObjectKey` | `String?` | `string` |  |
| `thumbnailUrl` | `String?` | `string` |  |
| `status` | `ContestStatus` | `string enum` | default DRAFT |
| `timezone` | `String` | `string` | default "Asia/Kolkata" |
| `startDate` | `DateTime` | `date` |  |
| `endDate` | `DateTime` | `date` |  |
| `votingClosesAt` | `DateTime?` | `date` |  |
| `seriesSlug` | `String?` | `string` |  |
| `cycleMonth` | `String?` | `string` |  |
| `isRecurringMonthly` | `Boolean` | `bool` | default false |
| `minOverallVoters` | `Int` | `int` | default 10 |
| `minCategoryVoters` | `Int` | `int` | default 5 |
| `configFrozenAt` | `DateTime?` | `date` |  |
| `isWinnersFinalized` | `Boolean` | `bool` | default false |
| `winnersFinalizedAt` | `DateTime?` | `date` |  |
| `winnersData` | `Json?` | `object|array` |  |
| `scoringCategories` | `Json?` | `object|array` |  |
| `combinedScoreEnabled` | `Boolean` | `bool` | default false |
| `winnerCount` | `Int?` | `int` |  |
| `maxVideoSizeMb` | `Int?` | `int` |  |
| `maxVideoDurationSeconds` | `Int?` | `int` |  |
| `allowedVideoFormats` | `Json?` | `object|array` |  |
| `rankingNeedsReview` | `Boolean` | `bool` | default false |
| `prizeSummary` | `String?` | `string` |  |
| `rules` | `Json?` | `object|array` |  |
| `autoAdvanceDelayMs` | `Int` | `int` | default 1800 |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_contests_seriesSlug_cycleMonth` unique on (`seriesSlug`, `cycleMonth`); partial where nullable members are present
- `idx_contests_seriesSlug_status` index on (`seriesSlug`, `status`)
- `idx_contests_status` index on (`status`)

### `submissions`

Prisma model: `Submission`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `domain` | `VideoDomain` | `string enum` | default REGULAR |
| `contestId` | `String` | `string` |  |
| `creatorId` | `String` | `string` |  |
| `title` | `String` | `string` |  |
| `description` | `String?` | `string` | text |
| `videoUrl` | `String` | `string` |  |
| `objectKey` | `String` | `string` | unique |
| `thumbnailUrl` | `String?` | `string` |  |
| `durationSeconds` | `Int` | `int` |  |
| `status` | `SubmissionStatus` | `string enum` | default PENDING_REVIEW |
| `rejectionReason` | `String?` | `string` | text |
| `moderatedById` | `String?` | `string` |  |
| `moderatedAt` | `DateTime?` | `date` |  |
| `tags` | `String[]` | `array` |  |
| `communityScore` | `Float` | `double` | default 0 |
| `totalVotes` | `Int` | `int` | default 0 |
| `deletedAt` | `DateTime?` | `date` |  |
| `deletedById` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |
| `categoryId` | `String?` | `string` |  |
| `otherCategoryLabel` | `String?` | `string` |  |

Indexes:
- `uidx_submissions_objectKey` unique on `objectKey`
- `idx_submissions_contestId_status` index on (`contestId`, `status`)
- `idx_submissions_categoryId` index on (`categoryId`)
- `idx_submissions_creatorId` index on (`creatorId`)
- `idx_submissions_domain_status` index on (`domain`, `status`)
- `idx_submissions_domain_createdAt` index on (`domain`, `createdAt`)

### `audit_logs`

Prisma model: `AuditLog`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `submissionId` | `String?` | `string` |  |
| `actorId` | `String` | `string` |  |
| `action` | `AuditAction` | `string enum` |  |
| `reason` | `String?` | `string` | text |
| `metadata` | `Json?` | `object|array` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_audit_logs_actorId` index on (`actorId`)
- `idx_audit_logs_submissionId` index on (`submissionId`)

### `ratings`

Prisma model: `Rating`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `submissionId` | `String` | `string` |  |
| `userId` | `String?` | `string` |  |
| `guestVoterId` | `String?` | `string` |  |
| `voterFingerprint` | `String?` | `string` |  |
| `voterIpHash` | `String?` | `string` |  |
| `rating` | `Int` | `int` |  |
| `categoryScores` | `Json?` | `object|array` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_ratings_submissionId_userId` unique on (`submissionId`, `userId`); partial where nullable members are present
- `uidx_ratings_submissionId_guestVoterId` unique on (`submissionId`, `guestVoterId`); partial where nullable members are present
- `idx_ratings_submissionId` index on (`submissionId`)
- `idx_ratings_voterIpHash_submissionId` index on (`voterIpHash`, `submissionId`)
- `idx_ratings_voterFingerprint_submissionId` index on (`voterFingerprint`, `submissionId`)

### `comments`

Prisma model: `Comment`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `submissionId` | `String` | `string` |  |
| `authorId` | `String` | `string` |  |
| `body` | `String` | `string` | text |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_comments_submissionId_createdAt` index on (`submissionId`, `createdAt`)

### `creator_warnings`

Prisma model: `CreatorWarning`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `creatorId` | `String` | `string` |  |
| `issuedById` | `String` | `string` |  |
| `reason` | `String` | `string` | text |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_creator_warnings_creatorId_createdAt` index on (`creatorId`, `createdAt`)

### `creator_activity_logs`

Prisma model: `CreatorActivityLog`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `creatorId` | `String` | `string` |  |
| `action` | `CreatorActivityAction` | `string enum` |  |
| `description` | `String?` | `string` | text |
| `metadata` | `Json?` | `object|array` |  |
| `relatedSubmissionId` | `String?` | `string` |  |
| `relatedContestId` | `String?` | `string` |  |
| `performedByUserId` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_creator_activity_logs_creatorId_createdAt` index on (`creatorId`, `createdAt`)
- `idx_creator_activity_logs_relatedContestId` index on (`relatedContestId`)
- `idx_creator_activity_logs_relatedSubmissionId` index on (`relatedSubmissionId`)

### `friendships`

Prisma model: `Friendship`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userLowId` | `String` | `string` |  |
| `userHighId` | `String` | `string` |  |
| `requesterId` | `String` | `string` |  |
| `status` | `FriendshipStatus` | `string enum` | default PENDING |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_friendships_userLowId_userHighId` unique on (`userLowId`, `userHighId`)
- `idx_friendships_userLowId_status` index on (`userLowId`, `status`)
- `idx_friendships_userHighId_status` index on (`userHighId`, `status`)

### `chat_messages`

Prisma model: `ChatMessage`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `friendshipId` | `String` | `string` |  |
| `senderId` | `String` | `string` |  |
| `body` | `String?` | `string` | text |
| `attachmentKey` | `String?` | `string` | unique |
| `attachmentKind` | `ChatAttachmentKind?` | `string enum` |  |
| `attachmentMime` | `String?` | `string` |  |
| `attachmentBytes` | `Int?` | `int` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_chat_messages_attachmentKey` unique on `attachmentKey`; partialFilterExpression: `{ attachmentKey: { $type: "string" } }`
- `idx_chat_messages_friendshipId_createdAt` index on (`friendshipId`, `createdAt`)

### `chat_reads`

Prisma model: `ChatRead`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `friendshipId` | `String` | `string` |  |
| `userId` | `String` | `string` |  |
| `lastReadAt` | `DateTime` | `date` | default now() |
| `_id` | composite PK | string | `friendshipId:userId` |

Indexes:

### `notifications`

Prisma model: `Notification`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String` | `string` |  |
| `type` | `NotificationType` | `string enum` |  |
| `title` | `String` | `string` |  |
| `body` | `String?` | `string` | text |
| `submissionId` | `String?` | `string` |  |
| `readAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_notifications_userId_type_submissionId` unique on (`userId`, `type`, `submissionId`); partial where nullable members are present
- `idx_notifications_userId_readAt` index on (`userId`, `readAt`)
- `idx_notifications_userId_createdAt` index on (`userId`, `createdAt`)

### `ripskis_counter`

Prisma model: `RipskisCounter`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default "singleton"; API still returns id |
| `startingEstimate` | `String` | `string` |  |
| `remainderMicros` | `Int` | `int` | default 0 |
| `anchorAt` | `DateTime` | `date` |  |
| `paused` | `Boolean` | `bool` | default false |
| `frozenHits` | `String?` | `string` |  |
| `baseRatePerSecond` | `Float` | `double` |  |
| `estimatedUsers` | `String` | `string` | default "256000000" |
| `averageUsesPerUserPerDay` | `Float` | `double` | default 3.2 |
| `manualRatePerSecond` | `Float?` | `double` |  |
| `useAssumptions` | `Boolean` | `bool` | default false |
| `weekdayMultipliers` | `Json` | `object|array` |  |
| `fridayBoost` | `Float` | `double` |  |
| `weekendBoost` | `Float` | `double` |  |
| `april20Multiplier` | `Float` | `double` |  |
| `specialMonth` | `Int` | `int` | default 4 |
| `specialDay` | `Int` | `int` | default 20 |
| `specialMode` | `String` | `string` | default "override" |
| `specialDates` | `Json` | `object|array` | default "[]" |
| `pendingConfig` | `Json?` | `object|array` |  |
| `enabled` | `Boolean` | `bool` | default true |
| `timezone` | `String` | `string` |  |
| `provisional` | `Boolean` | `bool` | default true |
| `title` | `String` | `string` |  |
| `subtitle` | `String` | `string` |  |
| `updatedAt` | `DateTime` | `date` | set on write |
| `updatedById` | `String?` | `string` |  |

Indexes:

### `ripskis_counter_audits`

Prisma model: `RipskisCounterAudit`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `actorId` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `before` | `Json` | `object|array` |  |
| `after` | `Json` | `object|array` |  |

Indexes:
- `idx_ripskis_counter_audits_createdAt` index on (`createdAt`)

### `product_types`

Prisma model: `ProductType`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `name` | `String` | `string` |  |
| `slug` | `String` | `string` | unique |
| `isActive` | `Boolean` | `bool` | default true |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_product_types_slug` unique on `slug`

### `products`

Prisma model: `Product`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `name` | `String` | `string` |  |
| `brandName` | `String` | `string` |  |
| `productTypeId` | `String` | `string` |  |
| `description` | `String?` | `string` | text |
| `imageUrl` | `String?` | `string` |  |
| `imageObjectKey` | `String?` | `string` |  |
| `strain` | `String?` | `string` |  |
| `batchNumber` | `String?` | `string` |  |
| `reportedThcPercent` | `Float?` | `double` |  |
| `reportedCbdPercent` | `Float?` | `double` |  |
| `isActive` | `Boolean` | `bool` | default true |
| `approvalStatus` | `ProductApprovalStatus` | `string enum` | default APPROVED |
| `submittedById` | `String?` | `string` |  |
| `rejectionReason` | `String?` | `string` | text |
| `reviewedById` | `String?` | `string` |  |
| `reviewedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_products_brandName_name_productTypeId` unique on (`brandName`, `name`, `productTypeId`)
- `idx_products_productTypeId` index on (`productTypeId`)
- `idx_products_approvalStatus_isActive` index on (`approvalStatus`, `isActive`)
- `idx_products_brandName` index on (`brandName`)
- `idx_products_name` index on (`name`)

### `review_categories`

Prisma model: `ReviewCategory`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `name` | `String` | `string` |  |
| `slug` | `String` | `string` | unique |
| `description` | `String?` | `string` | text |
| `defaultWeight` | `Float` | `double` | default 1.0 |
| `sortOrder` | `Int` | `int` | default 0 |
| `isActive` | `Boolean` | `bool` | default true |
| `mergedIntoId` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_review_categories_slug` unique on `slug`
- `idx_review_categories_isActive` index on (`isActive`)
- `idx_review_categories_sortOrder` index on (`sortOrder`)

### `review_category_proposals`

Prisma model: `ReviewCategoryProposal`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `name` | `String` | `string` |  |
| `description` | `String` | `string` | text |
| `status` | `CategoryProposalStatus` | `string enum` | default PENDING |
| `proposerId` | `String` | `string` |  |
| `reviewedById` | `String?` | `string` |  |
| `reviewReason` | `String?` | `string` | text |
| `reviewedAt` | `DateTime?` | `date` |  |
| `approvedCategoryId` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `idx_review_category_proposals_status` index on (`status`)
- `idx_review_category_proposals_proposerId` index on (`proposerId`)

### `product_reviews`

Prisma model: `ProductReview`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `productId` | `String` | `string` |  |
| `testerId` | `String` | `string` |  |
| `status` | `ReviewStatus` | `string enum` | default DRAFT |
| `dispensaryName` | `String?` | `string` |  |
| `dispensaryAddress` | `String?` | `string` |  |
| `city` | `String?` | `string` |  |
| `state` | `String?` | `string` |  |
| `country` | `String?` | `string` | default "USA" |
| `videoUrl` | `String` | `string` |  |
| `videoObjectKey` | `String` | `string` | unique |
| `thumbnailUrl` | `String?` | `string` |  |
| `durationSeconds` | `Int` | `int` |  |
| `overallScore` | `Float` | `double` | default 0 |
| `weightsSnapshot` | `Json` | `object|array` |  |
| `reviewNotes` | `String?` | `string` | text |
| `changeRequestNotes` | `String?` | `string` | text |
| `rejectionReason` | `String?` | `string` | text |
| `createdByAdminId` | `String?` | `string` |  |
| `approvedById` | `String?` | `string` |  |
| `approvedAt` | `DateTime?` | `date` |  |
| `publishedAt` | `DateTime?` | `date` |  |
| `publishedRevisionId` | `String?` | `string` |  |
| `deletedAt` | `DateTime?` | `date` |  |
| `deletedById` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_product_reviews_videoObjectKey` unique on `videoObjectKey`
- `idx_product_reviews_productId_status` index on (`productId`, `status`)
- `idx_product_reviews_testerId_status` index on (`testerId`, `status`)
- `idx_product_reviews_status_publishedAt` index on (`status`, `publishedAt`)
- `idx_product_reviews_status_overallScore` index on (`status`, `overallScore`)
- `idx_product_reviews_createdByAdminId` index on (`createdByAdminId`)

### `review_category_scores`

Prisma model: `ReviewCategoryScore`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `reviewId` | `String` | `string` |  |
| `categoryId` | `String` | `string` |  |
| `score` | `Int` | `int` |  |
| `weightApplied` | `Float` | `double` |  |

Indexes:
- `uidx_review_category_scores_reviewId_categoryId` unique on (`reviewId`, `categoryId`)
- `idx_review_category_scores_reviewId` index on (`reviewId`)
- `idx_review_category_scores_categoryId` index on (`categoryId`)

### `review_revisions`

Prisma model: `ReviewRevision`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `reviewId` | `String` | `string` |  |
| `version` | `Int` | `int` |  |
| `productId` | `String` | `string` |  |
| `overallScore` | `Float` | `double` |  |
| `scoresSnapshot` | `Json` | `object|array` |  |
| `weightsSnapshot` | `Json` | `object|array` |  |
| `productSnapshot` | `Json` | `object|array` |  |
| `videoObjectKey` | `String` | `string` |  |
| `videoUrl` | `String` | `string` |  |
| `thumbnailUrl` | `String?` | `string` |  |
| `durationSeconds` | `Int` | `int` |  |
| `reviewNotes` | `String?` | `string` | text |
| `changeRequestNotes` | `String?` | `string` | text |
| `dispensaryName` | `String?` | `string` |  |
| `dispensaryAddress` | `String?` | `string` |  |
| `city` | `String?` | `string` |  |
| `state` | `String?` | `string` |  |
| `country` | `String?` | `string` | default "USA" |
| `changedById` | `String` | `string` |  |
| `changeReason` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_review_revisions_reviewId_version` unique on (`reviewId`, `version`)
- `idx_review_revisions_reviewId` index on (`reviewId`)

### `tester_applications`

Prisma model: `TesterApplication`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String` | `string` |  |
| `status` | `TesterApplicationStatus` | `string enum` | default PENDING |
| `fullName` | `String` | `string` |  |
| `email` | `String` | `string` |  |
| `phoneNumber` | `String?` | `string` |  |
| `avatarUrl` | `String?` | `string` |  |
| `city` | `String?` | `string` |  |
| `state` | `String?` | `string` |  |
| `country` | `String?` | `string` | default "USA" |
| `bio` | `String?` | `string` | text |
| `experienceYears` | `Int?` | `int` |  |
| `preferredProductTypes` | `String[]` | `array` | default [] |
| `languages` | `String[]` | `array` | default [] |
| `credentials` | `String?` | `string` | text |
| `sampleReviewUrl` | `String?` | `string` |  |
| `portfolioUrls` | `String[]` | `array` | default [] |
| `applicantNotes` | `String?` | `string` | text |
| `informationRequestedNotes` | `String?` | `string` | text |
| `informationResponseNotes` | `String?` | `string` | text |
| `rejectionReason` | `String?` | `string` | text |
| `reviewedById` | `String?` | `string` |  |
| `reviewedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `idx_tester_applications_userId_status` index on (`userId`, `status`)
- `idx_tester_applications_status_createdAt` index on (`status`, `createdAt`)

### `tester_audit_logs`

Prisma model: `TesterAuditLog`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `actorId` | `String` | `string` |  |
| `targetUserId` | `String` | `string` |  |
| `applicationId` | `String?` | `string` |  |
| `action` | `String` | `string` |  |
| `reason` | `String?` | `string` | text |
| `metadata` | `Json?` | `object|array` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_tester_audit_logs_targetUserId` index on (`targetUserId`)
- `idx_tester_audit_logs_applicationId` index on (`applicationId`)
- `idx_tester_audit_logs_actorId` index on (`actorId`)
- `idx_tester_audit_logs_createdAt` index on (`createdAt`)

### `toke_audit_logs`

Prisma model: `TokeAuditLog`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `actorId` | `String` | `string` |  |
| `entityType` | `String` | `string` |  |
| `entityId` | `String` | `string` |  |
| `action` | `String` | `string` |  |
| `reason` | `String?` | `string` | text |
| `details` | `Json?` | `object|array` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_toke_audit_logs_entityType_entityId` index on (`entityType`, `entityId`)
- `idx_toke_audit_logs_actorId` index on (`actorId`)
- `idx_toke_audit_logs_action` index on (`action`)
- `idx_toke_audit_logs_createdAt` index on (`createdAt`)

### `password_reset_tokens`

Prisma model: `PasswordResetToken`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String` | `string` |  |
| `tokenHash` | `String` | `string` | unique |
| `expiresAt` | `DateTime` | `date` |  |
| `usedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_password_reset_tokens_tokenHash` unique on `tokenHash`
- `idx_password_reset_tokens_tokenHash` index on (`tokenHash`)
- `idx_password_reset_tokens_userId` index on (`userId`)

### `email_verification_tokens`

Prisma model: `EmailVerificationToken`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String` | `string` |  |
| `tokenHash` | `String` | `string` | unique |
| `expiresAt` | `DateTime` | `date` |  |
| `usedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_email_verification_tokens_tokenHash` unique on `tokenHash`
- `idx_email_verification_tokens_tokenHash` index on (`tokenHash`)
- `idx_email_verification_tokens_userId` index on (`userId`)

### `zooteer_rooms`

Prisma model: `ZooteerRoom`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `code` | `String` | `string` | unique |
| `name` | `String` | `string` |  |
| `description` | `String?` | `string` | text |
| `status` | `ZooteerRoomStatus` | `string enum` | default OPEN |
| `hostId` | `String` | `string` |  |
| `createdById` | `String` | `string` |  |
| `maxParticipants` | `Int` | `int` | default 20 |
| `idleTimeoutSeconds` | `Int` | `int` | default 3600 |
| `closedAt` | `DateTime?` | `date` |  |
| `closedById` | `String?` | `string` |  |
| `deletedAt` | `DateTime?` | `date` |  |
| `deletedById` | `String?` | `string` |  |
| `livekitRoomName` | `String?` | `string` | unique |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_zooteer_rooms_code` unique on `code`
- `uidx_zooteer_rooms_livekitRoomName` unique on `livekitRoomName`; partialFilterExpression: `{ livekitRoomName: { $type: "string" } }`
- `idx_zooteer_rooms_deletedAt_status_createdAt` index on (`deletedAt`, `status`, `createdAt`)
- `idx_zooteer_rooms_createdById` index on (`createdById`)
- `idx_zooteer_rooms_hostId` index on (`hostId`)

### `zooteer_participants`

Prisma model: `ZooteerParticipant`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `roomId` | `String` | `string` |  |
| `userId` | `String` | `string` |  |
| `status` | `ZooteerParticipantStatus` | `string enum` | default ACTIVE |
| `participantRole` | `ZooteerParticipantRole` | `string enum` |  |
| `firstJoinedAt` | `DateTime` | `date` |  |
| `lastJoinedAt` | `DateTime` | `date` |  |
| `leftAt` | `DateTime?` | `date` |  |
| `disconnectedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_zooteer_participants_roomId_userId` unique on (`roomId`, `userId`)
- `idx_zooteer_participants_roomId_status` index on (`roomId`, `status`)
- `idx_zooteer_participants_userId` index on (`userId`)

### `zooteer_room_events`

Prisma model: `ZooteerRoomEvent`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `roomId` | `String` | `string` |  |
| `actorUserId` | `String` | `string` |  |
| `type` | `ZooteerRoomEventType` | `string enum` |  |
| `payload` | `Json?` | `object|array` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_zooteer_room_events_roomId_createdAt` index on (`roomId`, `createdAt`)

### `zooteer_audit_logs`

Prisma model: `ZooteerAuditLog`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `roomId` | `String` | `string` |  |
| `actorUserId` | `String` | `string` |  |
| `action` | `ZooteerAuditAction` | `string enum` |  |
| `reason` | `String?` | `string` | text |
| `metadata` | `Json?` | `object|array` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_zooteer_audit_logs_roomId_createdAt` index on (`roomId`, `createdAt`)
- `idx_zooteer_audit_logs_actorUserId_createdAt` index on (`actorUserId`, `createdAt`)

### `zooteer_invitations`

Prisma model: `ZooteerInvitation`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `roomId` | `String` | `string` |  |
| `inviteeUserId` | `String` | `string` |  |
| `tokenHash` | `String` | `string` | unique |
| `expiresAt` | `DateTime` | `date` |  |
| `acceptedAt` | `DateTime?` | `date` |  |
| `revokedAt` | `DateTime?` | `date` |  |
| `createdById` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_zooteer_invitations_tokenHash` unique on `tokenHash`
- `idx_zooteer_invitations_roomId_createdAt` index on (`roomId`, `createdAt`)
- `idx_zooteer_invitations_inviteeUserId_expiresAt` index on (`inviteeUserId`, `expiresAt`)

### `zooteer_abuse_reports`

Prisma model: `ZooteerAbuseReport`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `roomId` | `String` | `string` |  |
| `reporterId` | `String` | `string` |  |
| `reportedUserId` | `String` | `string` |  |
| `category` | `ZooteerReportCategory` | `string enum` |  |
| `description` | `String?` | `string` | text |
| `status` | `ZooteerReportStatus` | `string enum` | default OPEN |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |
| `reviewedAt` | `DateTime?` | `date` |  |
| `reviewedById` | `String?` | `string` |  |

Indexes:
- `idx_zooteer_abuse_reports_roomId_createdAt` index on (`roomId`, `createdAt`)
- `idx_zooteer_abuse_reports_status_createdAt` index on (`status`, `createdAt`)

### `dating_accounts`

Prisma model: `DatingAccount`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `email` | `String` | `string` | unique |
| `passwordHash` | `String` | `string` |  |
| `role` | `DatingAccountRole` | `string enum` | default MEMBER |
| `status` | `DatingAccountStatus` | `string enum` | default ACTIVE |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_dating_accounts_email` unique on `email`

### `dating_sessions`

Prisma model: `DatingSession`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | API still returns id |
| `accountId` | `String` | `string` |  |
| `expiresAt` | `DateTime` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_dating_sessions_accountId` index on (`accountId`)

### `dating_profiles`

Prisma model: `DatingProfile`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String?` | `string` | unique |
| `accountId` | `String?` | `string` | unique |
| `displayName` | `String` | `string` |  |
| `birthDate` | `DateTime?` | `date` |  |
| `statedAge` | `Int?` | `int` |  |
| `gender` | `DatingGender` | `string enum` |  |
| `interestedIn` | `String[]` | `array` |  |
| `bio` | `String?` | `string` | text |
| `datingIntention` | `DatingIntention` | `string enum` | default NOT_SURE |
| `consumptionHabits` | `String[]` | `array` |  |
| `favoriteStrains` | `String[]` | `array` |  |
| `cannabisExperienceLevel` | `CannabisExperienceLevel` | `string enum` | default CASUAL_PUFFER |
| `favoriteMethods` | `String[]` | `array` |  |
| `lifestyleInterests` | `String[]` | `array` |  |
| `city` | `String` | `string` |  |
| `state` | `String` | `string` |  |
| `country` | `String` | `string` | default "USA" |
| `latitudeFuzzy` | `Float?` | `double` |  |
| `longitudeFuzzy` | `Float?` | `double` |  |
| `voiceIntroObjectKey` | `String?` | `string` | unique |
| `voiceIntroDurationSeconds` | `Int?` | `int` |  |
| `vibeAnswers` | `Json?` | `object|array` |  |
| `profilePrompts` | `Json?` | `object|array` |  |
| `verificationStatus` | `DatingVerificationStatus` | `string enum` | default UNVERIFIED |
| `verificationPhotoKey` | `String?` | `string` |  |
| `status` | `DatingProfileStatus` | `string enum` | default DRAFT |
| `isIncognito` | `Boolean` | `bool` | default false |
| `isDistanceHidden` | `Boolean` | `bool` | default false |
| `isAgeHidden` | `Boolean` | `bool` | default false |
| `firstName` | `String?` | `string` |  |
| `lastName` | `String?` | `string` |  |
| `genderIdentity` | `String?` | `string` |  |
| `genderSelfDescription` | `String?` | `string` |  |
| `sexCharacteristics` | `String?` | `string` |  |
| `pronouns` | `String[]` | `array` | default [] |
| `heightCm` | `Int?` | `int` |  |
| `ethnicity` | `String[]` | `array` | default [] |
| `sexuality` | `String?` | `string` |  |
| `connectionTypes` | `String[]` | `array` | default [] |
| `cannabisVibes` | `String[]` | `array` | default [] |
| `schoolStartYear` | `Int?` | `int` |  |
| `schoolEndYear` | `Int?` | `int` |  |
| `educationLevel` | `String?` | `string` |  |
| `workplace` | `String?` | `string` |  |
| `jobTitle` | `String?` | `string` |  |
| `hometownCity` | `String?` | `string` |  |
| `hometownState` | `String?` | `string` |  |
| `hometownCountry` | `String?` | `string` |  |
| `childrenStatus` | `String?` | `string` |  |
| `familyPlans` | `String?` | `string` |  |
| `religion` | `String?` | `string` |  |
| `politics` | `String?` | `string` |  |
| `fieldVisibility` | `Json?` | `object|array` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_dating_profiles_userId` unique on `userId`; partialFilterExpression: `{ userId: { $type: "string" } }`
- `uidx_dating_profiles_accountId` unique on `accountId`; partialFilterExpression: `{ accountId: { $type: "string" } }`
- `uidx_dating_profiles_voiceIntroObjectKey` unique on `voiceIntroObjectKey`; partialFilterExpression: `{ voiceIntroObjectKey: { $type: "string" } }`
- `idx_dating_profiles_status_gender` index on (`status`, `gender`)
- `idx_dating_profiles_status_city_state` index on (`status`, `city`, `state`)
- `idx_dating_profiles_status_createdAt` index on (`status`, `createdAt`)
- `idx_dating_profiles_status_latitudeFuzzy` index on (`status`, `latitudeFuzzy`)
- `idx_dating_profiles_status_longitudeFuzzy` index on (`status`, `longitudeFuzzy`)
- `idx_dating_profiles_userId` index on (`userId`)

### `dating_onboarding`

Prisma model: `DatingOnboarding`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String?` | `string` | unique |
| `accountId` | `String?` | `string` | unique |
| `currentStep` | `String` | `string` | default "phone" |
| `answers` | `Json` | `object|array` | default "{}" |
| `phoneE164` | `String?` | `string` | unique |
| `phoneVerifiedAt` | `DateTime?` | `date` |  |
| `pendingPhone` | `String?` | `string` |  |
| `otpCodeHash` | `String?` | `string` |  |
| `otpExpiresAt` | `DateTime?` | `date` |  |
| `otpSentAt` | `DateTime?` | `date` |  |
| `otpAttempts` | `Int` | `int` | default 0 |
| `completedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_dating_onboarding_userId` unique on `userId`; partialFilterExpression: `{ userId: { $type: "string" } }`
- `uidx_dating_onboarding_accountId` unique on `accountId`; partialFilterExpression: `{ accountId: { $type: "string" } }`
- `uidx_dating_onboarding_phoneE164` unique on `phoneE164`; partialFilterExpression: `{ phoneE164: { $type: "string" } }`

### `dating_verification_sessions`

Prisma model: `DatingVerificationSession`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `profileId` | `String` | `string` |  |
| `status` | `DatingLivenessStatus` | `string enum` | default PENDING |
| `channel` | `DatingLivenessChannel` | `string enum` | default DESKTOP |
| `provider` | `String` | `string` |  |
| `providerReference` | `String?` | `string` |  |
| `challenge` | `String` | `string` |  |
| `selfieObjectKey` | `String?` | `string` | unique |
| `clipObjectKey` | `String?` | `string` | unique |
| `failureReason` | `String?` | `string` |  |
| `consentedAt` | `DateTime` | `date` |  |
| `handoffEmail` | `String?` | `string` |  |
| `handoffCodeHash` | `String?` | `string` | unique |
| `handoffCodeExpiresAt` | `DateTime?` | `date` |  |
| `handoffAttempts` | `Int` | `int` | default 0 |
| `handoffTokenHash` | `String?` | `string` | unique |
| `handoffTokenExpiresAt` | `DateTime?` | `date` |  |
| `submittedAt` | `DateTime?` | `date` |  |
| `completedAt` | `DateTime?` | `date` |  |
| `expiresAt` | `DateTime` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_dating_verification_sessions_selfieObjectKey` unique on `selfieObjectKey`; partialFilterExpression: `{ selfieObjectKey: { $type: "string" } }`
- `uidx_dating_verification_sessions_clipObjectKey` unique on `clipObjectKey`; partialFilterExpression: `{ clipObjectKey: { $type: "string" } }`
- `uidx_dating_verification_sessions_handoffCodeHash` unique on `handoffCodeHash`; partialFilterExpression: `{ handoffCodeHash: { $type: "string" } }`
- `uidx_dating_verification_sessions_handoffTokenHash` unique on `handoffTokenHash`; partialFilterExpression: `{ handoffTokenHash: { $type: "string" } }`
- `idx_dating_verification_sessions_profileId_createdAt` index on (`profileId`, `createdAt`)
- `idx_dating_verification_sessions_status_submittedAt` index on (`status`, `submittedAt`)

### `dating_photos`

Prisma model: `DatingPhoto`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `profileId` | `String` | `string` |  |
| `objectKey` | `String` | `string` | unique |
| `sortOrder` | `Int` | `int` | default 0 |
| `isPrimary` | `Boolean` | `bool` | default false |
| `caption` | `String?` | `string` |  |
| `moderationStatus` | `PhotoModerationStatus` | `string enum` | default APPROVED |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_dating_photos_objectKey` unique on `objectKey`
- `idx_dating_photos_profileId_sortOrder` index on (`profileId`, `sortOrder`)
- `idx_dating_photos_profileId_isPrimary` index on (`profileId`, `isPrimary`)

### `dating_preferences`

Prisma model: `DatingPreferences`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `profileId` | `String` | `string` | unique |
| `minAge` | `Int` | `int` | default 18 |
| `maxAge` | `Int` | `int` | default 99 |
| `ageDealbreaker` | `Boolean` | `bool` | default false |
| `maxDistanceMiles` | `Int` | `int` | default 50 |
| `distanceDealbreaker` | `Boolean` | `bool` | default false |
| `targetGenders` | `String[]` | `array` |  |
| `genderDealbreaker` | `Boolean` | `bool` | default false |
| `cannabisHabitsFilter` | `String[]` | `array` | default [] |
| `cannabisHabitsDealbreaker` | `Boolean` | `bool` | default false |
| `intentionsFilter` | `String[]` | `array` | default [] |
| `intentionsDealbreaker` | `Boolean` | `bool` | default false |
| `verifiedOnly` | `Boolean` | `bool` | default false |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_dating_preferences_profileId` unique on `profileId`

### `dating_likes`

Prisma model: `DatingLike`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `senderProfileId` | `String` | `string` |  |
| `receiverProfileId` | `String` | `string` |  |
| `isPass` | `Boolean` | `bool` | default false |
| `comment` | `String?` | `string` |  |
| `targetType` | `LikeTargetType` | `string enum` | default PROFILE |
| `targetId` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_dating_likes_senderProfileId_receiverProfileId` unique on (`senderProfileId`, `receiverProfileId`)
- `idx_dating_likes_receiverProfileId_isPass_createdAt` index on (`receiverProfileId`, `isPass`, `createdAt`)
- `idx_dating_likes_senderProfileId_isPass_createdAt` index on (`senderProfileId`, `isPass`, `createdAt`)

### `dating_matches`

Prisma model: `DatingMatch`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `profileLowId` | `String` | `string` |  |
| `profileHighId` | `String` | `string` |  |
| `originatingLikeId` | `String?` | `string` |  |
| `matchedAt` | `DateTime` | `date` | default now() |
| `isActive` | `Boolean` | `bool` | default true |
| `unmatchedAt` | `DateTime?` | `date` |  |
| `unmatchedById` | `String?` | `string` |  |
| `unmatchReason` | `String?` | `string` | text |

Indexes:
- `uidx_dating_matches_profileLowId_profileHighId` unique on (`profileLowId`, `profileHighId`)
- `idx_dating_matches_profileLowId_isActive` index on (`profileLowId`, `isActive`)
- `idx_dating_matches_profileHighId_isActive` index on (`profileHighId`, `isActive`)

### `dating_conversations`

Prisma model: `DatingConversation`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `matchId` | `String` | `string` | unique |
| `lastMessageAt` | `DateTime?` | `date` |  |
| `lastMessageSnippet` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_dating_conversations_matchId` unique on `matchId`
- `idx_dating_conversations_lastMessageAt` index on (`lastMessageAt`)

### `dating_messages`

Prisma model: `DatingMessage`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `conversationId` | `String` | `string` |  |
| `senderProfileId` | `String` | `string` |  |
| `body` | `String?` | `string` | text |
| `attachmentKey` | `String?` | `string` | unique |
| `attachmentKind` | `ChatAttachmentKind?` | `string enum` |  |
| `attachmentMime` | `String?` | `string` |  |
| `attachmentBytes` | `Int?` | `int` |  |
| `isRead` | `Boolean` | `bool` | default false |
| `readAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_dating_messages_attachmentKey` unique on `attachmentKey`; partialFilterExpression: `{ attachmentKey: { $type: "string" } }`
- `idx_dating_messages_conversationId_createdAt` index on (`conversationId`, `createdAt`)

### `dating_blocks`

Prisma model: `DatingBlock`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `blockerProfileId` | `String` | `string` |  |
| `blockedProfileId` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_dating_blocks_blockerProfileId_blockedProfileId` unique on (`blockerProfileId`, `blockedProfileId`)
- `idx_dating_blocks_blockerProfileId` index on (`blockerProfileId`)
- `idx_dating_blocks_blockedProfileId` index on (`blockedProfileId`)

### `dating_reports`

Prisma model: `DatingReport`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `reporterProfileId` | `String` | `string` |  |
| `reportedProfileId` | `String` | `string` |  |
| `reasonCategory` | `DatingReportCategory` | `string enum` |  |
| `details` | `String?` | `string` | text |
| `evidencePhotoKeys` | `String[]` | `array` | default [] |
| `status` | `DatingReportStatus` | `string enum` | default PENDING |
| `resolutionNotes` | `String?` | `string` | text |
| `reviewedById` | `String?` | `string` |  |
| `reviewedByAccountId` | `String?` | `string` |  |
| `reviewedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `idx_dating_reports_status_createdAt` index on (`status`, `createdAt`)
- `idx_dating_reports_reportedProfileId` index on (`reportedProfileId`)

### `dating_notifications`

Prisma model: `DatingNotification`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `profileId` | `String` | `string` |  |
| `type` | `DatingNotificationType` | `string enum` |  |
| `title` | `String` | `string` |  |
| `body` | `String?` | `string` | text |
| `relatedEntityId` | `String?` | `string` |  |
| `readAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_dating_notifications_profileId_readAt` index on (`profileId`, `readAt`)
- `idx_dating_notifications_profileId_createdAt` index on (`profileId`, `createdAt`)

### `potcasts_audition_applications`

Prisma model: `PotcastsAuditionApplication`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `applicantId` | `String` | `string` |  |
| `contestId` | `String` | `string` |  |
| `status` | `PotcastsAuditionStatus` | `string enum` | default SUBMITTED |
| `statement` | `String` | `string` | text |
| `feedback` | `String?` | `string` | text |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_potcasts_audition_applications_applicantId_contestId` unique on (`applicantId`, `contestId`)
- `idx_potcasts_audition_applications_status_createdAt` index on (`status`, `createdAt`)
- `idx_potcasts_audition_applications_applicantId_createdAt` index on (`applicantId`, `createdAt`)

### `potcasts_audition_materials`

Prisma model: `PotcastsAuditionMaterial`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `applicationId` | `String` | `string` |  |
| `objectKey` | `String` | `string` | unique |
| `contentType` | `String` | `string` |  |
| `byteSize` | `Int?` | `int` |  |
| `confirmedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_audition_materials_objectKey` unique on `objectKey`
- `idx_potcasts_audition_materials_applicationId_createdAt` index on (`applicationId`, `createdAt`)

### `potcasts_host_eligibilities`

Prisma model: `PotcastsHostEligibility`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String` | `string` | unique |
| `applicationId` | `String` | `string` | unique |
| `grantedAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_host_eligibilities_userId` unique on `userId`
- `uidx_potcasts_host_eligibilities_applicationId` unique on `applicationId`

### `potcasts_audition_audits`

Prisma model: `PotcastsAuditionAudit`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `applicationId` | `String` | `string` |  |
| `actorUserId` | `String` | `string` |  |
| `previousStatus` | `PotcastsAuditionStatus` | `string enum` |  |
| `newStatus` | `PotcastsAuditionStatus` | `string enum` |  |
| `action` | `String` | `string` |  |
| `reason` | `String?` | `string` | text |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_potcasts_audition_audits_applicationId_createdAt` index on (`applicationId`, `createdAt`)
- `idx_potcasts_audition_audits_actorUserId_createdAt` index on (`actorUserId`, `createdAt`)

### `potcasts_audition_notices`

Prisma model: `PotcastsAuditionNotice`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String` | `string` |  |
| `applicationId` | `String` | `string` |  |
| `kind` | `String` | `string` |  |
| `message` | `String` | `string` | text |
| `readAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_potcasts_audition_notices_userId_createdAt` index on (`userId`, `createdAt`)

### `potcasts_episodes`

Prisma model: `PotcastsEpisode`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `title` | `String` | `string` |  |
| `description` | `String?` | `string` | text |
| `scheduledAt` | `DateTime` | `date` |  |
| `durationMinutes` | `Int` | `int` |  |
| `status` | `PotcastsEpisodeStatus` | `string enum` | default SCHEDULED |
| `hostUserId` | `String?` | `string` |  |
| `createdById` | `String` | `string` |  |
| `cancelledAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `idx_potcasts_episodes_status_scheduledAt` index on (`status`, `scheduledAt`)
- `idx_potcasts_episodes_hostUserId` index on (`hostUserId`)

### `potcasts_episode_audits`

Prisma model: `PotcastsEpisodeAudit`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` |  |
| `actorUserId` | `String` | `string` |  |
| `action` | `String` | `string` |  |
| `previousStatus` | `PotcastsEpisodeStatus` | `string enum` |  |
| `newStatus` | `PotcastsEpisodeStatus` | `string enum` |  |
| `reason` | `String?` | `string` | text |
| `metadata` | `Json?` | `object|array` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_potcasts_episode_audits_episodeId_createdAt` index on (`episodeId`, `createdAt`)
- `idx_potcasts_episode_audits_actorUserId_createdAt` index on (`actorUserId`, `createdAt`)

### `potcasts_episode_notices`

Prisma model: `PotcastsEpisodeNotice`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `userId` | `String` | `string` |  |
| `episodeId` | `String` | `string` |  |
| `kind` | `String` | `string` |  |
| `message` | `String` | `string` | text |
| `readAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_potcasts_episode_notices_userId_createdAt` index on (`userId`, `createdAt`)

### `potcasts_guest_identities`

Prisma model: `PotcastsGuestIdentity`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` |  |
| `kind` | `PotcastsGuestKind` | `string enum` |  |
| `userId` | `String?` | `string` |  |
| `displayName` | `String` | `string` |  |
| `contactEmail` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_potcasts_guest_identities_episodeId_createdAt` index on (`episodeId`, `createdAt`)

### `potcasts_invitations`

Prisma model: `PotcastsInvitation`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` |  |
| `guestIdentityId` | `String?` | `string` | unique |
| `kind` | `PotcastsInvitationKind` | `string enum` |  |
| `boundUserId` | `String?` | `string` |  |
| `inviteEmail` | `String?` | `string` |  |
| `displayName` | `String?` | `string` |  |
| `tokenHash` | `String` | `string` | unique |
| `expiresAt` | `DateTime` | `date` |  |
| `acceptedAt` | `DateTime?` | `date` |  |
| `revokedAt` | `DateTime?` | `date` |  |
| `rotatedAt` | `DateTime?` | `date` |  |
| `createdById` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_invitations_guestIdentityId` unique on `guestIdentityId`; partialFilterExpression: `{ guestIdentityId: { $type: "string" } }`
- `uidx_potcasts_invitations_tokenHash` unique on `tokenHash`
- `idx_potcasts_invitations_episodeId_createdAt` index on (`episodeId`, `createdAt`)

### `potcasts_join_requests`

Prisma model: `PotcastsJoinRequest`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` |  |
| `guestIdentityId` | `String` | `string` | unique |
| `invitationId` | `String` | `string` | unique |
| `status` | `PotcastsJoinStatus` | `string enum` | default WAITING |
| `approverUserId` | `String?` | `string` |  |
| `approverKind` | `PotcastsApproverKind?` | `string enum` |  |
| `reason` | `String?` | `string` | text |
| `decidedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_potcasts_join_requests_guestIdentityId` unique on `guestIdentityId`
- `uidx_potcasts_join_requests_invitationId` unique on `invitationId`
- `idx_potcasts_join_requests_episodeId_status` index on (`episodeId`, `status`)

### `potcasts_guest_sessions`

Prisma model: `PotcastsGuestSession`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `guestIdentityId` | `String` | `string` | unique |
| `tokenHash` | `String` | `string` | unique |
| `expiresAt` | `DateTime` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_guest_sessions_guestIdentityId` unique on `guestIdentityId`
- `uidx_potcasts_guest_sessions_tokenHash` unique on `tokenHash`

### `potcasts_host_identities`

Prisma model: `PotcastsHostIdentity`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` |  |
| `kind` | `PotcastsParticipantKind` | `string enum` |  |
| `userId` | `String?` | `string` |  |
| `displayName` | `String` | `string` |  |
| `contactEmail` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_potcasts_host_identities_episodeId_createdAt` index on (`episodeId`, `createdAt`)

### `potcasts_host_invitations`

Prisma model: `PotcastsHostInvitation`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` |  |
| `hostIdentityId` | `String?` | `string` | unique |
| `kind` | `PotcastsInvitationKind` | `string enum` |  |
| `boundUserId` | `String?` | `string` |  |
| `inviteEmail` | `String?` | `string` |  |
| `displayName` | `String?` | `string` |  |
| `tokenHash` | `String` | `string` | unique |
| `expiresAt` | `DateTime` | `date` |  |
| `acceptedAt` | `DateTime?` | `date` |  |
| `revokedAt` | `DateTime?` | `date` |  |
| `rotatedAt` | `DateTime?` | `date` |  |
| `createdById` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_host_invitations_hostIdentityId` unique on `hostIdentityId`; partialFilterExpression: `{ hostIdentityId: { $type: "string" } }`
- `uidx_potcasts_host_invitations_tokenHash` unique on `tokenHash`
- `idx_potcasts_host_invitations_episodeId_createdAt` index on (`episodeId`, `createdAt`)

### `potcasts_host_join_requests`

Prisma model: `PotcastsHostJoinRequest`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` |  |
| `hostIdentityId` | `String` | `string` | unique |
| `invitationId` | `String` | `string` | unique |
| `status` | `PotcastsJoinStatus` | `string enum` | default WAITING |
| `approverUserId` | `String?` | `string` |  |
| `approverKind` | `PotcastsApproverKind?` | `string enum` |  |
| `reason` | `String?` | `string` | text |
| `decidedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_potcasts_host_join_requests_hostIdentityId` unique on `hostIdentityId`
- `uidx_potcasts_host_join_requests_invitationId` unique on `invitationId`
- `idx_potcasts_host_join_requests_episodeId_status` index on (`episodeId`, `status`)

### `potcasts_host_sessions`

Prisma model: `PotcastsHostSession`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `hostIdentityId` | `String` | `string` | unique |
| `tokenHash` | `String` | `string` | unique |
| `expiresAt` | `DateTime` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_host_sessions_hostIdentityId` unique on `hostIdentityId`
- `uidx_potcasts_host_sessions_tokenHash` unique on `tokenHash`

### `potcasts_retired_invitation_secrets`

Prisma model: `PotcastsRetiredInvitationSecret`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `seat` | `PotcastsSeat` | `string enum` |  |
| `invitationId` | `String` | `string` |  |
| `tokenHash` | `String` | `string` | unique |
| `retiredAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_retired_invitation_secrets_tokenHash` unique on `tokenHash`
- `idx_potcasts_retired_invitation_secrets_invitationId_retiredAt` index on (`invitationId`, `retiredAt`)

### `potcasts_live_sessions`

Prisma model: `PotcastsLiveSession`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` | unique |
| `status` | `PotcastsLiveSessionStatus` | `string enum` | default PREPARING |
| `livekitRoomName` | `String?` | `string` | unique |
| `startedAt` | `DateTime?` | `date` |  |
| `endedAt` | `DateTime?` | `date` |  |
| `hostEndedAt` | `DateTime?` | `date` |  |
| `guestEndedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_potcasts_live_sessions_episodeId` unique on `episodeId`
- `uidx_potcasts_live_sessions_livekitRoomName` unique on `livekitRoomName`; partialFilterExpression: `{ livekitRoomName: { $type: "string" } }`
- `idx_potcasts_live_sessions_status_createdAt` index on (`status`, `createdAt`)

### `potcasts_consents`

Prisma model: `PotcastsConsent`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `sessionId` | `String` | `string` |  |
| `participantKey` | `String` | `string` |  |
| `participantKind` | `PotcastsConsentParticipant` | `string enum` |  |
| `consentVersion` | `String` | `string` |  |
| `acceptedAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_consents_sessionId_participantKey_consentVersion` unique on (`sessionId`, `participantKey`, `consentVersion`)
- `idx_potcasts_consents_sessionId_consentVersion` index on (`sessionId`, `consentVersion`)

### `potcasts_delivery_claims`

Prisma model: `PotcastsDeliveryClaim`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `episodeId` | `String` | `string` |  |
| `seat` | `PotcastsSeat` | `string enum` |  |
| `channel` | `String` | `string` |  |
| `recipientKey` | `String` | `string` |  |
| `kind` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_delivery_claims_episodeId_seat_channel_recipientKey_kind` unique on (`episodeId`, `seat`, `channel`, `recipientKey`, `kind`)
- `idx_potcasts_delivery_claims_episodeId` index on (`episodeId`)

### `potcasts_recordings`

Prisma model: `PotcastsRecording`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `sessionId` | `String` | `string` | unique |
| `episodeId` | `String` | `string` | unique |
| `processingStatus` | `PotcastsRecordingProcessingStatus` | `string enum` | default PENDING |
| `publication` | `PotcastsReplayPublication` | `string enum` | default UNPUBLISHED |
| `egressId` | `String?` | `string` | unique |
| `objectKey` | `String?` | `string` |  |
| `failureReason` | `String?` | `string` | text |
| `attemptCount` | `Int` | `int` | default 0 |
| `interrupted` | `Boolean` | `bool` | default false |
| `startedAt` | `DateTime?` | `date` |  |
| `completedAt` | `DateTime?` | `date` |  |
| `publishedAt` | `DateTime?` | `date` |  |
| `publishedById` | `String?` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_potcasts_recordings_sessionId` unique on `sessionId`
- `uidx_potcasts_recordings_episodeId` unique on `episodeId`
- `uidx_potcasts_recordings_egressId` unique on `egressId`; partialFilterExpression: `{ egressId: { $type: "string" } }`
- `idx_potcasts_recordings_processingStatus_createdAt` index on (`processingStatus`, `createdAt`)

### `potcasts_recording_events`

Prisma model: `PotcastsRecordingEvent`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `recordingId` | `String` | `string` |  |
| `eventId` | `String` | `string` | unique |
| `kind` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_recording_events_eventId` unique on `eventId`
- `idx_potcasts_recording_events_recordingId_createdAt` index on (`recordingId`, `createdAt`)

### `potcasts_broadcasts`

Prisma model: `PotcastsBroadcast`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `sessionId` | `String` | `string` | unique |
| `episodeId` | `String` | `string` | unique |
| `status` | `PotcastsBroadcastStatus` | `string enum` | default PENDING |
| `egressId` | `String?` | `string` | unique |
| `playlistKey` | `String?` | `string` |  |
| `failureReason` | `String?` | `string` | text |
| `attemptCount` | `Int` | `int` | default 0 |
| `startedAt` | `DateTime?` | `date` |  |
| `endedAt` | `DateTime?` | `date` |  |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_potcasts_broadcasts_sessionId` unique on `sessionId`
- `uidx_potcasts_broadcasts_episodeId` unique on `episodeId`
- `uidx_potcasts_broadcasts_egressId` unique on `egressId`; partialFilterExpression: `{ egressId: { $type: "string" } }`
- `idx_potcasts_broadcasts_status_createdAt` index on (`status`, `createdAt`)

### `potcasts_broadcast_events`

Prisma model: `PotcastsBroadcastEvent`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `broadcastId` | `String` | `string` |  |
| `eventId` | `String` | `string` | unique |
| `kind` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_potcasts_broadcast_events_eventId` unique on `eventId`
- `idx_potcasts_broadcast_events_broadcastId_createdAt` index on (`broadcastId`, `createdAt`)

### `comedy_categories`

Prisma model: `ComedyCategory`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `name` | `String` | `string` |  |
| `slug` | `String` | `string` | unique |
| `description` | `String?` | `string` | text |
| `sortOrder` | `Int` | `int` | default 0 |
| `isActive` | `Boolean` | `bool` | default true |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `uidx_comedy_categories_slug` unique on `slug`
- `idx_comedy_categories_isActive_sortOrder` index on (`isActive`, `sortOrder`)

### `comedy_contents`

Prisma model: `ComedyContent`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `title` | `String` | `string` |  |
| `description` | `String` | `string` | text |
| `categoryId` | `String` | `string` |  |
| `submitterId` | `String` | `string` |  |
| `submittedByRole` | `Role` | `string enum` |  |
| `sourceUrl` | `String` | `string` |  |
| `normalizedUrl` | `String` | `string` |  |
| `platform` | `ComedySourcePlatform` | `string enum` |  |
| `externalId` | `String` | `string` |  |
| `embedPath` | `String?` | `string` |  |
| `sourceCreatorName` | `String?` | `string` |  |
| `sourceCreatorUrl` | `String?` | `string` |  |
| `thumbnailObjectKey` | `String?` | `string` |  |
| `status` | `ComedyContentStatus` | `string enum` | default PENDING_REVIEW |
| `rejectionReason` | `String?` | `string` | text |
| `reviewedById` | `String?` | `string` |  |
| `reviewedAt` | `DateTime?` | `date` |  |
| `publishedAt` | `DateTime?` | `date` |  |
| `unpublishedAt` | `DateTime?` | `date` |  |
| `isFeatured` | `Boolean` | `bool` | default false |
| `featuredAt` | `DateTime?` | `date` |  |
| `likeCount` | `Int` | `int` | default 0 |
| `deletedAt` | `DateTime?` | `date` |  |
| `deletedById` | `String?` | `string` |  |
| `removalReason` | `String?` | `string` | text |
| `createdAt` | `DateTime` | `date` | default now() |
| `updatedAt` | `DateTime` | `date` | set on write |

Indexes:
- `idx_comedy_contents_status_publishedAt` index on (`status`, `publishedAt`)
- `idx_comedy_contents_submitterId_createdAt` index on (`submitterId`, `createdAt`)
- `idx_comedy_contents_categoryId_status` index on (`categoryId`, `status`)
- `idx_comedy_contents_isFeatured_featuredAt` index on (`isFeatured`, `featuredAt`)
- `idx_comedy_contents_likeCount` index on (`likeCount`)
- `idx_comedy_contents_platform_externalId` index on (`platform`, `externalId`)
- `idx_comedy_contents_normalizedUrl` index on (`normalizedUrl`)

### `comedy_likes`

Prisma model: `ComedyLike`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `contentId` | `String` | `string` |  |
| `userId` | `String` | `string` |  |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `uidx_comedy_likes_contentId_userId` unique on (`contentId`, `userId`)
- `idx_comedy_likes_contentId_createdAt` index on (`contentId`, `createdAt`)
- `idx_comedy_likes_userId_createdAt` index on (`userId`, `createdAt`)

### `comedy_moderation_events`

Prisma model: `ComedyModerationEvent`.

| Field | Prisma | MongoDB | Notes |
|---|---|---|---|
| `_id` / `id` in API | `String` | `string` | default uuid(); API still returns id |
| `contentId` | `String` | `string` |  |
| `actorId` | `String` | `string` |  |
| `action` | `String` | `string` |  |
| `previousStatus` | `ComedyContentStatus?` | `string enum` |  |
| `newStatus` | `ComedyContentStatus?` | `string enum` |  |
| `reason` | `String?` | `string` | text |
| `createdAt` | `DateTime` | `date` | default now() |

Indexes:
- `idx_comedy_moderation_events_contentId_createdAt` index on (`contentId`, `createdAt`)
- `idx_comedy_moderation_events_actorId_createdAt` index on (`actorId`, `createdAt`)

## Partial unique indexes missing from schema.prisma

| Name | Collection | Keys | partialFilterExpression |
|---|---|---|---|
| `uidx_contests_seriesSlug_template` | `contests` | `seriesSlug` | `{ cycleMonth: null, seriesSlug: { $type: "string" } }` |
| `uidx_comedy_contents_normalizedUrl_active` | `comedy_contents` | `normalizedUrl` | `{ deletedAt: null }` |
| `uidx_dating_photos_profileId_primary` | `dating_photos` | `profileId` | `{ isPrimary: true }` |
| `uidx_potcasts_guest_identities_episodeId_userId` | `potcasts_guest_identities` | `episodeId, userId` | `{ userId: { $type: "string" } }` |
| `uidx_potcasts_join_requests_episodeId_active_guest` | `potcasts_join_requests` | `episodeId` | `{ status: { $in: ["WAITING","APPROVED"] } }` |
| `uidx_potcasts_host_identities_episodeId_userId` | `potcasts_host_identities` | `episodeId, userId` | `{ userId: { $type: "string" } }` |
| `uidx_potcasts_host_invitations_episodeId_open` | `potcasts_host_invitations` | `episodeId` | `{ acceptedAt: null, revokedAt: null }` |
| `uidx_potcasts_host_join_requests_episodeId_active_host` | `potcasts_host_join_requests` | `episodeId` | `{ status: { $in: ["WAITING","APPROVED"] } }` |

Zooteer invitation comments mention a partial unique for one usable invitation per room and user. Confirm the exact SQL in the Neon catalog audit before creating that index.

## CHECK replacements

| Constraint | Replacement |
|---|---|
| `friendships_ordered_pair_check` | reject unless `userLowId < userHighId` |
| `friendships_requester_member_check` | reject unless requester is low or high |
| `chat_messages_body_check` | body null or length <= 2000 |
| `chat_messages_content_check` | non-empty body or attachmentKey |
| `chat_messages_attachment_check` | all attachment fields null, or all present within size cap |
| `zooteer_rooms_max_participants_range` | 2..20 |
| `zooteer_rooms_idle_timeout_range` | 60..86400 |
| dating match/like/block/report no-self and canonical order | repository guards |
| `chk_dating_min_age_18` / distance bounds / height / adult | repository guards |
| dating message content and body length | same as chat |
| comedy `likeCount >= 0` | reject negative; `$inc` only with a floor check |
| Hippie Mates profile/onboarding XOR `userId`/`accountId` | exactly one owner id |

## Trigger replacements

| SQL object | Replacement |
|---|---|
| `chat_participant_guard` | chat repository transaction: friendship ACCEPTED and sender is a member |
| `enforce_dating_photo_limit` | count photos in the same transaction; reject at 6 |
| `dating_message_participant_guard` | sender is match participant and match `isActive` |
| POTCasts host-seat functions/triggers | invitation/join/session repository transactions |

## Lock replacements

| Current SQL | MongoDB |
|---|---|
| `FOR UPDATE` | replica-set transaction + unique indexes + `findOneAndUpdate` |
| `pg_advisory_xact_lock` on submission create | transaction plus a uniqueness/lock document; confirm exact rule in Neon audit |
| Counter updates | `findOneAndUpdate` on `_id: "singleton"` |

## Case-insensitive search

Collation `{ locale: "en", strength: 2 }` applies to equality and prefix lookups.

`contains` / substring filters cannot use that collation as a replacement for Postgres `ILIKE '%term%'`. Flagged contains queries:

- pledge video title/creator name/email
- comedy public and moderation title
- user/admin creator name/email
- toke audit action/reason/entityId/actor
- tester application name/email/city/state
- review category name/description/slug contains
- product review brand/city/state/dispensary/notes/product/tester
- product catalog name/brand/strain
- friendship name
- category name/description

Equality insensitive filters can use the collation: category name, review category name, product brand+name, potcasts invitation email, submission category name.

## Validation

Use collection `$jsonSchema` for required scalars, enum strings, and `_id` type string. Keep cross-field CHECKs in application code.

## Out of scope for this draft

Live row counts, applied-migration drift, and exact live trigger SQL remain blocked on Neon quota.
