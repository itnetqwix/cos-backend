import { ZooteerReportCategory, ZooteerReportStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';

export interface ZooteerReportRecord {
  id: string;
  roomId: string;
  reporterId: string;
  reportedUserId: string;
  category: ZooteerReportCategory;
  description: string | null;
  status: ZooteerReportStatus;
  createdAt: Date;
  updatedAt: Date;
  reviewedAt: Date | null;
  reviewedById: string | null;
}

type ReportWhere = {
  id?: string;
  roomId?: string;
  status?: ZooteerReportStatus;
};

export interface ZooteerReportDb {
  zooteerAbuseReport: {
    create(args: { data: Record<string, unknown> }): Promise<ZooteerReportRecord>;
    findFirst(args: { where: ReportWhere }): Promise<ZooteerReportRecord | null>;
    findMany(args: {
      where: ReportWhere;
      orderBy?: { createdAt: 'asc' | 'desc' };
      skip?: number;
      take?: number;
    }): Promise<ZooteerReportRecord[]>;
    count(args: { where: ReportWhere }): Promise<number>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<ZooteerReportRecord>;
  };
}

function asReport(doc: MongoDoc): ZooteerReportRecord {
  return { ...(doc as unknown as ZooteerReportRecord), id: String(doc._id) };
}

function bindMongo(): ZooteerReportDb {
  return {
    zooteerAbuseReport: {
      async create({ data }) {
        const now = new Date();
        const doc = { _id: randomUUID(), createdAt: now, updatedAt: now, ...data };
        await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_abuse_reports')
          .insertOne(doc);
        return asReport(doc);
      },
      async findFirst({ where }) {
        const doc = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_abuse_reports')
          .findOne({
            ...(where.id ? { _id: where.id } : {}),
            ...(where.roomId ? { roomId: where.roomId } : {}),
            ...(where.status ? { status: where.status } : {}),
          });
        return doc ? asReport(doc) : null;
      },
      async findMany({ where, orderBy, skip, take }) {
        let cursor = (await getMongoDb())
          .collection<MongoDoc>('zooteer_abuse_reports')
          .find({
            ...(where.id ? { _id: where.id } : {}),
            ...(where.roomId ? { roomId: where.roomId } : {}),
            ...(where.status ? { status: where.status } : {}),
          });
        if (orderBy)
          cursor = cursor.sort({ createdAt: orderBy.createdAt === 'asc' ? 1 : -1 });
        if (skip) cursor = cursor.skip(skip);
        if (take) cursor = cursor.limit(take);
        return (await cursor.toArray()).map(asReport);
      },
      async count({ where }) {
        return (await getMongoDb())
          .collection<MongoDoc>('zooteer_abuse_reports')
          .countDocuments({
            ...(where.id ? { _id: where.id } : {}),
            ...(where.roomId ? { roomId: where.roomId } : {}),
            ...(where.status ? { status: where.status } : {}),
          });
      },
      async update({ where, data }) {
        const doc = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_abuse_reports')
          .findOneAndUpdate(
            { _id: where.id },
            { $set: { ...data, updatedAt: new Date() } },
            { returnDocument: 'after' },
          );
        if (!doc) throw new Error('Zooteer report not found');
        return asReport(doc);
      },
    },
  };
}

let current: ZooteerReportDb = bindMongo();

export function zooteerReportDb(): ZooteerReportDb {
  return current;
}

export function setZooteerReportDb(next: ZooteerReportDb | null): void {
  current = next ?? bindMongo();
}
