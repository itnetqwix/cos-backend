import { randomUUID } from 'node:crypto';
import { PotcastsConsentParticipant, PotcastsLiveSessionStatus } from '@prisma/client';
import { potCol, potId } from './potcasts-mongo.js';

async function hydrateSession(episodeId: string) {
  const session = await (await potCol('potcasts_live_sessions')).findOne({ episodeId });
  if (!session) return null;
  const [consents, episode] = await Promise.all([
    (await potCol('potcasts_consents')).find({ sessionId: session._id }).toArray(),
    (await potCol('potcasts_episodes')).findOne({ _id: episodeId }),
  ]);
  return {
    ...potId(session),
    consents: consents.map((row) => potId(row)),
    episode: episode
      ? {
          id: String(episode._id),
          title: episode.title,
          status: episode.status,
          hostUserId: episode.hostUserId ?? null,
        }
      : null,
  };
}

export class PotcastsSessionRepository {
  static async findEpisode(id: string) {
    const row = await (await potCol('potcasts_episodes')).findOne({ _id: id });
    if (!row) return null;
    return {
      id: String(row._id),
      title: row.title,
      status: row.status,
      hostUserId: row.hostUserId ?? null,
      scheduledAt: row.scheduledAt,
    };
  }

  static async findApprovedGuest(episodeId: string) {
    const row = await (
      await potCol('potcasts_join_requests')
    ).findOne({
      episodeId,
      status: 'APPROVED',
    });
    if (!row) return null;
    const guestIdentity = row.guestIdentityId
      ? await (
          await potCol('potcasts_guest_identities')
        ).findOne({ _id: row.guestIdentityId })
      : null;
    return { ...potId(row), guestIdentity: guestIdentity ? potId(guestIdentity) : null };
  }

  static async findApprovedHost(episodeId: string) {
    const row = await (
      await potCol('potcasts_host_join_requests')
    ).findOne({
      episodeId,
      status: 'APPROVED',
    });
    if (!row) return null;
    const hostIdentity = row.hostIdentityId
      ? await (
          await potCol('potcasts_host_identities')
        ).findOne({ _id: row.hostIdentityId })
      : null;
    return { ...potId(row), hostIdentity: hostIdentity ? potId(hostIdentity) : null };
  }

  static async findPendingHost(episodeId: string) {
    const row = await (
      await potCol('potcasts_host_join_requests')
    ).findOne({
      episodeId,
      status: 'WAITING',
    });
    return row ? { id: String(row._id) } : null;
  }

  static findByEpisode(episodeId: string) {
    return hydrateSession(episodeId);
  }

  static async create(episodeId: string) {
    const doc = {
      _id: randomUUID(),
      episodeId,
      status: PotcastsLiveSessionStatus.PREPARING,
      createdAt: new Date(),
    };
    await (await potCol('potcasts_live_sessions')).insertOne(doc);
    return hydrateSession(episodeId);
  }

  static async acceptConsent(input: {
    sessionId: string;
    participantKey: string;
    participantKind: PotcastsConsentParticipant;
    consentVersion: string;
  }) {
    const existing = await (
      await potCol('potcasts_consents')
    ).findOne({
      sessionId: input.sessionId,
      participantKey: input.participantKey,
      consentVersion: input.consentVersion,
    });
    if (existing) return potId(existing);
    const doc = { _id: randomUUID(), ...input, acceptedAt: new Date() };
    await (await potCol('potcasts_consents')).insertOne(doc);
    return potId(doc);
  }

  static async setStatus(input: {
    episodeId: string;
    from: PotcastsLiveSessionStatus[];
    status: PotcastsLiveSessionStatus;
    livekitRoomName?: string | null;
    startedAt?: Date | null;
    endedAt?: Date | null;
  }) {
    const result = await (
      await potCol('potcasts_live_sessions')
    ).updateMany(
      { episodeId: input.episodeId, status: { $in: input.from } },
      {
        $set: {
          status: input.status,
          ...(input.livekitRoomName !== undefined
            ? { livekitRoomName: input.livekitRoomName }
            : {}),
          ...(input.startedAt !== undefined ? { startedAt: input.startedAt } : {}),
          ...(input.endedAt !== undefined ? { endedAt: input.endedAt } : {}),
        },
      },
    );
    return { count: result.modifiedCount };
  }

  static async markSeatEnded(episodeId: string, seat: 'host' | 'guest') {
    const field = seat === 'host' ? 'hostEndedAt' : 'guestEndedAt';
    const result = await (
      await potCol('potcasts_live_sessions')
    ).updateMany({ episodeId, [field]: null }, { $set: { [field]: new Date() } });
    return { count: result.modifiedCount };
  }
}
