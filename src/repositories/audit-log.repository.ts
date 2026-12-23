import { randomUUID } from 'node:crypto';
import { AuditAction, Prisma, VideoDomain } from '@prisma/client';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { withApiId } from '../utils/mongo-id.js';
import { asMongoSession } from '../utils/mongo-tx.js';

export type AuditLogRecord = {
  id: string;
  submissionId: string | null;
  actorId: string;
  action: AuditAction;
  reason: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  actor: { id: string; name: string };
  submission: {
    id: string;
    contestId: string;
    title: string;
    status: string;
    contest: {
      id: string;
      title: string;
      seriesSlug: string | null;
      cycleMonth: string | null;
    };
    creator: { id: string; name: string };
  } | null;
};

export interface CreateAuditLogData {
  submissionId?: string | null;
  actorId: string;
  action: AuditAction;
  reason: string | null;
  metadata: Prisma.InputJsonValue | null;
}

async function hydrate(doc: {
  _id: string;
  submissionId: string | null;
  actorId: string;
  action: AuditAction;
  reason: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}): Promise<AuditLogRecord> {
  const db = await getMongoDb();
  const actor = await db
    .collection<MongoDoc>('users')
    .findOne({ _id: doc.actorId }, { projection: { name: 1 } });
  let submission: AuditLogRecord['submission'] = null;
  if (doc.submissionId) {
    const row = await db
      .collection<MongoDoc>('submissions')
      .findOne({ _id: doc.submissionId });
    if (row) {
      const contest = await db
        .collection<MongoDoc>('contests')
        .findOne({ _id: row.contestId });
      const creator = await db
        .collection<MongoDoc>('users')
        .findOne({ _id: row.creatorId }, { projection: { name: 1 } });
      submission = {
        id: String(row._id),
        contestId: String(row.contestId),
        title: String(row.title),
        status: String(row.status),
        contest: {
          id: String(contest?._id ?? row.contestId),
          title: String(contest?.title ?? ''),
          seriesSlug: (contest?.seriesSlug as string | null) ?? null,
          cycleMonth: (contest?.cycleMonth as string | null) ?? null,
        },
        creator: {
          id: String(row.creatorId),
          name: String(creator?.name ?? ''),
        },
      };
    }
  }
  return {
    ...withApiId(doc),
    actor: { id: doc.actorId, name: String(actor?.name ?? '') },
    submission,
  };
}

export class AuditLogRepository {
  static async create(data: CreateAuditLogData, _tx?: unknown): Promise<AuditLogRecord> {
    void _tx;
    const doc = {
      _id: randomUUID(),
      submissionId: data.submissionId ?? null,
      actorId: data.actorId,
      action: data.action,
      reason: data.reason,
      metadata: (data.metadata as Prisma.JsonValue | null) ?? null,
      createdAt: new Date(),
    };
    await (
      await getMongoDb()
    )
      .collection<MongoDoc>('audit_logs')
      .insertOne(doc, { session: asMongoSession(_tx) });
    return hydrate(doc);
  }

  static async list(filter?: {
    contestId?: string;
    seriesSlug?: string;
    domain?: VideoDomain;
  }): Promise<AuditLogRecord[]> {
    const db = await getMongoDb();
    const where: Record<string, unknown> = {};
    if (filter?.contestId || filter?.domain || filter?.seriesSlug) {
      const submissionWhere: Record<string, unknown> = {};
      if (filter.contestId) submissionWhere.contestId = filter.contestId;
      if (filter.domain) submissionWhere.domain = filter.domain;
      if (filter.seriesSlug) {
        const contests = await db
          .collection<MongoDoc>('contests')
          .find({ seriesSlug: filter.seriesSlug }, { projection: { _id: 1 } })
          .toArray();
        submissionWhere.contestId = { $in: contests.map((row) => String(row._id)) };
      }
      const submissions = await db
        .collection<MongoDoc>('submissions')
        .find(submissionWhere, { projection: { _id: 1 } })
        .toArray();
      const ids = submissions.map((row) => String(row._id));
      where.$or = [
        { submissionId: { $in: ids } },
        ...(filter.seriesSlug ? [{ 'metadata.seriesSlug': filter.seriesSlug }] : []),
      ];
    }
    const docs = await db
      .collection<MongoDoc>('audit_logs')
      .find(where)
      .sort({ createdAt: -1 })
      .toArray();
    return Promise.all(
      docs.map((doc) =>
        hydrate({
          _id: String(doc._id),
          submissionId: (doc.submissionId as string | null) ?? null,
          actorId: String(doc.actorId),
          action: doc.action as AuditAction,
          reason: (doc.reason as string | null) ?? null,
          metadata: (doc.metadata as Prisma.JsonValue | null) ?? null,
          createdAt: doc.createdAt as Date,
        }),
      ),
    );
  }
}
