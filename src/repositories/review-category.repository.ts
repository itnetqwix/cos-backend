import { randomUUID } from 'node:crypto';
import {
  type ReviewCategory,
  type ReviewCategoryProposal,
  CategoryProposalStatus,
} from '@prisma/client';
import { CASE_INSENSITIVE_COLLATION, getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';
import { NotFoundError, ValidationError } from '../utils/response.js';

export interface CreateCategoryData {
  name: string;
  slug: string;
  description?: string | null;
  defaultWeight?: number;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateCategoryData {
  name?: string;
  slug?: string;
  description?: string | null;
  defaultWeight?: number;
  sortOrder?: number;
  isActive?: boolean;
  mergedIntoId?: string | null;
}

export interface CreateProposalData {
  name: string;
  description: string;
  proposerId: string;
}

function asCategory(doc: MongoDoc): ReviewCategory {
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest } as unknown as ReviewCategory;
}

async function userBrief(id: string | null | undefined) {
  if (!id) return null;
  const row = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('users')
    .findOne({ _id: id });
  return row
    ? { id: String(row._id), name: String(row.name), email: String(row.email) }
    : null;
}

export class ReviewCategoryRepository {
  static async listActive(): Promise<ReviewCategory[]> {
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_categories')
      .find({ isActive: true })
      .sort({ sortOrder: 1, _id: 1 })
      .toArray();
    return rows.map(asCategory);
  }

  static async findById(id: string) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_categories')
      .findOne({ _id: id });
    if (!row) return null;
    const merged = row.mergedIntoId
      ? await (
          await getMongoDb()
        )
          .collection<MongoDoc>('review_categories')
          .findOne({ _id: row.mergedIntoId })
      : null;
    const scores = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_category_scores')
      .countDocuments({ categoryId: id });
    return {
      ...asCategory(row),
      mergedInto: merged
        ? { id: String(merged._id), name: merged.name, slug: merged.slug }
        : null,
      _count: { scores },
    };
  }

  static async findBySlug(slug: string): Promise<ReviewCategory | null> {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_categories')
      .findOne({ slug });
    return row ? asCategory(row) : null;
  }

  static async findByName(name: string): Promise<ReviewCategory | null> {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_categories')
      .findOne({ name: name.trim() }, { collation: CASE_INSENSITIVE_COLLATION });
    return row ? asCategory(row) : null;
  }

  static async listAdmin(options?: { includeInactive?: boolean; search?: string }) {
    const where: Record<string, unknown> = {};
    if (!options?.includeInactive) where.isActive = true;
    if (options?.search?.trim()) {
      const regex = { $regex: escapeRegex(options.search.trim()), $options: 'i' };
      where.$or = [{ name: regex }, { description: regex }, { slug: regex }];
    }
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_categories')
      .find(where)
      .sort({ sortOrder: 1, _id: 1 })
      .toArray();
    return Promise.all(rows.map((row) => this.findById(String(row._id))));
  }

  static async create(data: CreateCategoryData): Promise<ReviewCategory> {
    const now = new Date();
    const doc = {
      _id: randomUUID(),
      name: data.name.trim(),
      slug: data.slug.trim(),
      description: data.description?.trim() ?? null,
      defaultWeight: data.defaultWeight ?? 1.0,
      sortOrder: data.sortOrder ?? 0,
      isActive: data.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
    await (await getMongoDb()).collection<MongoDoc>('review_categories').insertOne(doc);
    return asCategory(doc);
  }

  static async update(id: string, data: UpdateCategoryData): Promise<ReviewCategory> {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.slug !== undefined) patch.slug = data.slug.trim();
    if (data.description !== undefined)
      patch.description = data.description?.trim() ?? null;
    if (data.defaultWeight !== undefined) patch.defaultWeight = data.defaultWeight;
    if (data.sortOrder !== undefined) patch.sortOrder = data.sortOrder;
    if (data.isActive !== undefined) patch.isActive = data.isActive;
    if (data.mergedIntoId !== undefined) patch.mergedIntoId = data.mergedIntoId;
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_categories')
      .updateOne({ _id: id }, { $set: patch });
    return asCategory(
      (await (
        await getMongoDb()
      )
        .collection<MongoDoc>('review_categories')
        .findOne({ _id: id }))!,
    );
  }

  static async deactivate(id: string): Promise<ReviewCategory> {
    return this.update(id, { isActive: false });
  }

  static async merge(sourceCategoryId: string, targetCategoryId: string) {
    if (sourceCategoryId === targetCategoryId) {
      throw new ValidationError('Source and target categories cannot be the same');
    }
    return withMongoTransaction(async (session) => {
      const db = await getMongoDb();
      const source = await db
        .collection<MongoDoc>('review_categories')
        .findOne({ _id: sourceCategoryId }, { session });
      if (!source) throw new NotFoundError('Source category not found');
      const target = await db
        .collection<MongoDoc>('review_categories')
        .findOne({ _id: targetCategoryId }, { session });
      if (!target) throw new NotFoundError('Target category not found');
      if (!target.isActive) throw new ValidationError('Target category must be active');
      const sourceScores = await db
        .collection<MongoDoc>('review_category_scores')
        .find({ categoryId: sourceCategoryId }, { session })
        .toArray();
      let updatedCount = 0;
      for (const score of sourceScores) {
        const existing = await db
          .collection<MongoDoc>('review_category_scores')
          .findOne(
            { reviewId: score.reviewId, categoryId: targetCategoryId },
            { session },
          );
        if (existing) {
          await db
            .collection<MongoDoc>('review_category_scores')
            .deleteOne({ _id: score._id }, { session });
        } else {
          await db
            .collection<MongoDoc>('review_category_scores')
            .updateOne(
              { _id: score._id },
              { $set: { categoryId: targetCategoryId } },
              { session },
            );
          updatedCount += 1;
        }
      }
      await db.collection<MongoDoc>('review_categories').updateOne(
        { _id: sourceCategoryId },
        {
          $set: {
            isActive: false,
            mergedIntoId: targetCategoryId,
            updatedAt: new Date(),
          },
        },
        { session },
      );
      return {
        source: asCategory(
          (await db
            .collection<MongoDoc>('review_categories')
            .findOne({ _id: sourceCategoryId }, { session }))!,
        ),
        target: asCategory(target),
        repointedScoresCount: updatedCount,
        totalSourceScores: sourceScores.length,
      };
    });
  }

  static async createProposal(data: CreateProposalData): Promise<ReviewCategoryProposal> {
    const doc = {
      _id: randomUUID(),
      name: data.name.trim(),
      description: data.description.trim(),
      proposerId: data.proposerId,
      status: CategoryProposalStatus.PENDING,
      createdAt: new Date(),
    };
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_category_proposals')
      .insertOne(doc);
    return {
      ...(asCategory(doc) as unknown as ReviewCategoryProposal),
      proposer: await userBrief(data.proposerId),
    } as unknown as ReviewCategoryProposal;
  }

  static async listProposalsByProposer(proposerId: string) {
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_category_proposals')
      .find({ proposerId })
      .sort({ createdAt: -1 })
      .toArray();
    return Promise.all(rows.map((row) => this.findProposalById(String(row._id))));
  }

  static async listAdminProposals(status?: CategoryProposalStatus) {
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_category_proposals')
      .find(status ? { status } : {})
      .sort({ createdAt: -1 })
      .toArray();
    return Promise.all(rows.map((row) => this.findProposalById(String(row._id))));
  }

  static async findProposalById(id: string) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_category_proposals')
      .findOne({ _id: id });
    if (!row) return null;
    const category = row.approvedCategoryId
      ? await (
          await getMongoDb()
        )
          .collection<MongoDoc>('review_categories')
          .findOne({ _id: row.approvedCategoryId })
      : null;
    return {
      ...asCategory(row),
      proposer: await userBrief(row.proposerId as string),
      reviewedBy: row.reviewedById
        ? {
            id: String(row.reviewedById),
            name: (await userBrief(String(row.reviewedById)))?.name,
          }
        : null,
      approvedCategory: category ? asCategory(category) : null,
    };
  }

  static async findPendingProposalByName(
    name: string,
  ): Promise<ReviewCategoryProposal | null> {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_category_proposals')
      .findOne(
        { name: name.trim(), status: CategoryProposalStatus.PENDING },
        { collation: CASE_INSENSITIVE_COLLATION },
      );
    return row ? (asCategory(row) as unknown as ReviewCategoryProposal) : null;
  }

  static async approveProposal(
    proposalId: string,
    adminId: string,
    options: {
      slug: string;
      defaultWeight?: number;
      sortOrder?: number;
      reviewReason?: string;
    },
  ) {
    return withMongoTransaction(async () => {
      const proposal = await (
        await getMongoDb()
      )
        .collection<MongoDoc>('review_category_proposals')
        .findOne({ _id: proposalId });
      if (!proposal) throw new NotFoundError('Category proposal not found');
      if (proposal.status !== CategoryProposalStatus.PENDING) {
        throw new ValidationError(
          `Proposal is already ${String(proposal.status).toLowerCase()}`,
        );
      }
      let sortOrder = options.sortOrder;
      if (sortOrder === undefined) {
        const last = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('review_categories')
          .find({})
          .sort({ sortOrder: -1 })
          .limit(1)
          .next();
        sortOrder = Number(last?.sortOrder ?? 0) + 1;
      }
      const category = await this.create({
        name: String(proposal.name),
        slug: options.slug,
        description: String(proposal.description),
        defaultWeight: options.defaultWeight ?? 1.0,
        sortOrder,
        isActive: true,
      });
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('review_category_proposals')
        .updateOne(
          { _id: proposalId },
          {
            $set: {
              status: CategoryProposalStatus.APPROVED,
              reviewedById: adminId,
              reviewedAt: new Date(),
              approvedCategoryId: category.id,
              reviewReason: options.reviewReason?.trim() ?? 'Approved by administrator',
            },
          },
        );
      return { proposal: await this.findProposalById(proposalId), category };
    });
  }

  static async rejectProposal(
    proposalId: string,
    adminId: string,
    rejectionReason: string,
  ) {
    const proposal = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_category_proposals')
      .findOne({ _id: proposalId });
    if (!proposal) throw new NotFoundError('Category proposal not found');
    if (proposal.status !== CategoryProposalStatus.PENDING) {
      throw new ValidationError(
        `Proposal is already ${String(proposal.status).toLowerCase()}`,
      );
    }
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('review_category_proposals')
      .updateOne(
        { _id: proposalId },
        {
          $set: {
            status: CategoryProposalStatus.REJECTED,
            reviewedById: adminId,
            reviewedAt: new Date(),
            reviewReason: rejectionReason.trim(),
          },
        },
      );
    return this.findProposalById(proposalId);
  }
}
