import { randomUUID } from 'node:crypto';
import {
  AccountStatus,
  PotcastsEpisodeStatus,
  PotcastsJoinStatus,
  TesterStatus,
} from '@prisma/client';
import { CASE_INSENSITIVE_COLLATION } from '../config/mongodb.js';
import { ConflictError } from '../utils/response.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { potcastsWaitingDisplayName } from './potcasts-guest.repository.js';
import { potCol, potId, userBrief } from './potcasts-mongo.js';

export interface InviteeRecord {
  id: string;
  name: string;
  email: string;
  accountStatus: AccountStatus;
  testerStatus: TesterStatus;
}

export interface SeatOccupant {
  seat: 'HOST' | 'GUEST';
  userId: string | null;
  email: string | null;
  source: 'legacy-host' | 'open-invite' | 'active-join';
}

async function invitee(id: string): Promise<InviteeRecord | null> {
  const row = await (await potCol('users')).findOne({ _id: id });
  if (!row) return null;
  return {
    id: String(row._id),
    name: String(row.name),
    email: String(row.email),
    accountStatus: row.accountStatus as AccountStatus,
    testerStatus: row.testerStatus as TesterStatus,
  };
}

export class PotcastsInvitationRepository {
  static findUserById(id: string) {
    return invitee(id);
  }

  static async findUsersByEmail(normalizedEmail: string) {
    const rows = await (
      await potCol('users')
    )
      .find({ email: normalizedEmail })
      .collation(CASE_INSENSITIVE_COLLATION)
      .limit(2)
      .toArray();
    return rows.map((row) => ({
      id: String(row._id),
      name: String(row.name),
      email: String(row.email),
      accountStatus: row.accountStatus as AccountStatus,
      testerStatus: row.testerStatus as TesterStatus,
    }));
  }

