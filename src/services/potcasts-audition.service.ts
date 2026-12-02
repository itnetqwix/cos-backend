import { PotcastsAuditionStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { VIDEO_CONSTRAINTS } from '../config/constants.js';
import { PotcastsAuditionRepository } from '../repositories/potcasts-audition.repository.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/response.js';
import {
  extensionForContentType,
  getStorageService,
  isAllowedVideoContentType,
} from './storage.service.js';
import { winnerCreatorIds } from './potcasts-winner-slots.js';

/** ponytail: 3 files, raise when a product limit exists. */
export const AUDITION_MATERIAL_CAP = 3;
/** ponytail: statement length ceiling, not a frozen product rule. */
export const AUDITION_STATEMENT_MAX = 4000;

const OPEN_FOR_MEDIA: PotcastsAuditionStatus[] = [
  PotcastsAuditionStatus.SUBMITTED,
  PotcastsAuditionStatus.NEEDS_INFORMATION,
];

export function auditionObjectKey(applicationId: string, contentType: string): string {
  const extension = extensionForContentType(contentType);
  return `potcasts/auditions/${applicationId}/${randomUUID()}.${extension}`;
}

export function assertStatement(statement: string): string {
  const trimmed = statement.trim();
  if (!trimmed) throw new ValidationError('A statement is required');
  if (trimmed.length > AUDITION_STATEMENT_MAX) {
    throw new ValidationError(
      `Statement must be at most ${AUDITION_STATEMENT_MAX} characters`,
    );
  }
  return trimmed;
}

export function assertAuditionMedia(contentType: string, byteSize: number): void {
  if (!isAllowedVideoContentType(contentType)) {
    throw new ValidationError(
      'Audition file type is not in the existing video upload set (mp4, webm, mov). A POTCasts-specific list is not defined.',
    );
  }
  if (
    !Number.isInteger(byteSize) ||
    byteSize < 1 ||
    byteSize > VIDEO_CONSTRAINTS.MAX_FILE_SIZE_BYTES
  ) {
    throw new ValidationError('Audition file exceeds the existing 100MB upload ceiling');
  }
}

type ContestRow = {
  id: string;
  title: string;
  isWinnersFinalized: boolean;
  winnersFinalizedAt: Date | null;
  winnersData: Prisma.JsonValue | null;
};

export function qualifyingContests(creatorId: string, contests: ContestRow[]) {
  return contests
    .filter((contest) => contest.isWinnersFinalized)
    .filter((contest) => winnerCreatorIds(contest.winnersData).includes(creatorId))
    .map((contest) => ({
      contestId: contest.id,
      title: contest.title,
      finalizedAt: contest.winnersFinalizedAt,
    }));
}

function assertReviewTransition(
  from: PotcastsAuditionStatus,
  to: PotcastsAuditionStatus,
): void {
  const open =
    from === PotcastsAuditionStatus.SUBMITTED ||
    from === PotcastsAuditionStatus.NEEDS_INFORMATION;
  if (!open) throw new ConflictError('This application can no longer be reviewed');
  if (
    to !== PotcastsAuditionStatus.APPROVED &&
    to !== PotcastsAuditionStatus.REJECTED &&
    to !== PotcastsAuditionStatus.NEEDS_INFORMATION
  ) {
    throw new ConflictError('Invalid status transition');
  }
}

async function requireOwned(applicationId: string, userId: string) {
  const application = await PotcastsAuditionRepository.findById(applicationId);
  if (!application) throw new NotFoundError('Application not found');
  if (application.applicantId !== userId)
    throw new ForbiddenError('You cannot access this application');
  return application;
}

export class PotcastsAuditionService {
  static async eligibility(userId: string) {
    const contests = await PotcastsAuditionRepository.listFinalizedContests();
    const qualifying = qualifyingContests(userId, contests);
    const applications = await PotcastsAuditionRepository.listForApplicant(userId);
    const hostEligible = await PotcastsAuditionRepository.hasEligibility(userId);
    return {
      eligible: qualifying.length > 0,
      hostEligible,
      contests: qualifying.map((contest) => ({
        ...contest,
        application:
          applications.find((row) => row.contestId === contest.contestId) ?? null,
      })),
    };
  }

  static async listMine(userId: string) {
    return PotcastsAuditionRepository.listForApplicant(userId);
  }

  static async listNotices(userId: string) {
    return PotcastsAuditionRepository.listNotices(userId);
  }

  static async submit(userId: string, contestId: string, statement: string) {
    const text = assertStatement(statement);
    const contests = await PotcastsAuditionRepository.listFinalizedContests();
    const match = qualifyingContests(userId, contests).find(
      (row) => row.contestId === contestId,
    );
    if (!match)
      throw new ForbiddenError('You are not a finalized winner of this contest');
    const existing = await PotcastsAuditionRepository.findByApplicantContest(
      userId,
      contestId,
    );
    if (existing)
      throw new ConflictError('An application already exists for this contest');
    return PotcastsAuditionRepository.create({
      applicantId: userId,
      contestId,
      statement: text,
    });
  }

  static async resubmit(userId: string, applicationId: string, statement: string) {
    const text = assertStatement(statement);
    const application = await requireOwned(applicationId, userId);
    if (application.status !== PotcastsAuditionStatus.NEEDS_INFORMATION) {
      throw new ConflictError('Additional information was not requested');
    }
    const contests = await PotcastsAuditionRepository.listFinalizedContests();
    const still = qualifyingContests(userId, contests).some(
      (row) => row.contestId === application.contestId,
    );
    if (!still)
      throw new ForbiddenError('You are no longer a finalized winner of this contest');
    return PotcastsAuditionRepository.resubmit({
      applicationId,
      actorUserId: userId,
      statement: text,
      previousStatus: application.status,
    });
  }

  static async presign(
    userId: string,
    applicationId: string,
    contentType: string,
    byteSize: number,
  ) {
    assertAuditionMedia(contentType, byteSize);
    const application = await requireOwned(applicationId, userId);
    if (!OPEN_FOR_MEDIA.includes(application.status)) {
      throw new ConflictError('Materials cannot be added in this status');
    }
    const count = await PotcastsAuditionRepository.countMaterials(applicationId);
    if (count >= AUDITION_MATERIAL_CAP) {
      throw new ConflictError(
        `At most ${AUDITION_MATERIAL_CAP} audition files are accepted`,
      );
    }
    const objectKey = auditionObjectKey(applicationId, contentType);
    await PotcastsAuditionRepository.createMaterial({
      applicationId,
      objectKey,
      contentType,
    });
    const signed = await getStorageService().createPresignedUpload({
      objectKey,
      contentType,
      contentLength: byteSize,
    });
    return signed;
  }

  static async confirmMedia(userId: string, applicationId: string, objectKey: string) {
    const application = await requireOwned(applicationId, userId);
    if (!OPEN_FOR_MEDIA.includes(application.status)) {
      throw new ConflictError('Materials cannot be confirmed in this status');
    }
    const material = await PotcastsAuditionRepository.findMaterialByKey(
      applicationId,
      objectKey,
    );
    if (!material) throw new NotFoundError('Upload was not issued for this application');
    if (material.confirmedAt) return material;
    const storage = getStorageService();
    if (!storage.inspectUploadedObject) {
      throw new ValidationError('Upload confirmation is unavailable');
    }
    const head = await storage.inspectUploadedObject(objectKey);
    if (!head) throw new ValidationError('Uploaded file was not found');
    assertAuditionMedia(head.contentType ?? material.contentType, head.contentLength);
    return PotcastsAuditionRepository.confirmMaterial(material.id, head.contentLength);
  }

  static async mediaUrl(actor: { id: string; role: string }, materialId: string) {
    const material = await PotcastsAuditionRepository.findMaterialById(materialId);
    if (!material || !material.confirmedAt)
      throw new NotFoundError('Audition file not found');
    const owns = material.application.applicantId === actor.id;
    if (actor.role !== 'ADMIN' && !owns)
      throw new ForbiddenError('You cannot access this file');
    const storage = getStorageService();
    if (!storage.createPresignedDownload)
      throw new ValidationError('Download signing is unavailable');
    const url = await storage.createPresignedDownload(material.objectKey);
    return { url, contentType: material.contentType };
  }

  static async adminList(status?: PotcastsAuditionStatus) {
    return PotcastsAuditionRepository.listForAdmin(status);
  }

  static async adminGet(applicationId: string) {
    const application = await PotcastsAuditionRepository.findById(applicationId);
    if (!application) throw new NotFoundError('Application not found');
    return application;
  }

  static async review(
    adminId: string,
    applicationId: string,
    to: PotcastsAuditionStatus,
    reason: string,
  ) {
    const note = reason.trim();
    if (!note) throw new ValidationError('Feedback is required');
    const application = await PotcastsAuditionRepository.findById(applicationId);
    if (!application) throw new NotFoundError('Application not found');
    assertReviewTransition(application.status, to);
    const action =
      to === PotcastsAuditionStatus.APPROVED
        ? 'APPROVE'
        : to === PotcastsAuditionStatus.REJECTED
          ? 'REJECT'
          : 'REQUEST_INFORMATION';
    return PotcastsAuditionRepository.applyReview({
      applicationId,
      actorUserId: adminId,
      applicantId: application.applicantId,
      previousStatus: application.status,
      newStatus: to,
      action,
      reason: note,
      grantEligibility: to === PotcastsAuditionStatus.APPROVED,
    });
  }
}
