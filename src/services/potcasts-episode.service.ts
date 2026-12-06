import { PotcastsEpisodeStatus } from '@prisma/client';
import { PotcastsEpisodeRepository } from '../repositories/potcasts-episode.repository.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/response.js';
import { episodeWorkflowStatus } from './potcasts-workflow.js';

/** ponytail: 24h ceiling, raise when a product duration limit exists. */
export const EPISODE_DURATION_MAX_MINUTES = 1440;
export const EPISODE_TITLE_MAX = 160;
export const EPISODE_DESCRIPTION_MAX = 4000;

export function assertEpisodeText(
  title: string,
  description?: string | null,
): {
  title: string;
  description: string | null;
} {
  const trimmed = title.trim();
  if (!trimmed) throw new ValidationError('A title is required');
  if (trimmed.length > EPISODE_TITLE_MAX) {
    throw new ValidationError(`Title must be at most ${EPISODE_TITLE_MAX} characters`);
  }
  if (description == null || description.trim() === '') {
    return { title: trimmed, description: null };
  }
  const body = description.trim();
  if (body.length > EPISODE_DESCRIPTION_MAX) {
    throw new ValidationError(
      `Description must be at most ${EPISODE_DESCRIPTION_MAX} characters`,
    );
  }
  return { title: trimmed, description: body };
}

export function assertSchedule(scheduledAt: Date, durationMinutes: number): void {
  if (!(scheduledAt instanceof Date) || Number.isNaN(scheduledAt.getTime())) {
    throw new ValidationError('Scheduled time is invalid');
  }
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 1 ||
    durationMinutes > EPISODE_DURATION_MAX_MINUTES
  ) {
    throw new ValidationError(
      `Duration must be a whole number of minutes from 1 to ${EPISODE_DURATION_MAX_MINUTES}`,
    );
  }
}

export function assertScheduled(status: PotcastsEpisodeStatus): void {
  if (status !== PotcastsEpisodeStatus.SCHEDULED) {
    throw new ConflictError('A cancelled episode cannot be changed');
  }
}

function withWorkflow<
  T extends { status: string; scheduledAt: Date; liveSession: { status: string } | null },
>(episode: T) {
  const { liveSession, ...rest } = episode;
  return {
    ...rest,
    workflowStatus: episodeWorkflowStatus({
      episodeStatus: episode.status,
      scheduledAt: episode.scheduledAt,
      sessionStatus: liveSession?.status ?? null,
      now: new Date(),
    }),
  };
}

export class PotcastsEpisodeService {
  static async list() {
    const rows = await PotcastsEpisodeRepository.list();
    return rows.map((row) => withWorkflow(row));
  }

  static async get(episodeId: string) {
    const episode = await PotcastsEpisodeRepository.findById(episodeId);
    if (!episode) throw new NotFoundError('Episode not found');
    return withWorkflow(episode);
  }

  static listEligibleHosts() {
    return PotcastsEpisodeRepository.listEligibleHosts();
  }

  static async create(
    adminId: string,
    input: {
      title: string;
      description?: string | null;
      scheduledAt: Date;
      durationMinutes: number;
    },
  ) {
    const text = assertEpisodeText(input.title, input.description);
    assertSchedule(input.scheduledAt, input.durationMinutes);
    return PotcastsEpisodeRepository.create({
      ...text,
      scheduledAt: input.scheduledAt,
      durationMinutes: input.durationMinutes,
      createdById: adminId,
    });
  }

  static async update(
    adminId: string,
    episodeId: string,
    input: {
      title: string;
      description?: string | null;
      scheduledAt: Date;
      durationMinutes: number;
    },
  ) {
    const episode = await this.get(episodeId);
    assertScheduled(episode.status);
    const text = assertEpisodeText(input.title, input.description);
    assertSchedule(input.scheduledAt, input.durationMinutes);
    return PotcastsEpisodeRepository.update({
      episodeId,
      actorUserId: adminId,
      ...text,
      scheduledAt: input.scheduledAt,
      durationMinutes: input.durationMinutes,
    });
  }

  static async cancel(adminId: string, episodeId: string, reason: string) {
    const note = reason.trim();
    if (!note) throw new ValidationError('A cancellation reason is required');
    const episode = await this.get(episodeId);
    assertScheduled(episode.status);
    return PotcastsEpisodeRepository.cancel({
      episodeId,
      actorUserId: adminId,
      hostUserId: episode.hostUserId,
      reason: note,
    });
  }

  static async assignHost(adminId: string, episodeId: string, hostUserId: string) {
    void adminId;
    void episodeId;
    void hostUserId;
    throw new ConflictError('Assign a host by email invitation');
  }
}
