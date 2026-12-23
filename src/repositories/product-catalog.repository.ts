import { randomUUID } from 'node:crypto';
import { ProductApprovalStatus } from '@prisma/client';
import { CASE_INSENSITIVE_COLLATION, getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';

export interface ProductListFilter {
  search?: string;
  productTypeId?: string;
  approvalStatus?: ProductApprovalStatus;
  isActive?: boolean;
  page?: number;
  limit?: number;
  orderBy?: 'name' | 'createdAt' | 'brandName';
  orderDirection?: 'asc' | 'desc';
}

export interface CreateProductInput {
  name: string;
  brandName: string;
  productTypeId: string;
  description?: string | null;
  imageUrl?: string | null;
  imageObjectKey?: string | null;
  strain?: string | null;
  batchNumber?: string | null;
  reportedThcPercent?: number | null;
  reportedCbdPercent?: number | null;
  isActive?: boolean;
  approvalStatus?: ProductApprovalStatus;
  submittedById?: string | null;
}

export interface UpdateProductInput {
  name?: string;
  brandName?: string;
  productTypeId?: string;
  description?: string | null;
  imageUrl?: string | null;
  imageObjectKey?: string | null;
  strain?: string | null;
  batchNumber?: string | null;
  reportedThcPercent?: number | null;
  reportedCbdPercent?: number | null;
  isActive?: boolean;
  approvalStatus?: ProductApprovalStatus;
  rejectionReason?: string | null;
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

async function toProduct(doc: MongoDoc) {
  const [productType, submittedBy, reviewedBy, reviews] = await Promise.all([
    (await getMongoDb())
      .collection<MongoDoc>('product_types')
      .findOne({ _id: doc.productTypeId }),
    userBrief(doc.submittedById as string | null),
    userBrief(doc.reviewedById as string | null),
    (await getMongoDb()).collection<MongoDoc>('product_reviews').countDocuments({
      productId: doc._id,
    }),
  ]);
  return {
    id: String(doc._id),
    name: doc.name,
    brandName: doc.brandName,
    productTypeId: doc.productTypeId,
    description: doc.description ?? null,
    imageUrl: doc.imageUrl ?? null,
    imageObjectKey: doc.imageObjectKey ?? null,
    strain: doc.strain ?? null,
    batchNumber: doc.batchNumber ?? null,
    reportedThcPercent: doc.reportedThcPercent ?? null,
    reportedCbdPercent: doc.reportedCbdPercent ?? null,
    isActive: doc.isActive,
    approvalStatus: doc.approvalStatus,
    submittedById: doc.submittedById ?? null,
    rejectionReason: doc.rejectionReason ?? null,
    reviewedById: doc.reviewedById ?? null,
    reviewedAt: doc.reviewedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    productType: productType
      ? {
          id: String(productType._id),
          name: productType.name,
          slug: productType.slug,
          isActive: productType.isActive,
        }
      : null,
    submittedBy,
    reviewedBy,
    _count: { reviews },
  };
}

export class ProductCatalogRepository {
  static async listProductTypes(activeOnly = true) {
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('product_types')
      .find(activeOnly ? { isActive: true } : {})
      .sort({ name: 1 })
      .toArray();
    return rows.map((row) => ({
      id: String(row._id),
      name: row.name,
      slug: row.slug,
      isActive: row.isActive,
    }));
  }

  static async findProductTypeById(id: string) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('product_types')
      .findOne({ _id: id });
    return row
      ? { id: String(row._id), name: row.name, slug: row.slug, isActive: row.isActive }
      : null;
  }

  static async findProductTypeBySlug(slug: string) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('product_types')
      .findOne({ slug });
    return row
      ? { id: String(row._id), name: row.name, slug: row.slug, isActive: row.isActive }
      : null;
  }

  static async findDuplicate(
    brandName: string,
    name: string,
    productTypeId: string,
    excludeId?: string,
  ) {
    const row = await (await getMongoDb()).collection<MongoDoc>('products').findOne(
      {
        productTypeId,
        brandName: brandName.trim(),
        name: name.trim(),
        ...(excludeId ? { _id: { $ne: excludeId } } : {}),
      },
      { collation: CASE_INSENSITIVE_COLLATION },
    );
    return row
      ? {
          id: String(row._id),
          name: row.name,
          brandName: row.brandName,
          productTypeId: row.productTypeId,
          approvalStatus: row.approvalStatus,
          isActive: row.isActive,
        }
      : null;
  }

  static async listProducts(filter: ProductListFilter = {}) {
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
    const skip = (page - 1) * limit;
    const where: Record<string, unknown> = {};
    if (filter.productTypeId) where.productTypeId = filter.productTypeId;
    if (filter.approvalStatus) where.approvalStatus = filter.approvalStatus;
    if (filter.isActive !== undefined) where.isActive = filter.isActive;
    if (filter.search?.trim()) {
      const regex = { $regex: escapeRegex(filter.search.trim()), $options: 'i' };
      where.$or = [{ name: regex }, { brandName: regex }, { strain: regex }];
    }
    const orderField = filter.orderBy ?? 'name';
    const direction = (filter.orderDirection ?? 'asc') === 'asc' ? 1 : -1;
    const collection = (await getMongoDb()).collection<MongoDoc>('products');
    const [docs, totalCount] = await Promise.all([
      collection
        .find(where)
        .sort({ [orderField]: direction })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collection.countDocuments(where),
    ]);
    const totalPages = Math.ceil(totalCount / limit);
    return {
      items: await Promise.all(docs.map(toProduct)),
      pagination: {
        totalCount,
        totalPages,
        currentPage: page,
        limit,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  static async findProductById(id: string) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('products')
      .findOne({ _id: id });
    return row ? toProduct(row) : null;
  }

  static async createProduct(data: CreateProductInput) {
    const type = await this.findProductTypeById(data.productTypeId);
    if (!type) throw new Error('Product type not found');
    const now = new Date();
    const doc = {
      _id: randomUUID(),
      name: data.name.trim(),
      brandName: data.brandName.trim(),
      productTypeId: data.productTypeId,
      description: data.description ? data.description.trim() : null,
      imageUrl: data.imageUrl ?? null,
      imageObjectKey: data.imageObjectKey ?? null,
      strain: data.strain ? data.strain.trim() : null,
      batchNumber: data.batchNumber ? data.batchNumber.trim() : null,
      reportedThcPercent: data.reportedThcPercent ?? null,
      reportedCbdPercent: data.reportedCbdPercent ?? null,
      isActive: data.isActive ?? true,
      approvalStatus: data.approvalStatus ?? ProductApprovalStatus.APPROVED,
      submittedById: data.submittedById ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await (await getMongoDb()).collection<MongoDoc>('products').insertOne(doc);
    return toProduct(doc);
  }

  static async updateProduct(id: string, data: UpdateProductInput) {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.brandName !== undefined) patch.brandName = data.brandName.trim();
    if (data.productTypeId !== undefined) patch.productTypeId = data.productTypeId;
    if (data.description !== undefined)
      patch.description = data.description ? data.description.trim() : null;
    if (data.imageUrl !== undefined) patch.imageUrl = data.imageUrl;
    if (data.imageObjectKey !== undefined) patch.imageObjectKey = data.imageObjectKey;
    if (data.strain !== undefined) patch.strain = data.strain ? data.strain.trim() : null;
    if (data.batchNumber !== undefined)
      patch.batchNumber = data.batchNumber ? data.batchNumber.trim() : null;
    if (data.reportedThcPercent !== undefined)
      patch.reportedThcPercent = data.reportedThcPercent;
    if (data.reportedCbdPercent !== undefined)
      patch.reportedCbdPercent = data.reportedCbdPercent;
    if (data.isActive !== undefined) patch.isActive = data.isActive;
    if (data.approvalStatus !== undefined) patch.approvalStatus = data.approvalStatus;
    if (data.rejectionReason !== undefined) patch.rejectionReason = data.rejectionReason;
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('products')
      .updateOne({ _id: id }, { $set: patch });
    return this.findProductById(id);
  }

  static async approveProduct(id: string, adminId: string) {
    return this.updateProduct(id, {
      approvalStatus: ProductApprovalStatus.APPROVED,
      isActive: true,
      rejectionReason: null,
    }).then(async (row) => {
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('products')
        .updateOne(
          { _id: id },
          { $set: { reviewedById: adminId, reviewedAt: new Date() } },
        );
      return this.findProductById(id) ?? row;
    });
  }

  static async rejectProduct(id: string, adminId: string, reason: string) {
    await (await getMongoDb()).collection<MongoDoc>('products').updateOne(
      { _id: id },
      {
        $set: {
          approvalStatus: ProductApprovalStatus.REJECTED,
          isActive: false,
          reviewedById: adminId,
          reviewedAt: new Date(),
          rejectionReason: reason.trim(),
          updatedAt: new Date(),
        },
      },
    );
    return this.findProductById(id);
  }

  static async deactivateProduct(id: string) {
    return this.updateProduct(id, { isActive: false });
  }

  static async activateProduct(id: string) {
    return this.updateProduct(id, { isActive: true });
  }
}
