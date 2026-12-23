import { randomUUID } from 'node:crypto';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import { potCol, userBrief } from './potcasts-mongo.js';

export class PotcastsJoinWindowRepository {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static async listDue(earliest: Date, readyAt: Date): Promise<any[]> {
    const episodes = await (
      await potCol('potcasts_episodes')
    )
      .find({
        status: 'SCHEDULED',
        scheduledAt: { $gte: earliest, $lte: readyAt },
      })
      .limit(100)
      .toArray();
    return Promise.all(
      episodes.map(async (episode) => {
        const [host, liveSession, hostJoinRequests, joinRequests] = await Promise.all([
          userBrief(episode.hostUserId as string | null),
          (await potCol('potcasts_live_sessions')).findOne({ episodeId: episode._id }),
          (await potCol('potcasts_host_join_requests'))
            .find({ episodeId: episode._id, status: 'APPROVED' })
            .toArray(),
          (await potCol('potcasts_join_requests'))
            .find({ episodeId: episode._id, status: 'APPROVED' })
            .toArray(),
        ]);
        return {
          id: String(episode._id),
          title: episode.title,
          scheduledAt: episode.scheduledAt,
          status: episode.status,
          hostUserId: episode.hostUserId ?? null,
          host,
          liveSession: liveSession ? { status: liveSession.status } : null,
          hostJoinRequests: await Promise.all(
            hostJoinRequests.map(async (row) => {
              const identity = row.hostIdentityId
                ? await (
                    await potCol('potcasts_host_identities')
                  ).findOne({
                    _id: row.hostIdentityId,
                  })
                : null;
              const invitation = row.invitationId
                ? await (
                    await potCol('potcasts_host_invitations')
                  ).findOne({
                    _id: row.invitationId,
                  })
                : null;
              return {
                hostIdentity: identity
                  ? {
                      userId: identity.userId ?? null,
                      displayName: identity.displayName,
                      contactEmail: identity.contactEmail,
                      user: await userBrief(identity.userId as string | null),
                    }
                  : null,
                invitation: invitation
                  ? {
                      acceptedAt: invitation.acceptedAt ?? null,
                      revokedAt: invitation.revokedAt ?? null,
                      inviteEmail: invitation.inviteEmail ?? null,
                      boundUserId: invitation.boundUserId ?? null,
                    }
                  : null,
              };
            }),
          ),
          joinRequests: await Promise.all(
            joinRequests.map(async (row) => {
              const identity = row.guestIdentityId
                ? await (
                    await potCol('potcasts_guest_identities')
                  ).findOne({
                    _id: row.guestIdentityId,
                  })
                : null;
              const invitation = row.invitationId
                ? await (
                    await potCol('potcasts_invitations')
                  ).findOne({ _id: row.invitationId })
                : null;
              return {
                guestIdentity: identity
                  ? {
                      userId: identity.userId ?? null,
                      displayName: identity.displayName,
                      contactEmail: identity.contactEmail,
                      user: await userBrief(identity.userId as string | null),
                    }
                  : null,
                invitation: invitation
                  ? {
                      acceptedAt: invitation.acceptedAt ?? null,
                      revokedAt: invitation.revokedAt ?? null,
                      inviteEmail: invitation.inviteEmail ?? null,
                      boundUserId: invitation.boundUserId ?? null,
                    }
                  : null,
              };
            }),
          ),
        };
      }),
    );
  }

  static async claim(input: {
    episodeId: string;
    seat: 'HOST' | 'GUEST';
    channel: 'EMAIL' | 'IN_APP';
    recipientKey: string;
    kind: string;
  }): Promise<boolean> {
    try {
      await (
        await potCol('potcasts_delivery_claims')
      ).insertOne({
        _id: randomUUID(),
        ...input,
        createdAt: new Date(),
      });
      return true;
    } catch (error) {
      if (isDuplicateKeyError(error)) return false;
      throw error;
    }
  }

  static async release(input: {
    episodeId: string;
    seat: 'HOST' | 'GUEST';
    channel: 'EMAIL' | 'IN_APP';
    recipientKey: string;
    kind: string;
  }) {
    const result = await (await potCol('potcasts_delivery_claims')).deleteMany(input);
    return { count: result.deletedCount };
  }
}
