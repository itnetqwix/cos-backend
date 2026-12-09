import { ComedyContentStatus, ComedySourcePlatform, Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { youtubeEmbed } from './comedy-public.repository.js';
import { ConflictError, NotFoundError, ValidationError } from '../utils/response.js';

const NOT_FOUND = 'Comedy highlight not found';
const REMOVED = 'This highlight has been removed';
const ILLEGAL = 'This highlight cannot make that transition';

const catalogSelect = {
  id: true,
  title: true,
  platform: true,
  status: true,
  isFeatured: true,
  publishedAt: true,
  createdAt: true,
  category: { select: { id: true, name: true, slug: true } },
  submitter: { select: { id: true, name: true, role: true } },
} satisfies Prisma.ComedyContentSelect;

export interface CatalogItem {
  id: string;
  title: string;
  platform: string;
  status: ComedyContentStatus;
  isFeatured: boolean;
  publishedAt: string | null;
  createdAt: string;
  category: { id: string; name: string; slug: string };
  submitter: { id: string; name: string; role: string };
}

const queueSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  platform: true,
  externalId: true,
  normalizedUrl: true,
  thumbnailObjectKey: true,
  deletedAt: true,
  createdAt: true,
  category: { select: { id: true, name: true, slug: true, isActive: true } },
  submitter: { select: { id: true, name: true, role: true } },
} satisfies Prisma.ComedyContentSelect;

const decisionSelect = {
  id: true,
  status: true,
  rejectionReason: true,
  publishedAt: true,
  unpublishedAt: true,
  isFeatured: true,
  featuredAt: true,
  reviewedAt: true,
  thumbnailObjectKey: true,
  deletedAt: true,
  category: { select: { isActive: true } },
} satisfies Prisma.ComedyContentSelect;

type DecisionRow = Prisma.ComedyContentGetPayload<{ select: typeof decisionSelect }>;

export interface ModerationDecision {
  id: string;
  status: ComedyContentStatus;
  rejectionReason: string | null;
  publishedAt: string | null;
  unpublishedAt: string | null;
  isFeatured: boolean;
  featuredAt: string | null;
  reviewedAt: string | null;
  hasThumbnail: boolean;
}

export interface QueueItem {
  id: string;
  title: string;
  description: string;
  status: ComedyContentStatus;
  platform: string;
  normalizedUrl: string;
  embedUrl: string | null;
  createdAt: string;
  hasThumbnail: boolean;
  category: { id: string; name: string; slug: string };
  submitter: { id: string; name: string; role: string };
}

type QueueRow = Prisma.ComedyContentGetPayload<{ select: typeof queueSelect }>;

function toQueueItem(row: QueueRow, createdAt = row.createdAt.toISOString()): QueueItem {
  const embed = youtubeEmbed(row.platform as ComedySourcePlatform, row.externalId);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    platform: row.platform,
    normalizedUrl: row.normalizedUrl,
    embedUrl: embed.embedUrl,
    createdAt,
    hasThumbnail: Boolean(row.thumbnailObjectKey),
    category: { id: row.category.id, name: row.category.name, slug: row.category.slug },
    submitter: row.submitter,
  };
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function toDecision(row: DecisionRow): ModerationDecision {
  return {
    id: row.id,
    status: row.status,
    rejectionReason: row.rejectionReason,
    publishedAt: iso(row.publishedAt),
    unpublishedAt: iso(row.unpublishedAt),
    isFeatured: row.isFeatured,
    featuredAt: iso(row.featuredAt),
    reviewedAt: iso(row.reviewedAt),
    hasThumbnail: Boolean(row.thumbnailObjectKey),
  };
}

async function lock(tx: Prisma.TransactionClient, id: string): Promise<DecisionRow> {
  await tx.$queryRaw`SELECT "id" FROM "comedy_contents" WHERE "id" = ${id} FOR UPDATE`;
  const row = await tx.comedyContent.findUnique({
    where: { id },
    select: decisionSelect,
  });
  if (!row) throw new NotFoundError(NOT_FOUND);
  if (row.deletedAt) throw new ValidationError(REMOVED);
  return row;
}