  static async occupants(episodeId: string): Promise<SeatOccupant[]> {
    const episode = await (await potCol('potcasts_episodes')).findOne({ _id: episodeId });
    const seats: SeatOccupant[] = [];
    if (episode?.hostUserId) {
      const host = await userBrief(String(episode.hostUserId));
      seats.push({
        seat: 'HOST',
        userId: String(episode.hostUserId),
        email: host?.email ?? null,
        source: 'legacy-host',
      });
    }
    const guestInvites = await (
      await potCol('potcasts_invitations')
    )
      .find({ episodeId, acceptedAt: null, revokedAt: null })
      .toArray();
    const hostInvites = await (
      await potCol('potcasts_host_invitations')
    )
      .find({ episodeId, acceptedAt: null, revokedAt: null })
      .toArray();
    for (const row of guestInvites) {
      const bound = row.boundUserId ? await userBrief(String(row.boundUserId)) : null;
      seats.push({
        seat: 'GUEST',
        userId: (row.boundUserId as string | null) ?? null,
        email: (row.inviteEmail as string | null) ?? bound?.email ?? null,
        source: 'open-invite',
      });
    }
    for (const row of hostInvites) {
      const bound = row.boundUserId ? await userBrief(String(row.boundUserId)) : null;
      seats.push({
        seat: 'HOST',
        userId: (row.boundUserId as string | null) ?? null,
        email: (row.inviteEmail as string | null) ?? bound?.email ?? null,
        source: 'open-invite',
      });
    }
    const guestJoins = await (
      await potCol('potcasts_join_requests')
    )
      .find({
        episodeId,
        status: { $in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
      })
      .toArray();
    for (const row of guestJoins) {
      const identity = row.guestIdentityId
        ? await (
            await potCol('potcasts_guest_identities')
          ).findOne({ _id: row.guestIdentityId })
        : null;
      const user = identity?.userId ? await userBrief(String(identity.userId)) : null;
      seats.push({
        seat: 'GUEST',
        userId: (identity?.userId as string | null) ?? null,
        email: user?.email ?? (identity?.contactEmail as string | null) ?? null,
        source: 'active-join',
      });
    }
    const hostJoins = await (
      await potCol('potcasts_host_join_requests')
    )
      .find({
        episodeId,
        status: { $in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
      })
      .toArray();
    for (const row of hostJoins) {
      const identity = row.hostIdentityId
        ? await (
            await potCol('potcasts_host_identities')
          ).findOne({ _id: row.hostIdentityId })
        : null;
      const user = identity?.userId ? await userBrief(String(identity.userId)) : null;
      seats.push({
        seat: 'HOST',
        userId: (identity?.userId as string | null) ?? null,
        email: user?.email ?? (identity?.contactEmail as string | null) ?? null,
        source: 'active-join',
      });
    }
    return seats;
  }

  static async findHostByHash(tokenHash: string) {
    const row = await (await potCol('potcasts_host_invitations')).findOne({ tokenHash });
    return row ? potId(row) : null;
  }

  static async findHostPreview(tokenHash: string) {
    const row = await (await potCol('potcasts_host_invitations')).findOne({ tokenHash });
    if (!row) return null;
    const episode = await (
      await potCol('potcasts_episodes')
    ).findOne({ _id: row.episodeId });
    const join = await (
      await potCol('potcasts_host_join_requests')
    ).findOne({
      invitationId: row._id,
    });
    const identity = join?.hostIdentityId
      ? await (
          await potCol('potcasts_host_identities')
        ).findOne({ _id: join.hostIdentityId })
      : null;
    return {
      ...potId(row),
      episode: episode
        ? {
            id: String(episode._id),
            title: episode.title,
            scheduledAt: episode.scheduledAt,
            status: episode.status,
          }
        : null,
      joinRequest: join
        ? {
            id: String(join._id),
            status: join.status,
            reason: join.reason ?? null,
            hostIdentity: identity ? { displayName: identity.displayName } : null,
          }
        : null,
    };
  }

  static async listHostInvitations(episodeId: string) {
    const rows = await (
      await potCol('potcasts_host_invitations')
    )
      .find({ episodeId })
      .sort({ createdAt: -1 })
      .toArray();
    return rows.map((row) => ({
      id: String(row._id),
      kind: row.kind,
      boundUserId: row.boundUserId ?? null,
      inviteEmail: row.inviteEmail ?? null,
      displayName: row.displayName ?? null,
      expiresAt: row.expiresAt,
      acceptedAt: row.acceptedAt ?? null,
      revokedAt: row.revokedAt ?? null,
      rotatedAt: row.rotatedAt ?? null,
      createdAt: row.createdAt,
    }));
  }

  static async findActiveHostJoin(episodeId: string) {
    const row = await (
      await potCol('potcasts_host_join_requests')
    ).findOne({
      episodeId,
      status: { $in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
    });
    if (!row) return null;
    const hostIdentity = row.hostIdentityId
      ? await (
          await potCol('potcasts_host_identities')
        ).findOne({ _id: row.hostIdentityId })
      : null;
    return {
      ...potId(row),
      hostIdentity: hostIdentity
        ? {
            displayName: hostIdentity.displayName,
            kind: hostIdentity.kind,
            userId: hostIdentity.userId ?? null,
            contactEmail: hostIdentity.contactEmail ?? null,
          }
        : null,
    };
  }

  static async findLatestHostJoin(episodeId: string) {
    const row = await (
      await potCol('potcasts_host_join_requests')
    ).findOne({ episodeId }, { sort: { createdAt: -1 } });
    if (!row) return null;
    return this.findActiveHostJoin(episodeId).then(async () => {
      const hostIdentity = row.hostIdentityId
        ? await (
            await potCol('potcasts_host_identities')
          ).findOne({ _id: row.hostIdentityId })
        : null;
      return {
        ...potId(row),
        hostIdentity: hostIdentity
          ? {
              displayName: hostIdentity.displayName,
              kind: hostIdentity.kind,
              userId: hostIdentity.userId ?? null,
              contactEmail: hostIdentity.contactEmail ?? null,
            }
          : null,
      };
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static async listHostAssignments(userId: string): Promise<any[]> {
    const rows = await (
      await potCol('potcasts_host_invitations')
    )
      .find({ boundUserId: userId })
      .sort({ createdAt: -1 })
      .toArray();
    return Promise.all(
      rows.map(async (row) => {
        const episode = await (
          await potCol('potcasts_episodes')
        ).findOne({ _id: row.episodeId });
        const live = episode
          ? await (
              await potCol('potcasts_live_sessions')
            ).findOne({ episodeId: episode._id })
          : null;
        const join = await (
          await potCol('potcasts_host_join_requests')
        ).findOne({
          invitationId: row._id,
        });
        return {
          id: String(row._id),
          episodeId: row.episodeId,
          displayName: row.displayName ?? null,
          expiresAt: row.expiresAt,
          acceptedAt: row.acceptedAt ?? null,
          revokedAt: row.revokedAt ?? null,
          episode: episode
            ? {
                id: String(episode._id),
                title: episode.title,
                scheduledAt: episode.scheduledAt,
                status: episode.status,
                liveSession: live ? { status: live.status } : null,
              }
            : null,
          joinRequest: join
            ? { id: String(join._id), status: join.status, reason: join.reason ?? null }
            : null,
        };
      }),
    );
  }

  static async listLegacyHostEpisodes(userId: string) {
    const rows = await (
      await potCol('potcasts_episodes')
    )
      .find({ hostUserId: userId })
      .sort({ scheduledAt: -1 })
      .toArray();
    return Promise.all(
      rows.map(async (row) => {
        const live = await (
          await potCol('potcasts_live_sessions')
        ).findOne({
          episodeId: row._id,
        });
        return {
          id: String(row._id),
          title: row.title,
          scheduledAt: row.scheduledAt,
          status: row.status,
          liveSession: live ? { status: live.status } : null,
        };
      }),
    );
  }

  static async findHostJoinByInvitation(invitationId: string) {
    const row = await (
      await potCol('potcasts_host_join_requests')
    ).findOne({ invitationId });
    if (!row) return null;
    const hostIdentity = row.hostIdentityId
      ? await (
          await potCol('potcasts_host_identities')
        ).findOne({ _id: row.hostIdentityId })
      : null;
    const episode = await (
      await potCol('potcasts_episodes')
    ).findOne({ _id: row.episodeId });
    return {
      ...potId(row),
      hostIdentity: hostIdentity ? potId(hostIdentity) : null,
      episode: episode
        ? {
            id: String(episode._id),
            title: episode.title,
            scheduledAt: episode.scheduledAt,
            status: episode.status,
          }
        : null,
    };
  }

  static async replaceHostSession(
    hostIdentityId: string,
    tokenHash: string,
    expiresAt: Date,
  ) {
    await (
      await potCol('potcasts_host_sessions')
    ).updateOne(
      { hostIdentityId },
      {
        $set: { tokenHash, expiresAt },
        $setOnInsert: { _id: randomUUID(), hostIdentityId },
      },
      { upsert: true },
    );
    return potId(
      (await (await potCol('potcasts_host_sessions')).findOne({ hostIdentityId }))!,
    );
  }

  static async findHostForEpisode(id: string, episodeId: string) {
    const row = await (
      await potCol('potcasts_host_invitations')
    ).findOne({ _id: id, episodeId });
    return row ? potId(row) : null;
  }

  static async createHostInvitation(input: Record<string, unknown>) {
    const doc = { _id: randomUUID(), ...input, createdAt: new Date() };
    await (await potCol('potcasts_host_invitations')).insertOne(doc);
    return potId(doc);
  }

  static async rotateHostInvitation(id: string, tokenHash: string, expiresAt: Date) {
    await (
      await potCol('potcasts_host_invitations')
    ).updateOne({ _id: id }, { $set: { tokenHash, expiresAt, rotatedAt: new Date() } });
    return potId(
      (await (await potCol('potcasts_host_invitations')).findOne({ _id: id }))!,
    );
  }

  static async revokeHostInvitation(id: string) {
    await (
      await potCol('potcasts_host_invitations')
    ).updateOne({ _id: id }, { $set: { revokedAt: new Date() } });
    return potId(
      (await (await potCol('potcasts_host_invitations')).findOne({ _id: id }))!,
    );
  }

  static async findHostById(id: string) {
    const row = await (await potCol('potcasts_host_invitations')).findOne({ _id: id });
    return row ? potId(row) : null;
  }

  static async findHostJoinBySession(tokenHash: string) {
    const session = await (await potCol('potcasts_host_sessions')).findOne({ tokenHash });
    if (!session) return null;
    const identity = await (
      await potCol('potcasts_host_identities')
    ).findOne({
      _id: session.hostIdentityId,
    });
    const join = identity
      ? await (
          await potCol('potcasts_host_join_requests')
        ).findOne({
          hostIdentityId: identity._id,
        })
      : null;
    const episode = join
      ? await (await potCol('potcasts_episodes')).findOne({ _id: join.episodeId })
      : null;
    return {
      ...potId(session),
      hostIdentity: identity
        ? {
            ...potId(identity),
            joinRequest: join
              ? {
                  ...potId(join),
                  episode: episode
                    ? {
                        id: String(episode._id),
                        title: episode.title,
                        scheduledAt: episode.scheduledAt,
                        status: episode.status,
                      }
                    : null,
                }
              : null,
          }
        : null,
    };
  }

  static async enterHostWaiting(input: {
    episodeId: string;
    invitationId: string;
    kind: 'REGISTERED' | 'EXTERNAL';
    userId: string | null;
    displayName: string;
    contactEmail: string | null;
    sessionHash: string;
    sessionExpiresAt: Date;
  }) {
    let joinId = '';
    await withMongoTransaction(async (session) => {
      await (
        await potCol('potcasts_episodes')
      ).findOneAndUpdate(
        { _id: input.episodeId },
        { $set: { updatedAt: new Date() } },
        { session },
      );
      const active = await (
        await potCol('potcasts_host_join_requests')
      ).countDocuments(
        {
          episodeId: input.episodeId,
          status: { $in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
        },
        { session },
      );
      if (active > 0) throw new ConflictError('This episode already has a host');
      const claimed = await (
        await potCol('potcasts_host_invitations')
      ).updateMany(
        { _id: input.invitationId, acceptedAt: null, revokedAt: null },
        { $set: { acceptedAt: new Date() } },
        { session },
      );
      if (claimed.modifiedCount !== 1) {
        throw new ConflictError('This invitation can no longer be used');
      }
      const invitation = await (
        await potCol('potcasts_host_invitations')
      ).findOne({ _id: input.invitationId }, { session });
      const identityId = randomUUID();
      await (
        await potCol('potcasts_host_identities')
      ).insertOne(
        {
          _id: identityId,
          episodeId: input.episodeId,
          kind: input.kind,
          userId: input.userId,
          displayName: potcastsWaitingDisplayName(
            invitation?.displayName as string | null,
            input.displayName,
          ),
          contactEmail: input.contactEmail,
        },
        { session },
      );
      await (
        await potCol('potcasts_host_invitations')
      ).updateOne(
        { _id: input.invitationId },
        { $set: { hostIdentityId: identityId } },
        { session },
      );
      joinId = randomUUID();
      await (
        await potCol('potcasts_host_join_requests')
      ).insertOne(
        {
          _id: joinId,
          episodeId: input.episodeId,
          hostIdentityId: identityId,
          invitationId: input.invitationId,
          status: PotcastsJoinStatus.WAITING,
          createdAt: new Date(),
        },
        { session },
      );
      await (
        await potCol('potcasts_host_sessions')
      ).insertOne(
        {
          _id: randomUUID(),
          hostIdentityId: identityId,
          tokenHash: input.sessionHash,
          expiresAt: input.sessionExpiresAt,
        },
        { session },
      );
    });
    return this.findHostJoinByInvitation(
      (await (await potCol('potcasts_host_join_requests')).findOne({ _id: joinId }))!
        .invitationId as string,
    );
  }

  static async decideHost(input: {
    joinId: string;
    status: 'APPROVED' | 'REJECTED';
    approverUserId: string;
    reason: string | null;
  }) {
    return withMongoTransaction(async (session) => {
      const current = await (
        await potCol('potcasts_host_join_requests')
      ).findOne({ _id: input.joinId }, { session });
      if (!current || current.status !== PotcastsJoinStatus.WAITING) return null;
      const episode = await (
        await potCol('potcasts_episodes')
      ).findOne({ _id: current.episodeId }, { session });
      if (!episode || episode.status !== PotcastsEpisodeStatus.SCHEDULED) {
        throw new ConflictError('This episode is not open');
      }
      const identity = current.hostIdentityId
        ? await (
            await potCol('potcasts_host_identities')
          ).findOne({ _id: current.hostIdentityId }, { session })
        : null;
      const changed = await (
        await potCol('potcasts_host_join_requests')
      ).updateMany(
        { _id: input.joinId, status: PotcastsJoinStatus.WAITING },
        {
          $set: {
            status: input.status,
            approverUserId: input.approverUserId,
            approverKind: 'ADMIN',
            reason: input.reason,
            decidedAt: new Date(),
          },
        },
        { session },
      );
      if (changed.modifiedCount !== 1) return null;
      if (input.status === 'APPROVED' && identity?.userId) {
        if (episode.hostUserId && episode.hostUserId !== identity.userId) {
          throw new ConflictError('episode already has a host');
        }
        await (
          await potCol('potcasts_episodes')
        ).updateOne(
          { _id: current.episodeId },
          { $set: { hostUserId: identity.userId } },
          { session },
        );
      }
      return this.findHostJoinByInvitation(String(current.invitationId));
    });
  }

  static async recordNotice(input: {
    userId: string;
    episodeId: string;
    kind: string;
    message: string;
  }) {
    const existing = await (
      await potCol('potcasts_episode_notices')
    ).findOne({
      userId: input.userId,
      episodeId: input.episodeId,
      kind: input.kind,
    });
    const kept = keepExistingInviteNotice(existing ? potId(existing) : null, input.kind);
    if (kept) return kept;
    const doc = { _id: randomUUID(), ...input, readAt: null, createdAt: new Date() };
    await (await potCol('potcasts_episode_notices')).insertOne(doc);
    return potId(doc);
  }

  static async listNotices(userId: string, take: number) {
    const rows = await (
      await potCol('potcasts_episode_notices')
    )
      .find({ userId })
      .sort({ createdAt: -1, _id: -1 })
      .limit(take)
      .toArray();
    return rows.map((row) => potId(row));
  }

  static countUnreadNotices(userId: string) {
    return potCol('potcasts_episode_notices').then((col) =>
      col.countDocuments({ userId, readAt: null }),
    );
  }

  static async markNoticeRead(userId: string, id: string) {
    const result = await (
      await potCol('potcasts_episode_notices')
    ).updateMany({ _id: id, userId, readAt: null }, { $set: { readAt: new Date() } });
    return { count: result.modifiedCount };
  }

  static async findNotice(userId: string, id: string) {
    const row = await (
      await potCol('potcasts_episode_notices')
    ).findOne({ _id: id, userId });
    return row ? { id: String(row._id) } : null;
  }

  static async markAllNoticesRead(userId: string) {
    const result = await (
      await potCol('potcasts_episode_notices')
    ).updateMany({ userId, readAt: null }, { $set: { readAt: new Date() } });
    return { count: result.modifiedCount };
  }
}

export function keepExistingInviteNotice<T>(existing: T | null, kind: string): T | null {
  if (!existing) return null;
  if (
    kind === 'HOST_INVITED' ||
    kind === 'GUEST_INVITED' ||
    kind === 'HOST_JOIN_READY' ||
    kind === 'GUEST_JOIN_READY'
  ) {
    return existing;
  }
  return null;
}

export function isMissingHostSeatStorage(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    ((error as { code?: number }).code === 26 ||
      (error as { code?: string }).code === 'P2021')
  );
}
