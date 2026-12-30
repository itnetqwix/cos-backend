import { DatingProfileStatus, LikeTargetType } from '@prisma/client';
import { DatingLikeRepository } from '../repositories/dating-like.repository.js';
import { DatingMatchRepository } from '../repositories/dating-match.repository.js';
import { DatingChatRepository } from '../repositories/dating-chat.repository.js';
import { DatingProfileRepository } from '../repositories/dating-profile.repository.js';
import {
  DatingSafetyRepository,
  DatingNotificationRepository,
} from '../repositories/dating-safety.repository.js';
import { DatingPhotoRepository } from '../repositories/dating-photo.repository.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/response.js';
import { assertSingleDatingOwner, requireDatingProfile } from './dating-access.js';
import { DATING_COMMENT_MAX } from './dating-constants.js';
import { DatingQuotaService } from './dating-quota.service.js';
import {
  assertFeature,
  effectiveDatingTier,
  getEntitlements,
} from './dating-entitlements.js';
import { assertDatingTextAllowed } from './dating-policy.js';
import { readPrompts, datingPage, primaryPhoto } from './dating-view.js';
import { presentPublicProfile } from './dating-profile.service.js';
import { isDatingVideoObjectKey, signedDatingPhotoUrl } from './storage.service.js';
import { likedItemLabel } from './dating-liked-item.js';
import { publishDating } from './dating-realtime.js';
import { datingPartnerProfile } from './dating-partner.js';
import { DatingNotificationType } from '@prisma/client';

export function canonicalProfilePair(a: string, b: string) {
  if (a === b) throw new ValidationError('You cannot like your own dating profile');
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  return left < right
    ? { profileLowId: a, profileHighId: b }
    : { profileLowId: b, profileHighId: a };
}

async function assertTarget(input: {
  receiverProfileId: string;
  targetType: LikeTargetType;
  targetId?: string | null;
}) {
  if (input.targetType === LikeTargetType.PROFILE) return input.targetId ?? null;
  if (!input.targetId)
    throw new ValidationError('targetId is required for photo and prompt likes');
  if (input.targetType === LikeTargetType.PHOTO) {
    const photo = await DatingPhotoRepository.findById(input.targetId);
    if (!photo || photo.profileId !== input.receiverProfileId) {
      throw new ValidationError('That photo does not belong to the selected profile');
    }
    return photo.id;
  }
  const receiver = await DatingProfileRepository.findById(input.receiverProfileId);
  const prompts = readPrompts(receiver?.profilePrompts);
  if (!prompts.some((prompt) => prompt.promptId === input.targetId)) {
    throw new ValidationError('That prompt does not belong to the selected profile');
  }
  return input.targetId;
}

export class DatingMatchService {
  static async like(
    userId: string,
    input: {
      receiverProfileId: string;
      targetType: LikeTargetType;
      targetId?: string | null;
      comment?: string | null;
    },
  ) {
    return this.react(userId, { ...input, isPass: false });
  }

  static async pass(userId: string, receiverProfileId: string) {
    return this.react(userId, {
      receiverProfileId,
      targetType: LikeTargetType.PROFILE,
      targetId: null,
      comment: null,
      isPass: true,
    });
  }

