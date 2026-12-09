import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { publicComedyWhere } from './comedy-public.repository.js';
import { ConflictError, NotFoundError } from '../utils/response.js';
import {
  CreateComedyCategoryBody,
  UpdateComedyCategoryBody,
} from '../schemas/comedy-category-admin.schema.js';

const DUPLICATE_SLUG = 'A category with this slug already exists';
const DUPLICATE_NAME = 'A category with this name already exists';

export interface AdminComedyCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  contentCount: number;
  publishedCount: number;
}

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function assertUniqueName(name: string, exceptId?: string): Promise<void> {
  const existing = await prisma.comedyCategory.findFirst({
    where: {
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (existing) throw new ConflictError(DUPLICATE_NAME);
}

function view(row: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  contentCount: number;
  publishedCount: number;
}): AdminComedyCategory {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class ComedyCategoryAdminRepository {
  static async list(skip: number, take: number): Promise<{ items: AdminComedyCategory[]; totalCount: number }> {
    const [rows, totalCount] = await Promise.all([
      prisma.comedyCategory.findMany({
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        skip,
        take,
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          sortOrder: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { content: { where: { deletedAt: null } } } },
        },
      }),
      prisma.comedyCategory.count(),
    ]);
    const published = rows.length
      ? await prisma.comedyContent.groupBy({
          by: ['categoryId'],
          where: { ...publicComedyWhere, categoryId: { in: rows.map((row) => row.id) } },
          _count: { _all: true },
        })
      : [];
    const publishedById = new Map(published.map((row) => [row.categoryId, row._count._all]));
    return {
      totalCount,
      items: rows.map((row) =>
        view({
          id: row.id,
          name: row.name,
          slug: row.slug,
          description: row.description,
          sortOrder: row.sortOrder,
          isActive: row.isActive,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          contentCount: row._count.content,
          publishedCount: publishedById.get(row.id) ?? 0,
        }),
      ),
    };
  }

  static async create(input: CreateComedyCategoryBody): Promise<AdminComedyCategory> {
    await assertUniqueName(input.name);
    try {
      const row = await prisma.comedyCategory.create({
        data: {
          name: input.name,
          slug: input.slug,
          description: input.description ?? null,
          sortOrder: input.sortOrder ?? 0,
          isActive: true,
        },
      });
      return view({ ...row, contentCount: 0, publishedCount: 0 });
    } catch (error) {
      if (isUniqueConflict(error)) throw new ConflictError(DUPLICATE_SLUG);
      throw error;
    }
  }

  static async update(id: string, input: UpdateComedyCategoryBody): Promise<AdminComedyCategory> {
    const current = await prisma.comedyCategory.findUnique({ where: { id }, select: { id: true } });
    if (!current) throw new NotFoundError('Category not found');
    if (input.name) await assertUniqueName(input.name, id);
    try {
      const row = await prisma.comedyCategory.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        },
      });
      return view({ ...row, contentCount: 0, publishedCount: 0 });
    } catch (error) {
      if (isUniqueConflict(error)) throw new ConflictError(DUPLICATE_SLUG);
      throw error;
    }
  }

  static async setStatus(id: string, isActive: boolean): Promise<AdminComedyCategory> {
    const current = await prisma.comedyCategory.findUnique({
      where: { id },
      select: { id: true, _count: { select: { content: true } } },
    });
    if (!current) throw new NotFoundError('Category not found');
    const row = await prisma.comedyCategory.update({
      where: { id },
      data: { isActive },
    });
    return view({
      ...row,
      contentCount: current._count.content,
      publishedCount: 0,
    });
  }
}
