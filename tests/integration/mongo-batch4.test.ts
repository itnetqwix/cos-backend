import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  AccountStatus,
  ComedyContentStatus,
  DatingGender,
  DatingIntention,
  DatingProfileStatus,
  NotificationType,
  PotcastsEpisodeStatus,
  Role,
  TesterStatus,
  ZooteerRoomStatus,
} from '@prisma/client';
import { connectMongo, getMongoDb, closeMongo } from '../../src/config/mongodb.js';
import { ChatRepository } from '../../src/repositories/chat.repository.js';
import { ComedyLikeRepository } from '../../src/repositories/comedy-like.repository.js';
import { ComedySubmissionRepository } from '../../src/repositories/comedy-submission.repository.js';
import { DatingAccountRepository } from '../../src/repositories/dating-account.repository.js';
import { DatingDiscoveryRepository } from '../../src/repositories/dating-match.repository.js';
import { DatingPhotoRepository } from '../../src/repositories/dating-photo.repository.js';
import { DatingProfileRepository } from '../../src/repositories/dating-profile.repository.js';
import { FriendshipRepository } from '../../src/repositories/friendship.repository.js';
import { NotificationRepository } from '../../src/repositories/notification.repository.js';
import { PotcastsEpisodeRepository } from '../../src/repositories/potcasts-episode.repository.js';
import { PotcastsGuestRepository } from '../../src/repositories/potcasts-guest.repository.js';
import { PotcastsInvitationRepository } from '../../src/repositories/potcasts-invitation.repository.js';
import { ProductCatalogRepository } from '../../src/repositories/product-catalog.repository.js';
import { ProductReviewRepository } from '../../src/repositories/product-review.repository.js';
import { zooteerDb } from '../../src/repositories/zooteer-db.js';
import { DatingAuthService } from '../../src/services/dating-auth.service.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../src/utils/response.js';
import type { MongoDoc } from '../../src/utils/mongo-doc.js';

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Phase 6 Batch 4 against ripskis_staging', { concurrency: false }, () => {
  const suffix = uniqueSuffix();
  const marker = `batch4-${suffix}`;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await connectMongo();
  });

  after(async () => {
    const db = await getMongoDb();
    const collections = [
      'users',
      'friendships',
      'chat_messages',
      'chat_reads',
      'notifications',
      'product_types',
      'products',
      'product_reviews',
      'review_category_scores',
      'review_revisions',
      'zooteer_rooms',
      'zooteer_participants',
      'zooteer_room_events',
      'zooteer_audit_logs',
      'zooteer_invitations',
      'potcasts_episodes',
      'potcasts_episode_audits',
      'potcasts_invitations',
      'potcasts_host_invitations',
      'potcasts_join_requests',
      'potcasts_host_join_requests',
      'potcasts_guest_identities',
      'potcasts_host_identities',
      'potcasts_guest_sessions',
      'potcasts_host_sessions',
      'comedy_categories',
      'comedy_contents',
      'comedy_likes',
      'comedy_moderation_events',
      'dating_accounts',
      'dating_sessions',
      'dating_profiles',
      'dating_preferences',
      'dating_photos',
    ];
    for (const name of collections) {
      await db.collection(name).deleteMany({
        $or: [
          { email: { $regex: `^${marker}` } },
          { name: { $regex: marker } },
          { title: { $regex: marker } },
          { slug: { $regex: marker } },
          { displayName: { $regex: marker } },
          { brandName: { $regex: marker } },
          { code: { $regex: marker } },
          { objectKey: { $regex: marker } },
          { videoObjectKey: { $regex: marker } },
          { normalizedUrl: { $regex: marker } },
        ],
      });
    }
    await closeMongo();
  });

  async function seedUser(label: string) {
    const id = randomUUID();
    await (await getMongoDb()).collection<MongoDoc>('users').insertOne({
      _id: id,
      email: `${marker}-${label}@example.com`,
      name: `${marker}-${label}`,
      passwordHash: 'x',
      role: Role.CREATOR,
      accountStatus: AccountStatus.ACTIVE,
      testerStatus: TesterStatus.VERIFIED,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return id;
  }

  it('rejects a One Toke review when the product is missing', async () => {
    const testerId = await seedUser('tester');
    await assert.rejects(
      () =>
        ProductReviewRepository.createDraft({
          productId: randomUUID(),
          testerId,
          videoUrl: 'https://example.com/v.mp4',
          videoObjectKey: `reviews/${testerId}/${randomUUID()}.mp4`,
          durationSeconds: 12,
        }),
      NotFoundError,
    );
  });

  it('creates a catalog product and draft review with float scores preserved', async () => {
    const testerId = await seedUser('reviewer');
    const typeId = randomUUID();
    await (await getMongoDb()).collection<MongoDoc>('product_types').insertOne({
      _id: typeId,
      name: marker,
      slug: marker,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const product = await ProductCatalogRepository.createProduct({
      name: `${marker}-flower`,
      brandName: marker,
      productTypeId: typeId,
      reportedThcPercent: 21.5,
      reportedCbdPercent: 0.4,
    });
    assert.equal(product?.reportedThcPercent, 21.5);
    const review = await ProductReviewRepository.createDraft({
      productId: product!.id,
      testerId,
      videoUrl: 'https://example.com/v.mp4',
      videoObjectKey: `reviews/${testerId}/${randomUUID()}.mp4`,
      durationSeconds: 15,
    });
    assert.equal(review.productId, product!.id);
    assert.equal(review.overallScore, 0);
  });

  it('blocks chat writes from non-participants', async () => {
    const low = await seedUser('friend-a');
    const high = await seedUser('friend-b');
    const stranger = await seedUser('friend-c');
    const [userLowId, userHighId] = low < high ? [low, high] : [high, low];
    const friendship = await FriendshipRepository.create({
      userLowId,
      userHighId,
      requesterId: userLowId,
    });
    await FriendshipRepository.markAccepted(friendship.id);
    await assert.rejects(
      () =>
        ChatRepository.createMessage({
          friendshipId: friendship.id,
          senderId: stranger,
          body: 'nope',
          attachmentKey: null,
          attachmentKind: null,
          attachmentMime: null,
          attachmentBytes: null,
        }),
      ForbiddenError,
    );
    const message = await ChatRepository.createMessage({
      friendshipId: friendship.id,
      senderId: userLowId,
      body: 'hello',
      attachmentKey: null,
      attachmentKind: null,
      attachmentMime: null,
      attachmentBytes: null,
    });
    assert.equal(message.body, 'hello');
  });

  it('dedupes notifications on the unique user/type/submission key', async () => {
    const userId = await seedUser('notify');
    const submissionId = randomUUID();
    const first = await NotificationRepository.createMany([
      {
        userId,
        type: NotificationType.SUBMISSION_APPROVED,
        title: marker,
        submissionId,
      },
    ]);
    const second = await NotificationRepository.createMany([
      {
        userId,
        type: NotificationType.SUBMISSION_APPROVED,
        title: marker,
        submissionId,
      },
    ]);
    assert.equal(first.count, 1);
    assert.equal(second.count, 0);
  });

  it('locks a Zooteer room inside a replica-set transaction', async () => {
    const hostId = await seedUser('zooteer');
    const roomId = await zooteerDb().$transaction(async (tx) => {
      const room = await tx.zooteerRoom.create({
        data: {
          code: randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase(),
          name: marker,
          description: null,
          status: ZooteerRoomStatus.OPEN,
          hostId,
          createdById: hostId,
          maxParticipants: 4,
          idleTimeoutSeconds: 60,
          livekitRoomName: null,
          deletedAt: null,
        },
      });
      await tx.lockRoom(room.id);
      return room.id;
    });
    const loaded = await zooteerDb().zooteerRoom.findFirst({ where: { id: roomId } });
    assert.equal(loaded?.name, marker);
  });

  it('enforces one active POTCasts guest seat per episode', async () => {
    const adminId = await seedUser('pot-admin');
    const episode = await PotcastsEpisodeRepository.create({
      title: marker,
      description: null,
      scheduledAt: new Date(Date.now() + 86400000),
      durationMinutes: 30,
      createdById: adminId,
    });
    assert.equal(episode?.status, PotcastsEpisodeStatus.SCHEDULED);
    const invite = await PotcastsGuestRepository.createInvitation({
      episodeId: episode!.id,
      kind: 'LINK',
      boundUserId: null,
      inviteEmail: null,
      displayName: null,
      tokenHash: `${marker}-guest`,
      expiresAt: new Date(Date.now() + 86400000),
      createdById: adminId,
      acceptedAt: null,
      revokedAt: null,
    });
    await PotcastsGuestRepository.enterWaiting({
      episodeId: episode!.id,
      invitationId: invite.id,
      kind: 'EXTERNAL',
      userId: null,
      displayName: 'Guest',
      contactEmail: `${marker}-guest@example.com`,
      sessionHash: `${marker}-guest-session`,
      sessionExpiresAt: new Date(Date.now() + 86400000),
    });
    const second = await PotcastsGuestRepository.createInvitation({
      episodeId: episode!.id,
      kind: 'LINK',
      boundUserId: null,
      inviteEmail: null,
      displayName: null,
      tokenHash: `${marker}-guest-2`,
      expiresAt: new Date(Date.now() + 86400000),
      createdById: adminId,
      acceptedAt: null,
      revokedAt: null,
    });
    await assert.rejects(
      () =>
        PotcastsGuestRepository.enterWaiting({
          episodeId: episode!.id,
          invitationId: second.id,
          kind: EXTERNAL_KIND,
          userId: null,
          displayName: 'Guest 2',
          contactEmail: `${marker}-guest2@example.com`,
          sessionHash: `${marker}-guest-session-2`,
          sessionExpiresAt: new Date(Date.now() + 86400000),
        }),
      ConflictError,
    );
    const hostInvite = await PotcastsInvitationRepository.createHostInvitation({
      episodeId: episode!.id,
      kind: 'LINK',
      boundUserId: null,
      inviteEmail: null,
      displayName: null,
      tokenHash: `${marker}-host`,
      expiresAt: new Date(Date.now() + 86400000),
      createdById: adminId,
      acceptedAt: null,
      revokedAt: null,
    });
    await PotcastsInvitationRepository.enterHostWaiting({
      episodeId: episode!.id,
      invitationId: hostInvite.id,
      kind: 'EXTERNAL',
      userId: null,
      displayName: 'Host',
      contactEmail: `${marker}-host@example.com`,
      sessionHash: `${marker}-host-session`,
      sessionExpiresAt: new Date(Date.now() + 86400000),
    });
    const hostInvite2 = await PotcastsInvitationRepository.createHostInvitation({
      episodeId: episode!.id,
      kind: 'LINK',
      boundUserId: null,
      inviteEmail: null,
      displayName: null,
      tokenHash: `${marker}-host-2`,
      expiresAt: new Date(Date.now() + 86400000),
      createdById: adminId,
      acceptedAt: null,
      revokedAt: null,
    });
    await assert.rejects(
      () =>
        PotcastsInvitationRepository.enterHostWaiting({
          episodeId: episode!.id,
          invitationId: hostInvite2.id,
          kind: 'EXTERNAL',
          userId: null,
          displayName: 'Host 2',
          contactEmail: `${marker}-host2@example.com`,
          sessionHash: `${marker}-host-session-2`,
          sessionExpiresAt: new Date(Date.now() + 86400000),
        }),
      ConflictError,
    );
  });

  it('rejects a second active comedy highlight with the same normalized URL', async () => {
    const userId = await seedUser('comedy');
    const categoryId = randomUUID();
    await (await getMongoDb()).collection<MongoDoc>('comedy_categories').insertOne({
      _id: categoryId,
      name: marker,
      slug: marker,
      isActive: true,
      sortOrder: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const data = {
      title: marker,
      description: 'clip',
      categoryId,
      sourceUrl: `https://youtu.be/${marker}`,
      normalizedUrl: `https://youtube.com/watch?v=${marker}`,
      platform: 'YOUTUBE',
      externalId: marker.slice(0, 11),
      embedPath: null,
      sourceCreatorName: null,
      sourceCreatorUrl: null,
      thumbnailObjectKey: null,
    };
    const first = await ComedySubmissionRepository.create({
      actorId: userId,
      role: Role.CREATOR,
      status: ComedyContentStatus.PUBLISHED,
      publishedAt: new Date(),
      data,
    });
    await assert.rejects(
      () =>
        ComedySubmissionRepository.create({
          actorId: userId,
          role: Role.CREATOR,
          status: ComedyContentStatus.PUBLISHED,
          publishedAt: new Date(),
          data: { ...data, title: `${marker}-dup` },
        }),
      ConflictError,
    );
    const liked = await ComedyLikeRepository.like(first.id, userId);
    assert.equal(liked.liked, true);
    assert.equal(liked.likeCount, 1);
  });

  it('registers a dating account, caps photos at 6, and ranks discovery', async () => {
    const session = await DatingAuthService.register(
      `${marker}-date@example.com`,
      'Password123!',
    );
    const account = await DatingAccountRepository.findByEmail(`${marker}-date@example.com`);
    assert.equal(account?.id, session.account.id);
    const profile = await DatingProfileRepository.create({
      accountId: session.account.id,
      displayName: marker,
      birthDate: new Date('1994-01-01'),
      statedAge: 32,
      gender: DatingGender.WOMAN,
      interestedIn: ['MAN'],
      bio: null,
      datingIntention: DatingIntention.LONG_TERM,
      consumptionHabits: ['FLOWER'],
      favoriteStrains: [],
      cannabisExperienceLevel: 'CASUAL_PUFFER' as never,
      favoriteMethods: [],
      lifestyleInterests: [],
      city: 'Denver',
      state: 'CO',
      country: 'USA',
      latitudeFuzzy: 39.7,
      longitudeFuzzy: -104.9,
      profilePrompts: [],
      isIncognito: false,
      isDistanceHidden: false,
      isAgeHidden: false,
      preferences: {
        minAge: 21,
        maxAge: 45,
        ageDealbreaker: false,
        maxDistanceMiles: 50,
        distanceDealbreaker: false,
        targetGenders: ['MAN'],
        genderDealbreaker: false,
        cannabisHabitsFilter: [],
        cannabisHabitsDealbreaker: false,
        intentionsFilter: [],
        intentionsDealbreaker: false,
        verifiedOnly: false,
      },
    });
    await DatingProfileRepository.updateStatus(profile.id, DatingProfileStatus.ACTIVE);
    for (let i = 0; i < 6; i += 1) {
      await DatingPhotoRepository.create({
        profileId: profile.id,
        objectKey: `${marker}-photo-${i}`,
        sortOrder: i,
        isPrimary: i === 0,
        caption: null,
      });
    }
    await assert.rejects(
      () =>
        DatingPhotoRepository.create({
          profileId: profile.id,
          objectKey: `${marker}-photo-7`,
          sortOrder: 6,
          isPrimary: false,
          caption: null,
        }),
    );
    const otherSession = await DatingAuthService.register(
      `${marker}-date-2@example.com`,
      'Password123!',
    );
    const other = await DatingProfileRepository.create({
      accountId: otherSession.account.id,
      displayName: `${marker}-other`,
      birthDate: new Date('1992-01-01'),
      statedAge: 34,
      gender: DatingGender.MAN,
      interestedIn: ['WOMAN'],
      bio: null,
      datingIntention: DatingIntention.LONG_TERM,
      consumptionHabits: ['FLOWER'],
      favoriteStrains: [],
      cannabisExperienceLevel: 'CASUAL_PUFFER' as never,
      favoriteMethods: [],
      lifestyleInterests: [],
      city: 'Denver',
      state: 'CO',
      country: 'USA',
      latitudeFuzzy: 39.71,
      longitudeFuzzy: -104.91,
      profilePrompts: [],
      isIncognito: false,
      isDistanceHidden: false,
      isAgeHidden: false,
      preferences: {
        minAge: 21,
        maxAge: 45,
        ageDealbreaker: false,
        maxDistanceMiles: 50,
        distanceDealbreaker: false,
        targetGenders: ['WOMAN'],
        genderDealbreaker: false,
        cannabisHabitsFilter: [],
        cannabisHabitsDealbreaker: false,
        intentionsFilter: [],
        intentionsDealbreaker: false,
        verifiedOnly: false,
      },
    });
    await DatingProfileRepository.updateStatus(other.id, DatingProfileStatus.ACTIVE);
    const viewer = await DatingProfileRepository.findById(profile.id);
    const ranked = await DatingDiscoveryRepository.searchRanked({
      viewer: viewer!,
      skip: 0,
      take: 10,
    });
    assert.ok(ranked.rows.some((row) => row.id === other.id));
  });
});

const EXTERNAL_KIND = 'EXTERNAL' as const;
