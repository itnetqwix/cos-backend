export const JOIN_LEAD_MS = 5 * 60 * 1000;

export const RECORDING_NOTICE =
  'This session is being recorded. Your audio and video will be recorded, and the recording may be published by the Admin.';

export type ParticipantWorkflow =
  | 'INVITED'
  | 'ACCEPTED_WAITING_APPROVAL'
  | 'APPROVED_WAITING_TO_JOIN'
  | 'READY_TO_JOIN'
  | 'LIVE'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'REJECTED'
  | 'REVOKED';

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isEpisodeExpired(input: {
  scheduledAt: Date;
  now: Date;
  sessionStatus: string | null;
}): boolean {
  if (input.sessionStatus === 'LIVE' || input.sessionStatus === 'ENDED') return false;
  return utcDay(input.scheduledAt) < utcDay(input.now);
}

export function joinWindowOpen(scheduledAt: Date, now: Date): boolean {
  return now.getTime() >= scheduledAt.getTime() - JOIN_LEAD_MS;
}

export function participantWorkflow(input: {
  invitationStatus: string;
  joinStatus: string | null;
  episodeStatus: string;
  scheduledAt: Date;
  sessionStatus: string | null;
  now: Date;
}): ParticipantWorkflow {
  if (input.joinStatus === 'REJECTED') return 'REJECTED';
  if (input.invitationStatus === 'revoked') return 'REVOKED';
  if (input.sessionStatus === 'ENDED') return 'COMPLETED';
  if (input.sessionStatus === 'LIVE') return 'LIVE';
  if (input.episodeStatus === 'CANCELLED') return 'EXPIRED';
  if (
    isEpisodeExpired({
      scheduledAt: input.scheduledAt,
      now: input.now,
      sessionStatus: input.sessionStatus,
    })
  ) {
    return 'EXPIRED';
  }
  if (input.invitationStatus === 'expired') return 'EXPIRED';
  const approved =
    input.joinStatus === 'APPROVED' || input.invitationStatus === 'assigned';
  if (approved) {
    return joinWindowOpen(input.scheduledAt, input.now)
      ? 'READY_TO_JOIN'
      : 'APPROVED_WAITING_TO_JOIN';
  }
  if (input.invitationStatus === 'accepted' || input.joinStatus === 'WAITING') {
    return 'ACCEPTED_WAITING_APPROVAL';
  }
  return 'INVITED';
}

export function joinAllowed(status: ParticipantWorkflow): boolean {
  return status === 'READY_TO_JOIN' || status === 'LIVE';
}

export function episodeWorkflowStatus(input: {
  episodeStatus: string;
  scheduledAt: Date;
  sessionStatus: string | null;
  now: Date;
}): string {
  if (input.episodeStatus === 'CANCELLED') return 'CANCELLED';
  if (input.sessionStatus === 'ENDED') return 'COMPLETED';
  if (input.sessionStatus === 'LIVE') return 'LIVE';
  if (
    isEpisodeExpired({
      scheduledAt: input.scheduledAt,
      now: input.now,
      sessionStatus: input.sessionStatus,
    })
  ) {
    return 'EXPIRED';
  }
  return input.episodeStatus;
}
