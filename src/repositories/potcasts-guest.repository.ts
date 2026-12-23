import { randomUUID } from 'node:crypto';
import { PotcastsEpisodeStatus, PotcastsJoinStatus } from '@prisma/client';
import { ConflictError } from '../utils/response.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { potCol, potId, userBrief } from './potcasts-mongo.js';

export function potcastsWaitingDisplayName(
  stored: string | null | undefined,
  submitted: string,
): string {
  const kept = stored?.trim();
  return kept || submitted;
}

async function hydrateJoin(id: string) {
  const row = await (await potCol('potcasts_join_requests')).findOne({ _id: id });
  if (!row) return null;
  const [guestIdentity, invitation, approver, episode] = await Promise.all([
    row.guestIdentityId
      ? (await potCol('potcasts_guest_identities')).findOne({ _id: row.guestIdentityId })
      : null,
    row.invitationId
      ? (await potCol('potcasts_invitations')).findOne({ _id: row.invitationId })
      : null,
    userBrief(row.approverUserId as string | null),
    (await potCol('potcasts_episodes')).findOne({ _id: row.episodeId }),
  ]);
  return {
    ...potId(row),
    guestIdentity: guestIdentity ? potId(guestIdentity) : null,
    invitation: invitation
      ? {
          id: String(invitation._id),
          kind: invitation.kind,
          boundUserId: invitation.boundUserId ?? null,
          expiresAt: invitation.expiresAt,
          acceptedAt: invitation.acceptedAt ?? null,
          revokedAt: invitation.revokedAt ?? null,
        }
      : null,
    approver: approver ? { id: approver.id, name: approver.name } : null,
    episode: episode
      ? {
          id: String(episode._id),
          status: episode.status,
          hostUserId: episode.hostUserId ?? null,
          title: episode.title,
        }
      : null,
  };
}

export class PotcastsGuestRepository {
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

  static async findUser(id: string) {
    const row = await (await potCol('users')).findOne({ _id: id });
    if (!row) return null;
    return { id: String(row._id), name: row.name, email: row.email, role: row.role };
  }

  static async findOpenInvitation(episodeId: string) {
    const row = await (
      await potCol('potcasts_invitations')
    ).findOne({
      episodeId,
      acceptedAt: null,
      revokedAt: null,
    });
    return row ? potId(row) : null;
  }

  static async findLatestJoin(episodeId: string) {
    const row = await (
      await potCol('potcasts_join_requests')
    ).findOne({ episodeId }, { sort: { createdAt: -1 } });
    return row ? hydrateJoin(String(row._id)) : null;
  }

  static async findActiveJoin(episodeId: string) {
    const row = await (
      await potCol('potcasts_join_requests')
    ).findOne({
      episodeId,
      status: { $in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
    });
    return row ? hydrateJoin(String(row._id)) : null;
  }

  static async createInvitation(input: Record<string, unknown>) {
    const doc = { _id: randomUUID(), ...input, createdAt: new Date() };
    await (await potCol('potcasts_invitations')).insertOne(doc);
    return potId(doc);
  }

  static async rotateInvitation(id: string, tokenHash: string, expiresAt: Date) {
    await (
      await potCol('potcasts_invitations')
    ).updateOne({ _id: id }, { $set: { tokenHash, expiresAt, rotatedAt: new Date() } });
    return potId((await (await potCol('potcasts_invitations')).findOne({ _id: id }))!);
  }

  static async findInvitationForEpisode(id: string, episodeId: string) {
    const row = await (
      await potCol('potcasts_invitations')
    ).findOne({ _id: id, episodeId });
    return row ? potId(row) : null;
  }

  static async revokeInvitation(id: string) {
    await (
      await potCol('potcasts_invitations')
    ).updateOne({ _id: id }, { $set: { revokedAt: new Date() } });
    return potId((await (await potCol('potcasts_invitations')).findOne({ _id: id }))!);
  }

  static async findInvitationById(id: string) {
    const row = await (await potCol('potcasts_invitations')).findOne({ _id: id });
    return row ? potId(row) : null;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static async listGuestAssignments(userId: string): Promise<any[]> {
    const rows = await (
      await potCol('potcasts_invitations')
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
          await potCol('potcasts_join_requests')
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

  static async findGuestJoinByInvitation(invitationId: string) {
    const row = await (await potCol('potcasts_join_requests')).findOne({ invitationId });
    if (!row) return null;
    const guestIdentity = row.guestIdentityId
      ? await (
          await potCol('potcasts_guest_identities')
        ).findOne({ _id: row.guestIdentityId })
      : null;
    return { ...potId(row), guestIdentity: guestIdentity ? potId(guestIdentity) : null };
  }

  static async findInvitationByHash(tokenHash: string) {
    const row = await (await potCol('potcasts_invitations')).findOne({ tokenHash });
    return row ? potId(row) : null;
  }

  static async findInvitationPreview(tokenHash: string) {
    const row = await (await potCol('potcasts_invitations')).findOne({ tokenHash });
    if (!row) return null;
    const episode = await (
      await potCol('potcasts_episodes')
    ).findOne({ _id: row.episodeId });
    const join = await (
      await potCol('potcasts_join_requests')
    ).findOne({ invitationId: row._id });
    const identity = join?.guestIdentityId
      ? await (
          await potCol('potcasts_guest_identities')
        ).findOne({ _id: join.guestIdentityId })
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
            guestIdentity: identity ? { displayName: identity.displayName } : null,
          }
        : null,
    };
  }

  static async listForEpisode(episodeId: string) {
    const rows = await (
      await potCol('potcasts_invitations')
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
      createdAt: row.createdAt,
    }));
  }