  private static async react(
    userId: string,
    input: {
      receiverProfileId: string;
      targetType: LikeTargetType;
      targetId?: string | null;
      comment?: string | null;
      isPass: boolean;
    },
  ) {
    const sender = await requireDatingProfile(userId);
    if (sender.status !== DatingProfileStatus.ACTIVE) {
      throw new ForbiddenError('Activate your dating profile before liking or passing');
    }
    if (sender.id === input.receiverProfileId) {
      throw new ValidationError('You cannot like your own dating profile');
    }
    const receiver = await DatingProfileRepository.findById(input.receiverProfileId);
    if (!receiver || receiver.status !== DatingProfileStatus.ACTIVE) {
      throw new NotFoundError('Dating profile not found');
    }
    if (await DatingSafetyRepository.isEitherBlocked(sender.id, receiver.id)) {
      throw new ForbiddenError('This profile is unavailable');
    }
    const comment = input.comment?.trim() ? input.comment.trim() : null;
    if (comment && comment.length > DATING_COMMENT_MAX) {
      throw new ValidationError('comment must be 500 characters or fewer');
    }
    assertDatingTextAllowed(comment);
    const targetId = input.isPass
      ? null
      : await assertTarget({
          receiverProfileId: receiver.id,
          targetType: input.targetType,
          targetId: input.targetId,
        });
    const existing = await DatingLikeRepository.findPair(sender.id, receiver.id);
    if (existing && !existing.isPass) {
      throw new ConflictError('You already liked this profile');
    }
    if (existing && input.isPass)
      throw new ConflictError('You already passed this profile');
    await DatingQuotaService.assertSwipe(sender, !input.isPass);
    const like = existing
      ? await DatingLikeRepository.update(existing.id, {
          isPass: false,
          comment,
          targetType: input.targetType,
          targetId,
        })
      : await DatingLikeRepository.create({
          senderProfileId: sender.id,
          receiverProfileId: receiver.id,
          isPass: input.isPass,
          comment,
          targetType: input.isPass ? LikeTargetType.PROFILE : input.targetType,
          targetId,
        });
    await DatingQuotaService.recordSwipe(sender.id, !input.isPass);
    if (input.isPass) return { passed: true, liked: false, isMatch: false, match: null };

    await DatingNotificationRepository.create({
      profileId: receiver.id,
      type: DatingNotificationType.NEW_LIKE,
      title: `${sender.displayName} liked you`,
      body: comment,
      relatedEntityId: like.id,
    });
    publishDating([assertSingleDatingOwner(receiver)], {
      type: 'like_received',
      likeId: like.id,
      senderProfileId: sender.id,
      receiverProfileId: receiver.id,
    });

    const reciprocal = await DatingLikeRepository.findPair(receiver.id, sender.id);
    if (!reciprocal || reciprocal.isPass) {
      return { liked: true, isMatch: false, match: null };
    }
    const pair = canonicalProfilePair(sender.id, receiver.id);
    const existingMatch = await DatingMatchRepository.findByPair(
      pair.profileLowId,
      pair.profileHighId,
    );
    if (existingMatch) {
      return {
        liked: true,
        isMatch: existingMatch.isActive,
        match: existingMatch.isActive
          ? await this.matchPayload(existingMatch, sender.id)
          : null,
      };
    }
    const created = await DatingMatchRepository.createWithConversation({
      ...pair,
      originatingLikeId: like.id,
      firstMessage: comment ? { senderProfileId: sender.id, body: comment } : null,
    });
    const [payload, receiverPayload] = await Promise.all([
      this.matchPayload(created, sender.id),
      this.matchPayload(created, receiver.id),
    ]);
    await Promise.all([
      DatingNotificationRepository.create({
        profileId: sender.id,
        type: DatingNotificationType.NEW_MATCH,
        title: `It's a match with ${receiver.displayName}`,
        body: comment,
        relatedEntityId: created.id,
      }),
      DatingNotificationRepository.create({
        profileId: receiver.id,
        type: DatingNotificationType.NEW_MATCH,
        title: `It's a match with ${sender.displayName}`,
        body: comment,
        relatedEntityId: created.id,
      }),
    ]);
    publishDating([assertSingleDatingOwner(sender)], { type: 'match', match: payload });
    publishDating([assertSingleDatingOwner(receiver)], {
      type: 'match',
      match: receiverPayload,
    });
    return { liked: true, isMatch: true, match: payload };
  }

  private static async matchPayload(
    match: NonNullable<Awaited<ReturnType<typeof DatingMatchRepository.findById>>>,
    viewerProfileId: string,
  ) {
    const other = datingPartnerProfile(match, viewerProfileId);
    if (!other) {
      throw new NotFoundError('Match not found');
    }
    const photo = primaryPhoto(other.photos);
    const conversation = match.conversation
      ? match.conversation
      : await DatingChatRepository.findByMatchId(match.id);
    const first = conversation
      ? await DatingChatRepository.latestOtherMessage(conversation.id, viewerProfileId)
      : null;
    return {
      id: match.id,
      matchedAt: match.matchedAt.toISOString(),
      isActive: match.isActive,
      matchedProfile: {
        id: other.id,
        displayName: other.displayName,
        primaryPhotoUrl: photo ? await signedDatingPhotoUrl(photo.objectKey) : null,
        verificationStatus: other.verificationStatus ?? null,
        foundingMember: effectiveDatingTier(other) !== 'FREE',
      },
      conversationId: conversation?.id ?? null,
      firstMessage: first
        ? { id: first.id, body: first.body, createdAt: first.createdAt.toISOString() }
        : null,
      likedItem: await this.likedItemForMatch(match, viewerProfileId, other),
      partnerProfile: await presentPublicProfile(
        other,
        other.id === match.profileLow?.id ? match.profileHigh : match.profileLow,
      ),
    };
  }

