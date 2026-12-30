import { randomUUID } from 'node:crypto';
import { birthDateBounds, boundingBox } from '../services/dating-geo.js';
import { ValidationError } from '../utils/response.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { DISCOVER_SCORE } from './dating-discovery.query.js';
import { effectiveDatingTier, getEntitlements } from '../services/dating-entitlements.js';
import { datingCol, datingId, hydrateDatingProfile } from './dating-mongo.js';
import type { DatingProfileRecord } from './dating-profile.repository.js';

export type DatingMatchRecord = {
  id: string;
  profileLowId: string;
  profileHighId: string;
  originatingLikeId: string | null;
  isActive: boolean;
  matchedAt: Date;
  unmatchedAt: Date | null;
  unmatchedById: string | null;
  unmatchReason: string | null;
  profileLow: DatingProfileRecord;
  profileHigh: DatingProfileRecord;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  originatingLike: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  conversation: any;
};

async function hydrateMatch(id: string): Promise<DatingMatchRecord | null> {
  const match = await (await datingCol('dating_matches')).findOne({ _id: id });
  if (!match) return null;
  const [profileLow, profileHigh, originatingLike, conversation] = await Promise.all([
    hydrateDatingProfile(String(match.profileLowId)),
    hydrateDatingProfile(String(match.profileHighId)),
    match.originatingLikeId
      ? (await datingCol('dating_likes')).findOne({ _id: match.originatingLikeId })
      : null,
    (await datingCol('dating_conversations')).findOne({ matchId: id }),
  ]);
  return {
    ...(datingId(match) as unknown as DatingMatchRecord),
    profileLow: profileLow!,
    profileHigh: profileHigh!,
    originatingLike: originatingLike ? datingId(originatingLike) : null,
    conversation: conversation ? datingId(conversation) : null,
  };
}

export class DatingMatchRepository {
  static async findByPair(profileLowId: string, profileHighId: string) {
    const row = await (
      await datingCol('dating_matches')
    ).findOne({ profileLowId, profileHighId });
    return row ? hydrateMatch(String(row._id)) : null;
  }

  static async findById(id: string) {
    return hydrateMatch(id);
  }

  static async listForProfile(profileId: string, activeOnly: boolean) {
    const rows = await (
      await datingCol('dating_matches')
    )
      .find({
        ...(activeOnly ? { isActive: true } : {}),
        $or: [{ profileLowId: profileId }, { profileHighId: profileId }],
      })
      .sort({ matchedAt: -1 })
      .toArray();
    return Promise.all(rows.map((row) => hydrateMatch(String(row._id)))) as Promise<
      DatingMatchRecord[]
    >;
  }

  static async partnerIds(profileId: string, activeOnly = false): Promise<string[]> {
    const rows = await (
      await datingCol('dating_matches')
    )
      .find({
        ...(activeOnly ? { isActive: true } : {}),
        $or: [{ profileLowId: profileId }, { profileHighId: profileId }],
      })
      .toArray();
    return rows.map((row) =>
      row.profileLowId === profileId
        ? String(row.profileHighId)
        : String(row.profileLowId),
    );
  }

  static async createWithConversation(data: {
    profileLowId: string;
    profileHighId: string;
    originatingLikeId: string;
    firstMessage: { senderProfileId: string; body: string } | null;
  }) {
    if (
      data.profileLowId === data.profileHighId ||
      data.profileLowId > data.profileHighId
    ) {
      throw new ValidationError('Dating match profiles are not in canonical order');
    }
    const matchId = randomUUID();
    await withMongoTransaction(async (session) => {
      const now = new Date();
      await (
        await datingCol('dating_matches')
      ).insertOne(
        {
          _id: matchId,
          profileLowId: data.profileLowId,
          profileHighId: data.profileHighId,
          originatingLikeId: data.originatingLikeId,
          isActive: true,
          matchedAt: now,
          unmatchedAt: null,
          unmatchedById: null,
          unmatchReason: null,
        },
        { session },
      );
      const conversationId = randomUUID();
      await (
        await datingCol('dating_conversations')
      ).insertOne(
        {
          _id: conversationId,
          matchId,
          lastMessageAt: data.firstMessage ? now : null,
          lastMessageSnippet: data.firstMessage?.body.slice(0, 255) ?? null,
          createdAt: now,
        },
        { session },
      );
      if (data.firstMessage) {
        await (
          await datingCol('dating_messages')
        ).insertOne(
          {
            _id: randomUUID(),
            conversationId,
            senderProfileId: data.firstMessage.senderProfileId,
            body: data.firstMessage.body,
            isRead: false,
            deliveredAt: null,
            createdAt: now,
          },
          { session },
        );
      }
    });
    return (await hydrateMatch(matchId))!;
  }

