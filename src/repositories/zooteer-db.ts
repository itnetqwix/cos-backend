import { randomUUID } from 'node:crypto';
import {
  Prisma,
  ZooteerAuditAction,
  ZooteerParticipantRole,
  ZooteerParticipantStatus,
  ZooteerRoomEventType,
  ZooteerRoomStatus,
} from '@prisma/client';
import type { ClientSession, Filter } from 'mongodb';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { withMongoTransaction } from '../utils/mongo-tx.js';

export interface ZooteerRoomRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: ZooteerRoomStatus;
  hostId: string;
  createdById: string;
  maxParticipants: number;
  idleTimeoutSeconds: number;
  closedAt: Date | null;
  closedById: string | null;
  deletedAt: Date | null;
  deletedById: string | null;
  livekitRoomName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ZooteerParticipantRecord {
  id: string;
  roomId: string;
  userId: string;
  status: ZooteerParticipantStatus;
  participantRole: ZooteerParticipantRole;
  firstJoinedAt: Date;
  lastJoinedAt: Date;
  leftAt: Date | null;
  disconnectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ZooteerEventRecord {
  id: string;
  roomId: string;
  actorUserId: string;
  type: ZooteerRoomEventType;
  payload: Prisma.JsonValue | null;
  createdAt: Date;
}

export interface ZooteerAuditRecord {
  id: string;
  roomId: string;
  actorUserId: string;
  action: ZooteerAuditAction;
  reason: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

export interface ZooteerInvitationRecord {
  id: string;
  roomId: string;
  inviteeUserId: string;
  tokenHash: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

type RoomWhere = {
  id?: string;
  code?: string;
  deletedAt?: null;
  status?: ZooteerRoomStatus;
  livekitRoomName?: string;
  roomId?: { in: string[] };
};

type ParticipantWhere = {
  id?: string;
  roomId?: string | { in: string[] };
  userId?: string;
  status?: ZooteerParticipantStatus;
};

type InvitationWhere = {
  id?: string;
  roomId?: string;
  inviteeUserId?: string;
  tokenHash?: string;
  acceptedAt?: null;
  revokedAt?: null;
};

export interface ZooteerDb {
  zooteerRoom: {
    create(args: { data: Record<string, unknown> }): Promise<ZooteerRoomRecord>;
    findFirst(args: { where: RoomWhere }): Promise<ZooteerRoomRecord | null>;
    findMany(args: {
      where: RoomWhere;
      orderBy?: { createdAt: 'asc' | 'desc' };
      skip?: number;
      take?: number;
    }): Promise<ZooteerRoomRecord[]>;
    count(args: { where: RoomWhere }): Promise<number>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<ZooteerRoomRecord>;
    updateMany(args: {
      where: RoomWhere;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
  };
  zooteerParticipant: {
    create(args: { data: Record<string, unknown> }): Promise<ZooteerParticipantRecord>;
    findFirst(args: {
      where: ParticipantWhere;
    }): Promise<ZooteerParticipantRecord | null>;
    findMany(args: {
      where: ParticipantWhere;
      orderBy?: { createdAt: 'asc' | 'desc' };
    }): Promise<ZooteerParticipantRecord[]>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<ZooteerParticipantRecord>;
    count(args: { where: ParticipantWhere }): Promise<number>;
  };
  zooteerRoomEvent: {
    create(args: { data: Record<string, unknown> }): Promise<ZooteerEventRecord>;
  };
  zooteerAuditLog: {
    create(args: { data: Record<string, unknown> }): Promise<ZooteerAuditRecord>;
  };
  zooteerInvitation: {
    create(args: { data: Record<string, unknown> }): Promise<ZooteerInvitationRecord>;
    findFirst(args: { where: InvitationWhere }): Promise<ZooteerInvitationRecord | null>;
    findMany(args: {
      where: InvitationWhere;
      orderBy?: { createdAt: 'asc' | 'desc' };
      skip?: number;
      take?: number;
    }): Promise<ZooteerInvitationRecord[]>;
    count(args: { where: InvitationWhere }): Promise<number>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<ZooteerInvitationRecord>;
  };
  /** Row lock. PostgreSQL uses SELECT … FOR UPDATE. The memory double serializes transactions. */
  lockRoom(roomId: string): Promise<void>;
  $transaction<T>(fn: (tx: ZooteerDb) => Promise<T>): Promise<T>;
}

function roomFilter(where: RoomWhere): Filter<MongoDoc> {
  const filter: Filter<MongoDoc> = {};
  if (where.id) filter._id = where.id;
  if (where.code) filter.code = where.code;
  if (where.deletedAt === null) filter.deletedAt = null;
  if (where.status) filter.status = where.status;
  if (where.livekitRoomName) filter.livekitRoomName = where.livekitRoomName;
  if (where.roomId?.in) filter._id = { $in: where.roomId.in };
  return filter;
}

function participantFilter(where: ParticipantWhere): Filter<MongoDoc> {
  const filter: Filter<MongoDoc> = {};
  if (where.id) filter._id = where.id;
  if (typeof where.roomId === 'string') filter.roomId = where.roomId;
  if (where.roomId && typeof where.roomId === 'object')
    filter.roomId = { $in: where.roomId.in };
  if (where.userId) filter.userId = where.userId;
  if (where.status) filter.status = where.status;
  return filter;
}

function invitationFilter(where: InvitationWhere): Filter<MongoDoc> {
  const filter: Filter<MongoDoc> = {};
  if (where.id) filter._id = where.id;
  if (where.roomId) filter.roomId = where.roomId;
  if (where.inviteeUserId) filter.inviteeUserId = where.inviteeUserId;
  if (where.tokenHash) filter.tokenHash = where.tokenHash;
  if (where.acceptedAt === null) filter.acceptedAt = null;
  if (where.revokedAt === null) filter.revokedAt = null;
  return filter;
}

function asRoom(doc: MongoDoc): ZooteerRoomRecord {
  return { ...(doc as unknown as ZooteerRoomRecord), id: String(doc._id) };
}
function asParticipant(doc: MongoDoc): ZooteerParticipantRecord {
  return { ...(doc as unknown as ZooteerParticipantRecord), id: String(doc._id) };
}
function asInvitation(doc: MongoDoc): ZooteerInvitationRecord {
  return { ...(doc as unknown as ZooteerInvitationRecord), id: String(doc._id) };
}

function bindMongo(session?: ClientSession): ZooteerDb {
  const opts = session ? { session } : {};
  return {
    zooteerRoom: {
      async create({ data }) {
        const now = new Date();
        const doc = { _id: randomUUID(), createdAt: now, updatedAt: now, ...data };
        await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_rooms')
          .insertOne(doc, opts);
        return asRoom(doc);
      },
      async findFirst({ where }) {
        const doc = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_rooms')
          .findOne(roomFilter(where), opts);
        return doc ? asRoom(doc) : null;
      },
      async findMany({ where, orderBy, skip, take }) {
        let cursor = (await getMongoDb())
          .collection<MongoDoc>('zooteer_rooms')
          .find(roomFilter(where), opts);
        if (orderBy)
          cursor = cursor.sort({ createdAt: orderBy.createdAt === 'asc' ? 1 : -1 });
        if (skip) cursor = cursor.skip(skip);
        if (take) cursor = cursor.limit(take);
        return (await cursor.toArray()).map(asRoom);
      },
      async count({ where }) {
        return (await getMongoDb())
          .collection<MongoDoc>('zooteer_rooms')
          .countDocuments(roomFilter(where), opts);
      },
      async update({ where, data }) {
        const doc = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_rooms')
          .findOneAndUpdate(
            { _id: where.id },
            { $set: { ...data, updatedAt: new Date() } },
            { returnDocument: 'after', ...opts },
          );
        if (!doc) throw new Error('Zooteer room not found');
        return asRoom(doc);
      },
      async updateMany({ where, data }) {
        const result = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_rooms')
          .updateMany(
            roomFilter(where),
            { $set: { ...data, updatedAt: new Date() } },
            opts,
          );
        return { count: result.modifiedCount };
      },
    },
    zooteerParticipant: {
      async create({ data }) {
        const now = new Date();
        const doc = { _id: randomUUID(), createdAt: now, updatedAt: now, ...data };
        await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_participants')
          .insertOne(doc, opts);
        return asParticipant(doc);
      },
      async findFirst({ where }) {
        const doc = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_participants')
          .findOne(participantFilter(where), opts);
        return doc ? asParticipant(doc) : null;
      },
      async findMany({ where, orderBy }) {
        let cursor = (await getMongoDb())
          .collection<MongoDoc>('zooteer_participants')
          .find(participantFilter(where), opts);
        if (orderBy)
          cursor = cursor.sort({ createdAt: orderBy.createdAt === 'asc' ? 1 : -1 });
        return (await cursor.toArray()).map(asParticipant);
      },
      async update({ where, data }) {
        const doc = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_participants')
          .findOneAndUpdate(
            { _id: where.id },
            { $set: { ...data, updatedAt: new Date() } },
            { returnDocument: 'after', ...opts },
          );
        if (!doc) throw new Error('Zooteer participant not found');
        return asParticipant(doc);
      },
      async count({ where }) {
        return (await getMongoDb())
          .collection<MongoDoc>('zooteer_participants')
          .countDocuments(participantFilter(where), opts);
      },
    },
    zooteerRoomEvent: {
      async create({ data }) {
        const doc = { _id: randomUUID(), createdAt: new Date(), ...data };
        await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_room_events')
          .insertOne(doc, opts);
        return { ...(doc as unknown as ZooteerEventRecord), id: doc._id };
      },
    },
    zooteerAuditLog: {
      async create({ data }) {
        const doc = { _id: randomUUID(), createdAt: new Date(), ...data };
        await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_audit_logs')
          .insertOne(doc, opts);
        return { ...(doc as unknown as ZooteerAuditRecord), id: doc._id };
      },
    },
    zooteerInvitation: {
      async create({ data }) {
        const now = new Date();
        const doc = { _id: randomUUID(), createdAt: now, updatedAt: now, ...data };
        await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_invitations')
          .insertOne(doc, opts);
        return asInvitation(doc);
      },
      async findFirst({ where }) {
        const doc = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_invitations')
          .findOne(invitationFilter(where), opts);
        return doc ? asInvitation(doc) : null;
      },
      async findMany({ where, orderBy, skip, take }) {
        let cursor = (await getMongoDb())
          .collection<MongoDoc>('zooteer_invitations')
          .find(invitationFilter(where), opts);
        if (orderBy)
          cursor = cursor.sort({ createdAt: orderBy.createdAt === 'asc' ? 1 : -1 });
        if (skip) cursor = cursor.skip(skip);
        if (take) cursor = cursor.limit(take);
        return (await cursor.toArray()).map(asInvitation);
      },
      async count({ where }) {
        return (await getMongoDb())
          .collection<MongoDoc>('zooteer_invitations')
          .countDocuments(invitationFilter(where), opts);
      },
      async update({ where, data }) {
        const doc = await (
          await getMongoDb()
        )
          .collection<MongoDoc>('zooteer_invitations')
          .findOneAndUpdate(
            { _id: where.id },
            { $set: { ...data, updatedAt: new Date() } },
            { returnDocument: 'after', ...opts },
          );
        if (!doc) throw new Error('Zooteer invitation not found');
        return asInvitation(doc);
      },
    },
    async lockRoom(roomId: string) {
      await (
        await getMongoDb()
      )
        .collection<MongoDoc>('zooteer_rooms')
        .findOneAndUpdate({ _id: roomId }, { $set: { updatedAt: new Date() } }, opts);
    },
    $transaction(fn) {
      if (session) throw new Error('Nested Zooteer transactions are not used');
      return withMongoTransaction((next) => fn(bindMongo(next)));
    },
  };
}

let current: ZooteerDb = bindMongo();

export function zooteerDb(): ZooteerDb {
  return current;
}

/** Test seam. Pass null to restore the MongoDB store. */
export function setZooteerDb(next: ZooteerDb | null): void {
  current = next ?? bindMongo();
}
