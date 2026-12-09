import { ComedyContentStatus, Prisma, Role } from '@prisma/client';
import {
  assertComedyProfileUrl,
  normalizeComedySourceUrl,
} from '../utils/comedy-source-url.js';
import {
  buildComedyThumbnailObjectKey,
  getStorageService,
  parseComedyThumbnailObjectKey,
} from '../services/storage.service.js';
import { ValidationError } from '../utils/response.js';
import {
  AdminComedySubmissionBody,
  ComedySubmissionBody,
  ComedySubmissionPatch,
  CreatorSubmissionListQuery,
} from '../schemas/comedy-submission.schema.js';
import {
  ComedySubmissionRepository,
  ComedySubmissionRow,
  ComedyWriteData,
} from '../repositories/comedy-submission.repository.js';

export interface ComedySubmissionView {
  id: string;
  title: string;
  description: string;
  status: ComedySubmissionRow['status'];
  rejectionReason: string | null;
  category: { id: string; name: string; slug: string };
  platform: ComedySubmissionRow['platform'];
  sourceUrl: string;
  normalizedUrl: string;
  sourceCreatorName: string | null;
  sourceCreatorUrl: string | null;
  hasThumbnail: boolean;
  likeCount: number;
  isFeatured: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  submittedByRole: Role;
}

function thumbnailKeyFor(
  userId: string,
  objectKey: string | null | undefined,
): string | null {
  if (!objectKey) return null;
  const parsed = parseComedyThumbnailObjectKey(objectKey);
  if (!parsed || parsed.userId !== userId) {
    throw new ValidationError('Thumbnail reference is not valid for this account');
  }
  return objectKey;
}

function profileUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  return assertComedyProfileUrl(value);
}

function writeData(userId: string, input: ComedySubmissionBody): ComedyWriteData {
  const source = normalizeComedySourceUrl(input.sourceUrl);
  return {
    title: input.title,
    description: input.description,
    categoryId: input.categoryId,
    sourceUrl: source.sourceUrl,
    normalizedUrl: source.normalizedUrl,
    platform: source.platform,
    externalId: source.externalId,
    embedPath: source.embedPath,
    sourceCreatorName: input.sourceCreatorName ?? null,
    sourceCreatorUrl: profileUrl(input.sourceCreatorUrl),
    thumbnailObjectKey: thumbnailKeyFor(userId, input.thumbnailObjectKey),
  };
}

export function toSubmissionView(row: ComedySubmissionRow): ComedySubmissionView {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    rejectionReason: row.rejectionReason,
    category: row.category,
    platform: row.platform,
    sourceUrl: row.sourceUrl,
    normalizedUrl: row.normalizedUrl,
    sourceCreatorName: row.sourceCreatorName,
    sourceCreatorUrl: row.sourceCreatorUrl,
    hasThumbnail: Boolean(row.thumbnailObjectKey),
    likeCount: row.likeCount,
    isFeatured: row.isFeatured,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    submittedByRole: row.submittedByRole,
  };
}

function patchData(
  userId: string,
  input: ComedySubmissionPatch,
): Prisma.ComedyContentUncheckedUpdateInput {
  const data: Prisma.ComedyContentUncheckedUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.description !== undefined) data.description = input.description;
  if (input.categoryId !== undefined) data.categoryId = input.categoryId;
  if (input.sourceCreatorName !== undefined)
    data.sourceCreatorName = input.sourceCreatorName;
  if (input.sourceCreatorUrl !== undefined) {
    data.sourceCreatorUrl = input.sourceCreatorUrl
      ? profileUrl(input.sourceCreatorUrl)
      : null;
  }
  if (input.thumbnailObjectKey !== undefined) {
    data.thumbnailObjectKey = input.thumbnailObjectKey
      ? thumbnailKeyFor(userId, input.thumbnailObjectKey)
      : null;
  }
  if (input.sourceUrl !== undefined) {
    const source = normalizeComedySourceUrl(input.sourceUrl);
    data.sourceUrl = source.sourceUrl;
    data.normalizedUrl = source.normalizedUrl;
    data.platform = source.platform;
    data.externalId = source.externalId;
    data.embedPath = source.embedPath;
  }
  return data;
}

export class ComedySubmissionService {
  static async presignThumbnail(userId: string, contentType: string) {
    const objectKey = buildComedyThumbnailObjectKey(userId, contentType);
    return getStorageService().createPresignedUpload({ objectKey, contentType });
  }

  static async createAsCreator(userId: string, input: ComedySubmissionBody) {
    const row = await ComedySubmissionRepository.create({
      actorId: userId,
      role: Role.CREATOR,
      status: ComedyContentStatus.PENDING_REVIEW,
      publishedAt: null,
      data: writeData(userId, input),
    });
    return toSubmissionView(row);
  }

  static async createAsAdmin(userId: string, input: AdminComedySubmissionBody) {
    const publish = input.publish === true;
    const row = await ComedySubmissionRepository.create({
      actorId: userId,
      role: Role.ADMIN,
      status: publish ? ComedyContentStatus.PUBLISHED : ComedyContentStatus.APPROVED,
      publishedAt: publish ? new Date() : null,
      data: writeData(userId, {
        ...input,
        description: input.description?.trim() ?? '',
      }),
    });
    return toSubmissionView(row);
  }

  static async listOwn(userId: string, query: CreatorSubmissionListQuery) {
    const { rows, totalCount } = await ComedySubmissionRepository.listOwned({
      ownerId: userId,
      status: query.status,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return {
      items: rows.map(toSubmissionView),
      totalCount,
      page: query.page,
      limit: query.limit,
    };
  }

  static async getOwn(userId: string, id: string) {
    return toSubmissionView(await ComedySubmissionRepository.findOwned(id, userId));
  }

  static async updateOwn(userId: string, id: string, input: ComedySubmissionPatch) {
    if (input.categoryId)
      await ComedySubmissionRepository.assertCategory(input.categoryId);
    const current = await ComedySubmissionRepository.findOwned(id, userId);
    const nextStatus =
      current.status === ComedyContentStatus.REJECTED
        ? ComedyContentStatus.PENDING_REVIEW
        : current.status;
    const row = await ComedySubmissionRepository.updateOwned({
      id,
      ownerId: userId,
      data: patchData(userId, input),
      nextStatus,
    });
    return toSubmissionView(row);
  }

  static async updateAsAdmin(userId: string, id: string, input: ComedySubmissionPatch) {
    if (input.categoryId)
      await ComedySubmissionRepository.assertCategory(input.categoryId);
    const row = await ComedySubmissionRepository.updateAsAdmin({
      id,
      actorId: userId,
      data: patchData(userId, input),
    });
    return toSubmissionView(row);
  }
}
