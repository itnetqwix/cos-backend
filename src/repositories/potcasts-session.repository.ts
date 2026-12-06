import {
  PotcastsConsentParticipant,
  PotcastsLiveSessionStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '../config/database.js';

const sessionInclude = {
  consents: true,
  episode: { select: { id: true, title: true, status: true, hostUserId: true } },
} satisfies Prisma.PotcastsLiveSessionInclude;

export class PotcastsSessionRepository {
  static findEpisode(id: string) {
    return prisma.potcastsEpisode.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        status: true,
        hostUserId: true,
        scheduledAt: true,
      },
    });
  }

  static findApprovedGuest(episodeId: string) {
    return prisma.potcastsJoinRequest.findFirst({
      where: { episodeId, status: 'APPROVED' },
      include: { guestIdentity: true },
    });
  }

  static findApprovedHost(episodeId: string) {
    return prisma.potcastsHostJoinRequest.findFirst({
      where: { episodeId, status: 'APPROVED' },
      include: { hostIdentity: true },
    });
  }

  static findPendingHost(episodeId: string) {
    return prisma.potcastsHostJoinRequest.findFirst({
      where: { episodeId, status: 'WAITING' },
      select: { id: true },
    });
  }

  static findByEpisode(episodeId: string) {
    return prisma.potcastsLiveSession.findUnique({
      where: { episodeId },
      include: sessionInclude,
    });
  }

  static create(episodeId: string) {
    return prisma.potcastsLiveSession.create({
      data: { episodeId, status: PotcastsLiveSessionStatus.PREPARING },
      include: sessionInclude,
    });
  }

  static acceptConsent(input: {
    sessionId: string;
    participantKey: string;
    participantKind: PotcastsConsentParticipant;
    consentVersion: string;
  }) {
    return prisma.potcastsConsent.upsert({
      where: {
        sessionId_participantKey_consentVersion: {
          sessionId: input.sessionId,
          participantKey: input.participantKey,
          consentVersion: input.consentVersion,
        },
      },
      create: { ...input, acceptedAt: new Date() },
      update: {},
    });
  }

  static setStatus(input: {
    episodeId: string;
    from: PotcastsLiveSessionStatus[];
    status: PotcastsLiveSessionStatus;
    livekitRoomName?: string | null;
    startedAt?: Date | null;
    endedAt?: Date | null;
  }) {
    return prisma.potcastsLiveSession.updateMany({
      where: { episodeId: input.episodeId, status: { in: input.from } },
      data: {
        status: input.status,
        ...(input.livekitRoomName !== undefined
          ? { livekitRoomName: input.livekitRoomName }
          : {}),
        ...(input.startedAt !== undefined ? { startedAt: input.startedAt } : {}),
        ...(input.endedAt !== undefined ? { endedAt: input.endedAt } : {}),
      },
    });
  }

  static markSeatEnded(episodeId: string, seat: 'host' | 'guest') {
    const now = new Date();
    if (seat === 'host') {
      return prisma.potcastsLiveSession.updateMany({
        where: { episodeId, hostEndedAt: null },
        data: { hostEndedAt: now },
      });
    }
    return prisma.potcastsLiveSession.updateMany({
      where: { episodeId, guestEndedAt: null },
      data: { guestEndedAt: now },
    });
  }
}