  private static async likedItemForMatch(
    match: NonNullable<Awaited<ReturnType<typeof DatingMatchRepository.findById>>>,
    viewerProfileId: string,
    other: NonNullable<
      Awaited<ReturnType<typeof DatingMatchRepository.findById>>
    >['profileLow'],
  ) {
    const [sent, received] = await Promise.all([
      DatingLikeRepository.findPair(viewerProfileId, other.id),
      DatingLikeRepository.findPair(other.id, viewerProfileId),
    ]);
    const photoLike = [received, sent].find(
      (like) =>
        like && !like.isPass && like.targetType === LikeTargetType.PHOTO && like.targetId,
    );
    const chosen = photoLike ?? received ?? sent;
    if (!chosen || chosen.isPass) return null;
    const preview = await this.targetPreview(
      chosen.receiverProfileId,
      chosen.targetType,
      chosen.targetId,
    );
    const photo =
      chosen.targetType === LikeTargetType.PHOTO && chosen.targetId
        ? await DatingPhotoRepository.findById(chosen.targetId)
        : null;
    const mediaKind =
      photo && isDatingVideoObjectKey(photo.objectKey) ? 'video' : 'photo';
    const likedOwnMedia = chosen.receiverProfileId === viewerProfileId;
    const liker =
      chosen.senderProfileId === other.id
        ? other
        : match.profileLowId === viewerProfileId
          ? match.profileLow
          : match.profileHigh;
    const likerPhoto = primaryPhoto(liker.photos);
    return {
      likeId: chosen.id,
      likedAt: chosen.createdAt.toISOString(),
      comment: chosen.comment ?? null,
      targetType: chosen.targetType,
      targetId: chosen.targetId ?? null,
      mediaKind: chosen.targetType === LikeTargetType.PHOTO ? mediaKind : null,
      mediaUrl:
        preview && 'previewUrl' in preview
          ? preview.previewUrl
          : photo
            ? await signedDatingPhotoUrl(photo.objectKey)
            : null,
      label: likedItemLabel({
        comment: chosen.comment,
        targetType: chosen.targetType,
        mediaKind: chosen.targetType === LikeTargetType.PHOTO ? mediaKind : null,
        likedOwnMedia,
      }),
      likedOwnMedia,
      liker: {
        id: liker.id,
        displayName: liker.displayName,
        primaryPhotoUrl: likerPhoto
          ? await signedDatingPhotoUrl(likerPhoto.objectKey)
          : null,
      },
    };
  }

  static async listReceived(
    userId: string,
    page: number,
    limit: number,
    sort?: 'recent' | 'priority',
  ) {
    const profile = await requireDatingProfile(userId);
    const entitlements = getEntitlements(effectiveDatingTier(profile));
    const [matched, blocked] = await Promise.all([
      DatingMatchRepository.partnerIds(profile.id),
      DatingSafetyRepository.blockedIds(profile.id),
    ]);
    if (!entitlements.seeIncomingLikes) {
      const total = await DatingLikeRepository.countReceived({
        receiverProfileId: profile.id,
        excludedSenderIds: [...matched, ...blocked],
      });
      return {
        ...datingPage([], total, page, limit),
        locked: true,
        requiredTier: 'BLOOM' as const,
      };
    }
    if (sort === 'priority' || sort === 'recent') {
      if (sort !== 'recent') {
        assertFeature(
          profile,
          'sortIncomingLikes',
          'Upgrade to BLOOM to sort incoming likes',
        );
      }
    }
    const result = await DatingLikeRepository.listReceived({
      receiverProfileId: profile.id,
      excludedSenderIds: [...matched, ...blocked],
      skip: (page - 1) * limit,
      take: limit,
      sort: entitlements.seeIncomingLikes ? (sort ?? 'priority') : 'recent',
    });
    const items = await Promise.all(
      result.rows.map(async (like) => {
        const sender = like.senderProfile;
        const preview = await this.targetPreview(
          profile.id,
          like.targetType,
          like.targetId,
        );
        return {
          likeId: like.id,
          createdAt: like.createdAt.toISOString(),
          comment: like.comment,
          target: preview,
          senderProfile: await presentPublicProfile(sender, profile),
        };
      }),
    );
    return {
      ...datingPage(items, result.total, page, limit),
      locked: false,
      requiredTier: null,
    };
  }

