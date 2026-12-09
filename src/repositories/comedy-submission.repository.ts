import { ComedyContentStatus, Prisma, Role } from '@prisma/client';
import { prisma } from '../config/database.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/response.js';

const SUBMISSION_NOT_FOUND = 'Submission not found';
const HIGHLIGHT_NOT_FOUND = 'Comedy highlight not found';
const DUPLICATE_URL = 'A highlight with this source URL already exists';

export const comedySubmissionSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  rejectionReason: true,
  sourceUrl: true,
  normalizedUrl: true,
  platform: true,
  externalId: true,
  sourceCreatorName: true,
  sourceCreatorUrl: true,
  thumbnailObjectKey: true,
  likeCount: true,
  isFeatured: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  submittedByRole: true,
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ComedyContentSelect;

export type ComedySubmissionRow = Prisma.ComedyContentGetPayload<{
  select: typeof comedySubmissionSelect;
}>;

export interface ComedyWriteData {
  title: string;
  description: string;
  categoryId: string;
  sourceUrl: string;
  normalizedUrl: string;
  platform: ComedySubmissionRow['platform'];
  externalId: string;
  embedPath: string | null;
  sourceCreatorName: string | null;
  sourceCreatorUrl: string | null;
  thumbnailObjectKey: string | null;
}

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function requireCategory(categoryId: string): Promise<void> {
  const category = await prisma.comedyCategory.findUnique({
    where: { id: categoryId },
    select: { isActive: true },
  });
  if (!category) throw new NotFoundError('Category not found');
  if (!category.isActive) throw new ValidationError('Category is not available');
}

export class ComedySubmissionRepository {
  static assertCategory(categoryId: string): Promise<void> {
    return requireCategory(categoryId);
  }

  static async create(input: {
    actorId: string;
    role: Role;
    status: ComedyContentStatus;
    publishedAt: Date | null;
    data: ComedyWriteData;
  }): Promise<ComedySubmissionRow> {
    await requireCategory(input.data.categoryId);
    try {
      return await prisma.$transaction(async (tx) => {
        const row = await tx.comedyContent.create({
          data: {
            ...input.data,
            submitterId: input.actorId,
            submittedByRole: input.role,
            status: input.status,
            publishedAt: input.publishedAt,
            isFeatured: false,
          },
          select: comedySubmissionSelect,
        });
        await tx.comedyModerationEvent.create({
          data: {
            contentId: row.id,
            actorId: input.actorId,
            action: 'SUBMIT',
            newStatus: row.status,
          },
        });
        return row;
      });
    } catch (error) {
      if (isUniqueConflict(error)) throw new ConflictError(DUPLICATE_URL);
      throw error;
    }
  }

  static async updateOwned(input: {
    id: string;
    ownerId: string;
    data: Prisma.ComedyContentUncheckedUpdateInput;
    nextStatus: ComedyContentStatus;
  }): Promise<ComedySubmissionRow> {
    try {
      return await prisma.$transaction(async (tx) => {
        const current = await tx.comedyContent.findFirst({
          where: { id: input.id, submitterId: input.ownerId, deletedAt: null },
          select: { id: true, status: true },
        });
        if (!current) throw new NotFoundError(SUBMISSION_NOT_FOUND);
        if (
          current.status !== ComedyContentStatus.PENDING_REVIEW &&
          current.status !== ComedyContentStatus.REJECTED
        ) {
          throw new ForbiddenError('This submission can no longer be edited');
        }
        const row = await tx.comedyContent.update({
          where: { id: current.id },
          data: {
            ...input.data,
            status: input.nextStatus,
            ...(input.nextStatus === ComedyContentStatus.PENDING_REVIEW &&
            current.status === ComedyContentStatus.REJECTED
              ? { rejectionReason: null }
              : {}),
          },
          select: comedySubmissionSelect,
        });
        await tx.comedyModerationEvent.create({
          data: {
            contentId: row.id,
            actorId: input.ownerId,
            action: 'EDIT',
            previousStatus: current.status,
            newStatus: row.status,
          },
        });
        return row;
      });
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ForbiddenError) throw error;
      if (isUniqueConflict(error)) throw new ConflictError(DUPLICATE_URL);
      throw error;
    }
  }

  static async updateAsAdmin(input: {
    id: string;
    actorId: string;
    data: Prisma.ComedyContentUncheckedUpdateInput;
  }): Promise<ComedySubmissionRow> {
    try {
      return await prisma.$transaction(async (tx) => {
        const current = await tx.comedyContent.findUnique({
          where: { id: input.id },
          select: { id: true, status: true, deletedAt: true },
        });
        if (!current) throw new NotFoundError(HIGHLIGHT_NOT_FOUND);
        if (current.deletedAt) throw new ValidationError('This highlight has been removed');
        const row = await tx.comedyContent.update({
          where: { id: current.id },
          data: input.data,
          select: comedySubmissionSelect,
        });
        await tx.comedyModerationEvent.create({
          data: {
            contentId: row.id,
            actorId: input.actorId,
            action: 'EDIT',
            previousStatus: current.status,
            newStatus: row.status,
          },
        });
        return row;
      });
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ValidationError) throw error;
      if (isUniqueConflict(error)) throw new ConflictError(DUPLICATE_URL);
      throw error;
    }
  }

  static async listOwned(input: {
    ownerId: string;
    status?: ComedyContentStatus;
    skip: number;
    take: number;
  }): Promise<{ rows: ComedySubmissionRow[]; totalCount: number }> {
    const where: Prisma.ComedyContentWhereInput = {
      submitterId: input.ownerId,
      deletedAt: null,
      ...(input.status ? { status: input.status } : {}),
    };
    const [rows, totalCount] = await Promise.all([
      prisma.comedyContent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: input.skip,
        take: input.take,
        select: comedySubmissionSelect,
      }),
      prisma.comedyContent.count({ where }),
    ]);
    return { rows, totalCount };
  }

  static async findOwned(id: string, ownerId: string): Promise<ComedySubmissionRow> {
    const row = await prisma.comedyContent.findFirst({
      where: { id, submitterId: ownerId, deletedAt: null },
      select: comedySubmissionSelect,
    });
    if (!row) throw new NotFoundError(SUBMISSION_NOT_FOUND);
    return row;
  }
}
