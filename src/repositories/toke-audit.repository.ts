import { randomUUID } from 'node:crypto';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { escapeRegex } from '../utils/mongo-doc.js';

export type TokeEntityType =
  'TESTER' | 'APPLICATION' | 'PRODUCT' | 'CATEGORY' | 'PROPOSAL' | 'REVIEW';

export interface CreateTokeAuditInput {
  actorId: string;
  entityType: TokeEntityType | string;
  entityId: string;
  action: string;
  reason?: string | null;
  details?: Record<string, unknown> | null;
}

export interface ListTokeAuditQuery {
  entityType?: string;
  entityId?: string;
  actorId?: string;
  action?: string;
  search?: string;
  fromDate?: Date;
  toDate?: Date;
  skip?: number;
  take?: number;
}

export interface TokeAuditRow {
  id: string;
  actorId: string;
  actor: { id: string; name: string; email: string; role: string };
  entityType: string;
  entityId: string;
  action: string;
  reason: string | null;
  details: unknown | null;
  createdAt: Date;
}

export class TokeAuditRepository {
  static async record(input: CreateTokeAuditInput): Promise<void> {
    try {
      await (await getMongoDb()).collection<MongoDoc>('toke_audit_logs').insertOne({
        _id: randomUUID(),
        actorId: input.actorId,
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        reason: input.reason ?? null,
        details: input.details ?? null,
        createdAt: new Date(),
      });
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.error('Failed to record TokeAuditLog:', err);
      }
    }
  }

  static async listPage(
    query: ListTokeAuditQuery,
  ): Promise<{ rows: TokeAuditRow[]; total: number }> {
    const where: Record<string, unknown> = {};
    if (query.entityType) where.entityType = query.entityType;
    if (query.entityId) where.entityId = query.entityId;
    if (query.actorId) where.actorId = query.actorId;
    if (query.action) where.action = query.action;
    if (query.fromDate || query.toDate) {
      where.createdAt = {
        ...(query.fromDate ? { $gte: query.fromDate } : {}),
        ...(query.toDate ? { $lte: query.toDate } : {}),
      };
    }
    if (query.search) {
      const regex = { $regex: escapeRegex(query.search), $options: 'i' };
      where.$or = [{ action: regex }, { reason: regex }, { entityId: regex }];
    }
    const collection = (await getMongoDb()).collection<MongoDoc>('toke_audit_logs');
    const [total, docs] = await Promise.all([
      collection.countDocuments(where),
      collection
        .find(where)
        .sort({ createdAt: -1 })
        .skip(query.skip ?? 0)
        .limit(query.take ?? 20)
        .toArray(),
    ]);
    const rows = await Promise.all(
      docs.map(async (row) => {
        const actor = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('users')
          .findOne({ _id: row.actorId });
        return {
          id: String(row._id),
          actorId: String(row.actorId),
          actor: {
            id: String(actor?._id ?? row.actorId),
            name: String(actor?.name ?? ''),
            email: String(actor?.email ?? ''),
            role: String(actor?.role ?? ''),
          },
          entityType: String(row.entityType),
          entityId: String(row.entityId),
          action: String(row.action),
          reason: (row.reason as string | null) ?? null,
          details: row.details ?? null,
          createdAt: row.createdAt as Date,
        };
      }),
    );
    return { total, rows };
  }
}
