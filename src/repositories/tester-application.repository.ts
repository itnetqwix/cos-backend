import { randomUUID } from 'node:crypto';
import {
  Prisma,
  TesterApplication,
  TesterApplicationStatus,
  TesterAuditLog,
  TesterStatus,
} from '@prisma/client';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';

export interface CreateTesterApplicationInput {
  userId: string;
  fullName: string;
  email: string;
  phoneNumber?: string | null;
  avatarUrl?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  bio?: string | null;
  experienceYears?: number | null;
  preferredProductTypes?: string[];
  languages?: string[];
  credentials?: string | null;
  sampleReviewUrl?: string | null;
  portfolioUrls?: string[];
  applicantNotes?: string | null;
}

export interface UpdateTesterApplicationInput {
  fullName?: string;
  email?: string;
  phoneNumber?: string | null;
  avatarUrl?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  bio?: string | null;
  experienceYears?: number | null;
  preferredProductTypes?: string[];
  languages?: string[];
  credentials?: string | null;
  sampleReviewUrl?: string | null;
  portfolioUrls?: string[];
  applicantNotes?: string | null;
  informationResponseNotes?: string | null;
}

export interface ListApplicationsParams {
  status?: TesterApplicationStatus;
  search?: string;
  skip: number;
  take: number;
}

export interface ListTestersParams {
  status?: TesterStatus;
  search?: string;
  skip: number;
  take: number;
}

function asApp(doc: MongoDoc): TesterApplication {
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest } as unknown as TesterApplication;
}

async function userBrief(id: string) {
  const row = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('users')
    .findOne({ _id: id });
  return row
    ? {
        id: String(row._id),
        name: String(row.name),
        email: String(row.email),
        role: row.role,
        testerStatus: row.testerStatus,
        testerBio: row.testerBio ?? null,
        avatarObjectKey: row.avatarObjectKey ?? null,
        createdAt: row.createdAt,
      }
    : null;
}

export class TesterApplicationRepository {
  static async create(data: CreateTesterApplicationInput): Promise<TesterApplication> {
    const now = new Date();
    const doc = {
      _id: randomUUID(),
      userId: data.userId,
      status: TesterApplicationStatus.PENDING,
      fullName: data.fullName,
      email: data.email,
      phoneNumber: data.phoneNumber ?? null,
      avatarUrl: data.avatarUrl ?? null,
      city: data.city ?? null,
      state: data.state ?? null,
      country: data.country ?? 'USA',
      bio: data.bio ?? null,
      experienceYears: data.experienceYears ?? null,
      preferredProductTypes: data.preferredProductTypes ?? [],
      languages: data.languages ?? [],
      credentials: data.credentials ?? null,
      sampleReviewUrl: data.sampleReviewUrl ?? null,
      portfolioUrls: data.portfolioUrls ?? [],
      applicantNotes: data.applicantNotes ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await (await getMongoDb()).collection<MongoDoc>('tester_applications').insertOne(doc);
    return asApp(doc);
  }

  static async findActiveByUserId(userId: string): Promise<TesterApplication | null> {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('tester_applications')
      .findOne(
        {
          userId,
          status: {
            $in: [
              TesterApplicationStatus.PENDING,
              TesterApplicationStatus.UNDER_REVIEW,
              TesterApplicationStatus.NEEDS_INFORMATION,
              TesterApplicationStatus.APPROVED,
            ],
          },
        },
        { sort: { createdAt: -1 } },
      );
    return row ? asApp(row) : null;
  }

  static async findLatestByUserId(userId: string) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('tester_applications')
      .findOne({ userId }, { sort: { createdAt: -1 } });
    if (!row) return null;
    return this.findById(String(row._id));
  }

  static async findById(id: string) {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('tester_applications')
      .findOne({ _id: id });
    if (!row) return null;
    const audits = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('tester_audit_logs')
      .find({ applicationId: id })
      .sort({ createdAt: -1 })
      .toArray();
    return {
      ...asApp(row),
      user: await userBrief(String(row.userId)),
      reviewedBy: row.reviewedById ? await userBrief(String(row.reviewedById)) : null,
      auditLogs: await Promise.all(
        audits.map(async (audit) => ({
          id: String(audit._id),
          ...audit,
          actor: await userBrief(String(audit.actorId)),
        })),
      ),
    };
  }

