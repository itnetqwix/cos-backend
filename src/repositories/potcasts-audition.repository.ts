import { PotcastsAuditionStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';

const applicationInclude = {
  materials: { orderBy: { createdAt: 'asc' as const } },
  audits: { orderBy: { createdAt: 'asc' as const } },
  applicant: { select: { id: true, name: true, email: true } },
  contest: {
    select: { id: true, title: true, isWinnersFinalized: true, winnersFinalizedAt: true },
  },
  eligibility: true,
} satisfies Prisma.PotcastsAuditionApplicationInclude;

export type PotcastsApplicationRecord = Prisma.PotcastsAuditionApplicationGetPayload<{
  include: typeof applicationInclude;
}>;

export class PotcastsAuditionRepository {
  static listFinalizedContests() {
    return prisma.contest.findMany({
      where: { isWinnersFinalized: true },
      select: {
        id: true,
        title: true,
        isWinnersFinalized: true,
        winnersFinalizedAt: true,
        winnersData: true,
      },
    });
  }

  static listForApplicant(applicantId: string) {
    return prisma.potcastsAuditionApplication.findMany({
      where: { applicantId },
      include: applicationInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  static listNotices(userId: string) {
    return prisma.potcastsAuditionNotice.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  static findByApplicantContest(applicantId: string, contestId: string) {
    return prisma.potcastsAuditionApplication.findUnique({
      where: { applicantId_contestId: { applicantId, contestId } },
      include: applicationInclude,
    });
  }

  static findById(id: string) {
    return prisma.potcastsAuditionApplication.findUnique({
      where: { id },
      include: applicationInclude,
    });
  }

  static hasEligibility(userId: string) {
    return prisma.potcastsHostEligibility
      .findUnique({ where: { userId }, select: { id: true } })
      .then((row) => Boolean(row));
  }

  static create(input: { applicantId: string; contestId: string; statement: string }) {
    return prisma.potcastsAuditionApplication.create({
      data: {
        applicantId: input.applicantId,
        contestId: input.contestId,
        statement: input.statement,
        status: PotcastsAuditionStatus.SUBMITTED,
        audits: {
          create: {
            actorUserId: input.applicantId,
            previousStatus: PotcastsAuditionStatus.SUBMITTED,
            newStatus: PotcastsAuditionStatus.SUBMITTED,
            action: 'SUBMIT',
          },
        },
      },
      include: applicationInclude,
    });
  }

  static resubmit(input: {
    applicationId: string;
    actorUserId: string;
    statement: string;
    previousStatus: PotcastsAuditionStatus;
  }) {
    return prisma.potcastsAuditionApplication.update({
      where: { id: input.applicationId },
      data: {
        statement: input.statement,
        status: PotcastsAuditionStatus.SUBMITTED,
        feedback: null,
        audits: {
          create: {
            actorUserId: input.actorUserId,
            previousStatus: input.previousStatus,
            newStatus: PotcastsAuditionStatus.SUBMITTED,
            action: 'RESUBMIT',
          },
        },
      },
      include: applicationInclude,
    });
  }

  static countMaterials(applicationId: string) {
    return prisma.potcastsAuditionMaterial.count({ where: { applicationId } });
  }

  static createMaterial(input: {
    applicationId: string;
    objectKey: string;
    contentType: string;
  }) {
    return prisma.potcastsAuditionMaterial.create({ data: input });
  }

  static findMaterialByKey(applicationId: string, objectKey: string) {
    return prisma.potcastsAuditionMaterial.findFirst({
      where: { applicationId, objectKey },
    });
  }

  static findMaterialById(id: string) {
    return prisma.potcastsAuditionMaterial.findUnique({
      where: { id },
      include: { application: { select: { applicantId: true } } },
    });
  }

  static confirmMaterial(id: string, byteSize: number) {
    return prisma.potcastsAuditionMaterial.update({
      where: { id },
      data: { byteSize, confirmedAt: new Date() },
    });
  }

  static listForAdmin(status?: PotcastsAuditionStatus) {
    return prisma.potcastsAuditionApplication.findMany({
      where: status ? { status } : undefined,
      include: applicationInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  static applyReview(input: {
    applicationId: string;
    actorUserId: string;
    applicantId: string;
    previousStatus: PotcastsAuditionStatus;
    newStatus: PotcastsAuditionStatus;
    action: string;
    reason: string;
    grantEligibility: boolean;
  }) {
    return prisma.$transaction(async (tx) => {
      const application = await tx.potcastsAuditionApplication.update({
        where: { id: input.applicationId },
        data: {
          status: input.newStatus,
          feedback: input.reason,
        },
      });
      await tx.potcastsAuditionAudit.create({
        data: {
          applicationId: input.applicationId,
          actorUserId: input.actorUserId,
          previousStatus: input.previousStatus,
          newStatus: input.newStatus,
          action: input.action,
          reason: input.reason,
        },
      });
      await tx.potcastsAuditionNotice.create({
        data: {
          userId: input.applicantId,
          applicationId: input.applicationId,
          kind: input.action,
          message: input.reason,
        },
      });
      if (input.grantEligibility) {
        const existing = await tx.potcastsHostEligibility.findUnique({
          where: { userId: input.applicantId },
        });
        if (!existing) {
          await tx.potcastsHostEligibility.create({
            data: {
              userId: input.applicantId,
              applicationId: input.applicationId,
            },
          });
        }
      }
      return tx.potcastsAuditionApplication.findUniqueOrThrow({
        where: { id: application.id },
        include: applicationInclude,
      });
    });
  }
}
