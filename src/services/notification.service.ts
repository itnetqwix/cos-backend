import { NotificationType } from '@prisma/client';
import { NotificationRepository } from '../repositories/notification.repository.js';
import { PotcastsInvitationRepository } from '../repositories/potcasts-invitation.repository.js';
import { logger } from '../utils/logger.js';
import { NotFoundError } from '../utils/response.js';

/**
 * In-app notifications for moderation events.
 *
 * A failed write is logged and does not roll back the upload or moderation
 * decision that already succeeded. Duplicates for the same user, type, and
 * submission are skipped by the unique key.
 *
 * Creators are also notified when an admin deletes their submission; the
 * admin's reason is included in the body.
 *
 * Retention, email delivery, and notifications for reject or flag are
 * NOT SPECIFIED and not implemented.
 */

export interface VisibleNotification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  submissionId: string | null;
  episodeId: string | null;
  readAt: Date | null;
  createdAt: Date;
}

const LIST_LIMIT = 30;

interface SubmissionRef {
  id: string;
  title: string;
  creatorId: string;
  contest: { title: string };
}

function episodeTitle(kind: string): string {
  if (kind === 'HOST_INVITED' || kind === 'GUEST_INVITED') return 'Podcast invitation';
  if (kind === 'HOST_JOIN_READY' || kind === 'GUEST_JOIN_READY')
    return 'Episode ready to join';
  if (kind === 'ASSIGNED') return 'Host assignment';
  if (kind === 'CANCELLED') return 'Episode cancelled';
  return 'POTCasts';
}

export interface NotificationList {
  items: VisibleNotification[];
  unreadCount: number;
}

export class NotificationService {
  static async notifySubmissionPendingReview(submission: SubmissionRef): Promise<void> {
    try {
      const adminIds = await NotificationRepository.listAdminIds();
      await NotificationRepository.createMany(
        adminIds.map((userId) => ({
          userId,
          type: NotificationType.SUBMISSION_PENDING_REVIEW,
          title: 'Video awaiting approval',
          body: `"${submission.title}" was submitted to ${submission.contest.title} and is awaiting review.`,
          submissionId: submission.id,
        })),
      );
    } catch (error) {
      logger.error('pending review notification failed', error);
    }
  }

  static async notifySubmissionApproved(submission: SubmissionRef): Promise<void> {
    try {
      await NotificationRepository.createMany([
        {
          userId: submission.creatorId,
          type: NotificationType.SUBMISSION_APPROVED,
          title: 'Video approved',
          body: `"${submission.title}" was approved and is now live in ${submission.contest.title}.`,
          submissionId: submission.id,
        },
      ]);
    } catch (error) {
      logger.error('approval notification failed', error);
    }
  }

  static async notifySubmissionDeleted(
    submission: SubmissionRef,
    reason: string,
  ): Promise<void> {
    try {
      await NotificationRepository.createMany([
        {
          userId: submission.creatorId,
          type: NotificationType.SUBMISSION_DELETED,
          title: 'Video deleted',
          body: `"${submission.title}" was removed from ${submission.contest.title} by an admin. Reason: ${reason}`,
          submissionId: submission.id,
        },
      ]);
    } catch (error) {
      logger.error('deletion notification failed', error);
    }
  }

  static async list(userId: string): Promise<NotificationList> {
    const [contestItems, contestUnread, episodeItems, episodeUnread] = await Promise.all([
      NotificationRepository.listForUser(userId, LIST_LIMIT),
      NotificationRepository.countUnread(userId),
      PotcastsInvitationRepository.listNotices(userId, LIST_LIMIT),
      PotcastsInvitationRepository.countUnreadNotices(userId),
    ]);
    const items = [
      ...contestItems.map((row): VisibleNotification => ({
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body,
        submissionId: row.submissionId,
        episodeId: null,
        readAt: row.readAt,
        createdAt: row.createdAt,
      })),
      ...episodeItems.map((row): VisibleNotification => ({
        id: row.id,
        type: row.kind,
        title: episodeTitle(row.kind),
        body: row.message,
        submissionId: null,
        episodeId: row.episodeId,
        readAt: row.readAt,
        createdAt: row.createdAt,
      })),
    ]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, LIST_LIMIT);
    return { items, unreadCount: contestUnread + episodeUnread };
  }

  static async markRead(userId: string, id: string): Promise<void> {
    const contest = await NotificationRepository.markRead(userId, id);
    if (contest.count > 0 || (await NotificationRepository.exists(userId, id))) return;
    const episode = await PotcastsInvitationRepository.markNoticeRead(userId, id);
    if (episode.count > 0 || (await PotcastsInvitationRepository.findNotice(userId, id)))
      return;
    throw new NotFoundError('Notification not found');
  }

  static async markAllRead(userId: string): Promise<void> {
    await NotificationRepository.markAllRead(userId);
    await PotcastsInvitationRepository.markAllNoticesRead(userId);
  }
}