  static async unmatch(input: {
    id: string;
    unmatchedById: string;
    unmatchReason: string | null;
  }) {
    await (
      await datingCol('dating_matches')
    ).updateOne(
      { _id: input.id },
      {
        $set: {
          isActive: false,
          unmatchedAt: new Date(),
          unmatchedById: input.unmatchedById,
          unmatchReason: input.unmatchReason,
        },
      },
    );
    return (await hydrateMatch(input.id))!;
  }

  static async deactivatePair(
    profileLowId: string,
    profileHighId: string,
    unmatchedById: string,
  ) {
    const existing = await (
      await datingCol('dating_matches')
    ).findOne({
      profileLowId,
      profileHighId,
    });
    if (!existing || !existing.isActive) return existing ? datingId(existing) : existing;
    await (
      await datingCol('dating_matches')
    ).updateOne(
      { _id: existing._id },
      {
        $set: {
          isActive: false,
          unmatchedAt: new Date(),
          unmatchedById,
          unmatchReason: 'Blocked',
        },
      },
    );
    return datingId(
      (await (await datingCol('dating_matches')).findOne({ _id: existing._id }))!,
    );
  }
}

function miles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(a))));
}

export class DatingDiscoveryRepository {
  static async searchRanked(input: {
    viewer: DatingProfileRecord;
    skip: number;
    take: number;
    now?: Date;
  }) {
    const preferences = input.viewer.preferences;
    if (!preferences) throw new ValidationError('Dating preferences are missing');
    const viewerId = input.viewer.id;
    const [likes, matches, blocks, incoming] = await Promise.all([
      (await datingCol('dating_likes')).find({ senderProfileId: viewerId }).toArray(),
      (await datingCol('dating_matches'))
        .find({ $or: [{ profileLowId: viewerId }, { profileHighId: viewerId }] })
        .toArray(),
      (await datingCol('dating_blocks'))
        .find({ $or: [{ blockerProfileId: viewerId }, { blockedProfileId: viewerId }] })
        .toArray(),
      (await datingCol('dating_likes'))
        .find({ receiverProfileId: viewerId, isPass: false })
        .toArray(),
    ]);
    const excluded = new Set<string>([
      ...likes.map((row) => String(row.receiverProfileId)),
      ...matches.map((row) =>
        row.profileLowId === viewerId
          ? String(row.profileHighId)
          : String(row.profileLowId),
      ),
      ...blocks.map((row) =>
        row.blockerProfileId === viewerId
          ? String(row.blockedProfileId)
          : String(row.blockerProfileId),
      ),
    ]);
    const likedViewer = new Set(incoming.map((row) => String(row.senderProfileId)));
    const docs = await (
      await datingCol('dating_profiles')
    )
      .find({ status: 'ACTIVE', _id: { $ne: viewerId } })
      .toArray();
    const now = input.now ?? new Date();
    const ranked = docs
      .filter((profile) => {
        if (excluded.has(String(profile._id))) return false;
        if (profile.isIncognito && !likedViewer.has(String(profile._id))) return false;
        if (preferences.ageDealbreaker) {
          const bounds = birthDateBounds(preferences.minAge, preferences.maxAge, now);
          const birth = profile.birthDate as Date | null;
          const ageOk =
            (birth != null &&
              birth > bounds.earliestExclusive &&
              birth <= bounds.latestInclusive) ||
            (profile.statedAge != null &&
              profile.statedAge >= preferences.minAge &&
              profile.statedAge <= preferences.maxAge);
          if (!ageOk) return false;
        }
        if (
          preferences.genderDealbreaker &&
          !preferences.targetGenders.includes(String(profile.gender))
        ) {
          return false;
        }
        if (
          preferences.cannabisHabitsDealbreaker &&
          preferences.cannabisHabitsFilter.length > 0 &&
          !(profile.consumptionHabits as string[] | undefined)?.some((habit) =>
            preferences.cannabisHabitsFilter.includes(habit),
          )
        ) {
          return false;
        }
        if (
          preferences.intentionsDealbreaker &&
          preferences.intentionsFilter.length > 0 &&
          !preferences.intentionsFilter.includes(String(profile.datingIntention))
        ) {
          return false;
        }
        if (preferences.verifiedOnly && profile.verificationStatus !== 'VERIFIED')
          return false;
        const signals = preferences.signalsFilter ?? [];
        if (
          signals.length > 0 &&
          !(profile.cannabisVibes as string[] | undefined)?.some((vibe) =>
            signals.includes(vibe),
          )
        ) {
          return false;
        }
        if (
          preferences.distanceDealbreaker &&
          input.viewer.latitudeFuzzy != null &&
          input.viewer.longitudeFuzzy != null
        ) {
          if (profile.latitudeFuzzy == null || profile.longitudeFuzzy == null)
            return false;
          const box = boundingBox(
            input.viewer.latitudeFuzzy,
            input.viewer.longitudeFuzzy,
            preferences.maxDistanceMiles,
          );
          if (
            profile.latitudeFuzzy < box.minLat ||
            profile.latitudeFuzzy > box.maxLat ||
            profile.longitudeFuzzy < box.minLng ||
            profile.longitudeFuzzy > box.maxLng
          ) {
            return false;
          }
          if (
            miles(
              input.viewer.latitudeFuzzy,
              input.viewer.longitudeFuzzy,
              Number(profile.latitudeFuzzy),
              Number(profile.longitudeFuzzy),
            ) > preferences.maxDistanceMiles
          ) {
            return false;
          }
        }
        void now;
        return true;
      })
      .map((profile) => {
        const score =
          (preferences.targetGenders.includes(String(profile.gender))
            ? DISCOVER_SCORE.gender
            : 0) +
          (preferences.intentionsFilter.includes(String(profile.datingIntention))
            ? DISCOVER_SCORE.intention
            : 0) +
          (preferences.cannabisHabitsFilter.length === 0 ||
          (profile.consumptionHabits as string[] | undefined)?.some((habit) =>
            preferences.cannabisHabitsFilter.includes(habit),
          )
            ? DISCOVER_SCORE.habit
            : 0) +
          (!preferences.verifiedOnly && profile.verificationStatus === 'VERIFIED'
            ? DISCOVER_SCORE.verified
            : 0) +
          (getEntitlements(effectiveDatingTier(input.viewer)).compatibleSooner ? 3 : 0) +
          (getEntitlements(
            effectiveDatingTier(
              profile as {
                membershipTier?: string | null;
                membershipExpiresAt?: Date | null;
              },
            ),
          ).seenByMore
            ? 5
            : 0);
        return { id: String(profile._id), score, createdAt: profile.createdAt as Date };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const created = b.createdAt.getTime() - a.createdAt.getTime();
        if (created !== 0) return created;
        return a.id < b.id ? -1 : 1;
      });
    const page = ranked.slice(input.skip, input.skip + input.take);
    const rows = await Promise.all(page.map((row) => hydrateDatingProfile(row.id)));
    return { total: ranked.length, rows: rows.filter(Boolean) };
  }
}