  static async update(
    id: string,
    data: Prisma.TesterApplicationUpdateInput,
    _tx?: unknown,
  ): Promise<TesterApplication> {
    void _tx;
    const patch = Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    );
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('tester_applications')
      .updateOne({ _id: id }, { $set: { ...patch, updatedAt: new Date() } });
    return asApp(
      (await (
        await getMongoDb()
      )
        .collection<MongoDoc>('tester_applications')
        .findOne({ _id: id }))!,
    );
  }

  static async listApplicationsPage(params: ListApplicationsParams) {
    const where: Record<string, unknown> = {};
    if (params.status) where.status = params.status;
    if (params.search) {
      const regex = { $regex: escapeRegex(params.search), $options: 'i' };
      where.$or = [
        { fullName: regex },
        { email: regex },
        { city: regex },
        { state: regex },
      ];
    }
    const collection = (await getMongoDb()).collection<MongoDoc>('tester_applications');
    const [docs, total] = await Promise.all([
      collection
        .find(where)
        .sort({ createdAt: -1 })
        .skip(params.skip)
        .limit(params.take)
        .toArray(),
      collection.countDocuments(where),
    ]);
    const rows = await Promise.all(
      docs.map(async (row) => ({
        ...asApp(row),
        user: await userBrief(String(row.userId)),
        reviewedBy: row.reviewedById ? await userBrief(String(row.reviewedById)) : null,
      })),
    );
    return { rows, total };
  }

  static async listTestersPage(params: ListTestersParams) {
    const where: Record<string, unknown> = {
      testerStatus: params.status ?? {
        $in: [TesterStatus.VERIFIED, TesterStatus.SUSPENDED, TesterStatus.REVOKED],
      },
    };
    if (params.search) {
      const regex = { $regex: escapeRegex(params.search), $options: 'i' };
      where.$or = [{ name: regex }, { email: regex }];
    }
    const collection = (await getMongoDb()).collection<MongoDoc>('users');
    const [docs, total] = await Promise.all([
      collection
        .find(where)
        .sort({ updatedAt: -1 })
        .skip(params.skip)
        .limit(params.take)
        .toArray(),
      collection.countDocuments(where),
    ]);
    const rows = await Promise.all(
      docs.map(async (user) => {
        const reviews = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('product_reviews')
          .find({ testerId: user._id, deletedAt: null })
          .toArray();
        const published = reviews.filter((row) => row.status === 'PUBLISHED');
        const avgScore =
          published.length > 0
            ? Math.round(
                (published.reduce((acc, row) => acc + Number(row.overallScore ?? 0), 0) /
                  published.length) *
                  10,
              ) / 10
            : null;
        return {
          id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role,
          testerStatus: user.testerStatus,
          testerBio: user.testerBio ?? null,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          totalReviews: reviews.length,
          publishedReviews: published.length,
          averageOverallScore: avgScore,
        };
      }),
    );
    return { rows, total };
  }

  static async updateUserTesterStatus(
    userId: string,
    testerStatus: TesterStatus,
    testerBio?: string | null,
    _tx?: unknown,
  ) {
    void _tx;
    await (await getMongoDb()).collection<MongoDoc>('users').updateOne(
      { _id: userId },
      {
        $set: {
          testerStatus,
          ...(testerBio !== undefined ? { testerBio } : {}),
          updatedAt: new Date(),
        },
      },
    );
    return userBrief(userId);
  }

  static async recordAuditLog(
    data: {
      actorId: string;
      targetUserId: string;
      applicationId?: string | null;
      action: string;
      reason?: string | null;
      metadata?: Prisma.InputJsonValue;
    },
    _tx?: unknown,
  ): Promise<TesterAuditLog> {
    void _tx;
    const doc = {
      _id: randomUUID(),
      actorId: data.actorId,
      targetUserId: data.targetUserId,
      applicationId: data.applicationId ?? null,
      action: data.action,
      reason: data.reason ?? null,
      metadata: data.metadata ?? null,
      createdAt: new Date(),
    };
    await (await getMongoDb()).collection<MongoDoc>('tester_audit_logs').insertOne(doc);
    const { _id, ...rest } = doc;
    return { id: _id, ...rest } as unknown as TesterAuditLog;
  }

  static async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    return withMongoTransaction((session) => fn(session));
  }
}