  static async enterWaiting(input: {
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
      const episode = await (
        await potCol('potcasts_episodes')
      ).findOne({ _id: input.episodeId }, { session });
      if (!episode || episode.status !== PotcastsEpisodeStatus.SCHEDULED) {
        throw new ConflictError('This episode is not open for guests');
      }
      const active = await (
        await potCol('potcasts_join_requests')
      ).countDocuments(
        {
          episodeId: input.episodeId,
          status: { $in: [PotcastsJoinStatus.WAITING, PotcastsJoinStatus.APPROVED] },
        },
        { session },
      );
      if (active > 0) throw new ConflictError('This episode already has a guest');
      const claimed = await (
        await potCol('potcasts_invitations')
      ).updateMany(
        { _id: input.invitationId, acceptedAt: null, revokedAt: null },
        { $set: { acceptedAt: new Date() } },
        { session },
      );
      if (claimed.modifiedCount !== 1) {
        throw new ConflictError('This invitation can no longer be used');
      }
      const invitation = await (
        await potCol('potcasts_invitations')
      ).findOne({ _id: input.invitationId }, { session });
      const identityId = randomUUID();
      await (
        await potCol('potcasts_guest_identities')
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
          createdAt: new Date(),
        },
        { session },
      );
      await (
        await potCol('potcasts_invitations')
      ).updateOne(
        { _id: input.invitationId },
        { $set: { guestIdentityId: identityId } },
        { session },
      );
      joinId = randomUUID();
      await (
        await potCol('potcasts_join_requests')
      ).insertOne(
        {
          _id: joinId,
          episodeId: input.episodeId,
          guestIdentityId: identityId,
          invitationId: input.invitationId,
          status: PotcastsJoinStatus.WAITING,
          createdAt: new Date(),
        },
        { session },
      );
      await (
        await potCol('potcasts_guest_sessions')
      ).insertOne(
        {
          _id: randomUUID(),
          guestIdentityId: identityId,
          tokenHash: input.sessionHash,
          expiresAt: input.sessionExpiresAt,
        },
        { session },
      );
    });
    return hydrateJoin(joinId);
  }

  static async findJoinBySession(tokenHash: string) {
    const session = await (
      await potCol('potcasts_guest_sessions')
    ).findOne({ tokenHash });
    if (!session) return null;
    const identity = await (
      await potCol('potcasts_guest_identities')
    ).findOne({
      _id: session.guestIdentityId,
    });
    const join = identity
      ? await (
          await potCol('potcasts_join_requests')
        ).findOne({ guestIdentityId: identity._id })
      : null;
    return {
      ...potId(session),
      guestIdentity: identity
        ? {
            ...potId(identity),
            joinRequest: join ? await hydrateJoin(String(join._id)) : null,
          }
        : null,
    };
  }

  static findJoinById(id: string) {
    return hydrateJoin(id);
  }

  static async decide(input: {
    joinId: string;
    status: 'APPROVED' | 'REJECTED';
    approverUserId: string;
    approverKind: 'HOST' | 'ADMIN';
    reason: string | null;
  }) {
    return withMongoTransaction(async (session) => {
      const current = await (
        await potCol('potcasts_join_requests')
      ).findOne({ _id: input.joinId }, { session });
      if (!current) return null;
      await (
        await potCol('potcasts_episodes')
      ).findOneAndUpdate(
        { _id: current.episodeId },
        { $set: { updatedAt: new Date() } },
        { session },
      );
      const changed = await (
        await potCol('potcasts_join_requests')
      ).updateMany(
        { _id: input.joinId, status: PotcastsJoinStatus.WAITING },
        {
          $set: {
            status: input.status,
            approverUserId: input.approverUserId,
            approverKind: input.approverKind,
            reason: input.reason,
            decidedAt: new Date(),
          },
        },
        { session },
      );
      if (changed.modifiedCount !== 1)
        throw new ConflictError('This guest is no longer waiting');
      return hydrateJoin(input.joinId);
    });
  }

  static async listHostWaiting(hostUserId: string) {
    const episodes = await (
      await potCol('potcasts_episodes')
    )
      .find({ hostUserId, status: PotcastsEpisodeStatus.SCHEDULED })
      .toArray();
    const ids = episodes.map((row) => String(row._id));
    if (ids.length === 0) return [];
    const rows = await (
      await potCol('potcasts_join_requests')
    )
      .find({ status: PotcastsJoinStatus.WAITING, episodeId: { $in: ids } })
      .sort({ createdAt: 1 })
      .toArray();
    return Promise.all(rows.map((row) => hydrateJoin(String(row._id))));
  }
}