  static async listSent(userId: string, page: number, limit: number) {
    const profile = await requireDatingProfile(userId);
    const matched = await DatingMatchRepository.partnerIds(profile.id, true);
    const result = await DatingLikeRepository.listSent({
      senderProfileId: profile.id,
      skip: (page - 1) * limit,
      take: limit,
      excludedReceiverIds: matched,
    });
    const items = await Promise.all(
      result.rows.map(async (like) => ({
        likeId: like.id,
        createdAt: like.createdAt.toISOString(),
        comment: like.comment,
        targetType: like.targetType,
        targetId: like.targetId,
        receiverProfile: await presentPublicProfile(like.receiverProfile, profile),
      })),
    );
    return datingPage(items, result.total, page, limit);
  }

  private static async targetPreview(
    receiverProfileId: string,
    targetType: LikeTargetType,
    targetId: string | null,
  ) {
    if (targetType === LikeTargetType.PHOTO && targetId) {
      const photo = await DatingPhotoRepository.findById(targetId);
      return {
        type: targetType,
        id: targetId,
        previewUrl:
          photo && photo.profileId === receiverProfileId
            ? await signedDatingPhotoUrl(photo.objectKey)
            : null,
      };
    }
    if (targetType === LikeTargetType.PROMPT && targetId) {
      const profile = await DatingProfileRepository.findById(receiverProfileId);
      const prompt = readPrompts(profile?.profilePrompts).find(
        (item) => item.promptId === targetId,
      );
      return {
        type: targetType,
        id: targetId,
        question: prompt?.question ?? null,
        answer: prompt?.answer ?? null,
      };
    }
    return { type: LikeTargetType.PROFILE, id: null };
  }

  static async listMatches(userId: string) {
    const profile = await requireDatingProfile(userId);
    const matches = await DatingMatchRepository.listForProfile(profile.id, true);
    return Promise.all(matches.map((match) => this.matchPayload(match, profile.id)));
  }

  static async getMatch(userId: string, matchId: string) {
    const profile = await requireDatingProfile(userId);
    let match = await DatingMatchRepository.findById(matchId);
    if (!match) {
      const conversation = await DatingChatRepository.findById(matchId);
      if (conversation?.matchId) {
        match = await DatingMatchRepository.findById(conversation.matchId);
      }
    }
    if (
      !match ||
      (match.profileLowId !== profile.id && match.profileHighId !== profile.id)
    ) {
      throw new NotFoundError('Match not found');
    }
    return this.matchPayload(match, profile.id);
  }

  static async unmatch(userId: string, matchId: string, reason?: string | null) {
    const profile = await requireDatingProfile(userId);
    const match = await DatingMatchRepository.findById(matchId);
    if (
      !match ||
      (match.profileLowId !== profile.id && match.profileHighId !== profile.id)
    ) {
      throw new NotFoundError('Match not found');
    }
    if (!match.isActive) throw new ConflictError('This match is already closed');
    const note = reason?.trim() ? reason.trim() : null;
    assertDatingTextAllowed(note);
    const updated = await DatingMatchRepository.unmatch({
      id: match.id,
      unmatchedById: profile.id,
      unmatchReason: note,
    });
    const conversation = match.conversation
      ? match.conversation
      : await DatingChatRepository.findByMatchId(match.id);
    await DatingChatRepository.deleteByMatchId(match.id);
    const other = datingPartnerProfile(match, profile.id);
    const recipients = [userId];
    if (other) recipients.push(assertSingleDatingOwner(other));
    publishDating(recipients, {
      type: 'unmatched',
      matchId: match.id,
      conversationId: conversation?.id ?? null,
    });
    return {
      id: updated.id,
      isActive: updated.isActive,
      unmatchedAt: updated.unmatchedAt?.toISOString() ?? null,
    };
  }

  static async rewind(userId: string) {
    const profile = await requireDatingProfile(userId);
    assertFeature(profile, 'rewind', 'Upgrade to GROOVE to revisit a skipped profile');
    const last = await DatingLikeRepository.findLastPass(profile.id);
    if (!last) throw new NotFoundError('No skipped profile to revisit');
    await DatingLikeRepository.deleteById(last.id);
    return { restoredProfileId: last.receiverProfileId };
  }
}