export class ComedyModerationRepository {
  static async queue(
    skip: number,
    take: number,
  ): Promise<{ items: QueueItem[]; totalCount: number }> {
    const where: Prisma.ComedyContentWhereInput = {
      status: ComedyContentStatus.PENDING_REVIEW,
      deletedAt: null,
    };
    const [rows, totalCount] = await Promise.all([
      prisma.comedyContent.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip,
        take,
        select: queueSelect,
      }),
      prisma.comedyContent.count({ where }),
    ]);
    return {
      totalCount,
      items: rows.map((row) => toQueueItem(row)),
    };
  }

  static async catalog(input: {
    skip: number;
    take: number;
    q?: string;
    status?: ComedyContentStatus;
    category?: string;
  }): Promise<{ items: CatalogItem[]; totalCount: number }> {
    const where: Prisma.ComedyContentWhereInput = {
      deletedAt: null,
      ...(input.status ? { status: input.status } : {}),
      ...(input.category ? { category: { slug: input.category } } : {}),
      ...(input.q ? { title: { contains: input.q, mode: 'insensitive' } } : {}),
    };
    const [rows, totalCount] = await Promise.all([
      prisma.comedyContent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: input.skip,
        take: input.take,
        select: catalogSelect,
      }),
      prisma.comedyContent.count({ where }),
    ]);
    return {
      totalCount,
      items: rows.map((row) => ({
        id: row.id,
        title: row.title,
        platform: row.platform,
        status: row.status,
        isFeatured: row.isFeatured,
        publishedAt: iso(row.publishedAt),
        createdAt: row.createdAt.toISOString(),
        category: {
          id: row.category.id,
          name: row.category.name,
          slug: row.category.slug,
        },
        submitter: row.submitter,
      })),
    };
  }

  static async review(id: string): Promise<QueueItem> {
    const row = await prisma.comedyContent.findUnique({
      where: { id },
      select: queueSelect,
    });
    if (!row || row.deletedAt) throw new NotFoundError(NOT_FOUND);
    return toQueueItem(row);
  }

  static async history(
    id: string,
    skip: number,
    take: number,
  ): Promise<{ items: Array<Record<string, unknown>>; totalCount: number }> {
    const exists = await prisma.comedyContent.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) throw new NotFoundError(NOT_FOUND);
    const where = { contentId: id };
    const [rows, totalCount] = await Promise.all([
      prisma.comedyModerationEvent.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip,
        take,
        select: {
          id: true,
          action: true,
          reason: true,
          previousStatus: true,
          newStatus: true,
          createdAt: true,
          actor: { select: { id: true, name: true } },
        },
      }),
      prisma.comedyModerationEvent.count({ where }),
    ]);
    return {
      totalCount,
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        reason: row.reason,
        previousStatus: row.previousStatus,
        newStatus: row.newStatus,
        createdAt: row.createdAt.toISOString(),
        actor: row.actor,
      })),
    };
  }

  static approve(
    id: string,
    actorId: string,
    note?: string,
  ): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (row.status !== ComedyContentStatus.PENDING_REVIEW)
        throw new ConflictError(ILLEGAL);
      const reviewedAt = new Date();
      return {
        action: 'APPROVE',
        reason: note ?? null,
        previousStatus: row.status,
        newStatus: ComedyContentStatus.APPROVED,
        data: {
          status: ComedyContentStatus.APPROVED,
          reviewedById: actorId,
          reviewedAt,
        },
      };
    });
  }

  static reject(
    id: string,
    actorId: string,
    reason: string,
  ): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (row.status !== ComedyContentStatus.PENDING_REVIEW)
        throw new ConflictError(ILLEGAL);
      const reviewedAt = new Date();
      return {
        action: 'REJECT',
        reason,
        previousStatus: row.status,
        newStatus: ComedyContentStatus.REJECTED,
        data: {
          status: ComedyContentStatus.REJECTED,
          rejectionReason: reason,
          reviewedById: actorId,
          reviewedAt,
        },
      };
    });
  }

  static publish(id: string, actorId: string): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (
        row.status !== ComedyContentStatus.APPROVED &&
        row.status !== ComedyContentStatus.UNPUBLISHED
      ) {
        throw new ConflictError(ILLEGAL);
      }
      return {
        action: 'PUBLISH',
        reason: null,
        previousStatus: row.status,
        newStatus: ComedyContentStatus.PUBLISHED,
        data: {
          status: ComedyContentStatus.PUBLISHED,
          publishedAt: row.publishedAt ?? new Date(),
        },
      };
    });
  }

  static unpublish(id: string, actorId: string): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (row.status !== ComedyContentStatus.PUBLISHED) throw new ConflictError(ILLEGAL);
      return {
        action: 'UNPUBLISH',
        reason: null,
        previousStatus: row.status,
        newStatus: ComedyContentStatus.UNPUBLISHED,
        data: {
          status: ComedyContentStatus.UNPUBLISHED,
          unpublishedAt: new Date(),
          isFeatured: false,
          featuredAt: null,
        },
      };
    });
  }

  static feature(id: string, actorId: string): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (
        row.status !== ComedyContentStatus.PUBLISHED ||
        !row.category.isActive ||
        row.isFeatured
      ) {
        throw new ConflictError(ILLEGAL);
      }
      return {
        action: 'FEATURE',
        reason: null,
        previousStatus: row.status,
        newStatus: row.status,
        data: { isFeatured: true, featuredAt: new Date() },
      };
    });
  }

  static async remove(id: string, actorId: string): Promise<ModerationDecision> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "comedy_contents" WHERE "id" = ${id} FOR UPDATE`;
      const row = await tx.comedyContent.findUnique({
        where: { id },
        select: decisionSelect,
      });
      if (!row || row.deletedAt) throw new NotFoundError(NOT_FOUND);
      const updated = await tx.comedyContent.update({
        where: { id },
        data: { deletedAt: new Date(), deletedById: actorId },
        select: decisionSelect,
      });
      await tx.comedyModerationEvent.create({
        data: {
          contentId: id,
          actorId,
          action: 'REMOVE',
          previousStatus: row.status,
          newStatus: row.status,
          reason: null,
        },
      });
      return toDecision(updated);
    });
  }

  static unfeature(id: string, actorId: string): Promise<ModerationDecision> {
    return this.transition(id, actorId, (row) => {
      if (row.status !== ComedyContentStatus.PUBLISHED || !row.isFeatured) {
        throw new ConflictError(ILLEGAL);
      }
      return {
        action: 'UNFEATURE',
        reason: null,
        previousStatus: row.status,
        newStatus: row.status,
        data: { isFeatured: false, featuredAt: null },
      };
    });
  }

  private static async transition(
    id: string,
    actorId: string,
    decide: (row: DecisionRow) => {
      action: string;
      reason: string | null;
      previousStatus: ComedyContentStatus;
      newStatus: ComedyContentStatus;
      data: Prisma.ComedyContentUncheckedUpdateInput;
    },
  ): Promise<ModerationDecision> {
    return prisma.$transaction(async (tx) => {
      const current = await lock(tx, id);
      const decision = decide(current);
      const updated = await tx.comedyContent.update({
        where: { id },
        data: decision.data,
        select: decisionSelect,
      });
      await tx.comedyModerationEvent.create({
        data: {
          contentId: id,
          actorId,
          action: decision.action,
          reason: decision.reason,
          previousStatus: decision.previousStatus,
          newStatus: decision.newStatus,
        },
      });
      return toDecision(updated);
    });
  }
}
