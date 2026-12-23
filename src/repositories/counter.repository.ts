import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import {
  CounterPending,
  CounterRecord,
  SpecialDate,
  SpecialMode,
  WeekdayMultipliers,
} from '../services/counter-clock.js';

export const COUNTER_ID = 'singleton';

export interface CounterAuditWrite {
  actorId: string;
  createdAt: Date;
  before: unknown;
  after: unknown;
}

export interface CounterAuditEntry {
  id: string;
  actorId: string;
  createdAt: string;
  before: unknown;
  after: unknown;
}

export interface CounterStore {
  load(): Promise<CounterRecord | null>;
  createIfMissing(record: CounterRecord): Promise<CounterRecord>;
  save(record: CounterRecord, audit?: CounterAuditWrite | null): Promise<CounterRecord>;
  listAudits(limit: number): Promise<CounterAuditEntry[]>;
}

function asWeekdays(value: Prisma.JsonValue): WeekdayMultipliers {
  if (
    !Array.isArray(value) ||
    value.length !== 7 ||
    value.some((item) => typeof item !== 'number' || !Number.isFinite(item))
  ) {
    throw new Error('Stored weekday multipliers are invalid');
  }
  return [...value] as WeekdayMultipliers;
}

function asMode(value: string): SpecialMode {
  return value === 'stack' ? 'stack' : 'override';
}

function asSpecialDates(value: Prisma.JsonValue): SpecialDate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    if (typeof row.label !== 'string' || typeof row.multiplier !== 'number') return [];
    return [
      {
        label: row.label,
        month: Number(row.month),
        day: Number(row.day),
        multiplier: row.multiplier,
        mode: row.mode === 'stack' ? 'stack' : 'override',
        recurring: row.recurring !== false,
        startDate: typeof row.startDate === 'string' ? row.startDate : null,
        endDate: typeof row.endDate === 'string' ? row.endDate : null,
        priority: typeof row.priority === 'number' ? row.priority : 0,
      },
    ];
  });
}

function asPending(value: Prisma.JsonValue): CounterPending | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.effectiveAt !== 'string') return null;
  return {
    effectiveAt: row.effectiveAt,
    endsAt: typeof row.endsAt === 'string' ? row.endsAt : null,
    estimatedUsers:
      typeof row.estimatedUsers === 'string' ? row.estimatedUsers : undefined,
    averageUsesPerUserPerDay:
      typeof row.averageUsesPerUserPerDay === 'number'
        ? row.averageUsesPerUserPerDay
        : undefined,
    manualRatePerSecond:
      typeof row.manualRatePerSecond === 'number' || row.manualRatePerSecond === null
        ? (row.manualRatePerSecond as number | null)
        : undefined,
    weekdayMultipliers: Array.isArray(row.weekdayMultipliers)
      ? asWeekdays(row.weekdayMultipliers as Prisma.JsonValue)
      : undefined,
    fridayBoost: typeof row.fridayBoost === 'number' ? row.fridayBoost : undefined,
    weekendBoost: typeof row.weekendBoost === 'number' ? row.weekendBoost : undefined,
    april20Multiplier:
      typeof row.april20Multiplier === 'number' ? row.april20Multiplier : undefined,
    specialMonth: typeof row.specialMonth === 'number' ? row.specialMonth : undefined,
    specialDay: typeof row.specialDay === 'number' ? row.specialDay : undefined,
    specialMode:
      row.specialMode === 'stack' || row.specialMode === 'override'
        ? row.specialMode
        : undefined,
    specialDates: Array.isArray(row.specialDates)
      ? asSpecialDates(row.specialDates as Prisma.JsonValue)
      : undefined,
    timezone: typeof row.timezone === 'string' ? row.timezone : undefined,
  };
}

function toRecord(row: {
  startingEstimate: string;
  remainderMicros: number;
  anchorAt: Date;
  paused: boolean;
  enabled: boolean;
  frozenHits: string | null;
  estimatedUsers: string;
  averageUsesPerUserPerDay: number;
  manualRatePerSecond: number | null;
  useAssumptions: boolean;
  baseRatePerSecond: number;
  weekdayMultipliers: Prisma.JsonValue;
  fridayBoost: number;
  weekendBoost: number;
  april20Multiplier: number;
  specialMonth: number;
  specialDay: number;
  specialMode: string;
  specialDates: Prisma.JsonValue;
  pendingConfig: Prisma.JsonValue | null;
  timezone: string;
  provisional: boolean;
  title: string;
  subtitle: string;
  updatedAt: Date;
  updatedById: string | null;
}): CounterRecord {
  return {
    startingEstimate: row.startingEstimate,
    remainderMicros: row.remainderMicros,
    anchorAt: row.anchorAt,
    paused: row.paused,
    enabled: row.enabled,
    frozenHits: row.frozenHits,
    estimatedUsers: row.estimatedUsers,
    averageUsesPerUserPerDay: row.averageUsesPerUserPerDay,
    manualRatePerSecond: row.manualRatePerSecond,
    useAssumptions: row.useAssumptions,
    baseRatePerSecond: row.baseRatePerSecond,
    weekdayMultipliers: asWeekdays(row.weekdayMultipliers),
    fridayBoost: row.fridayBoost,
    weekendBoost: row.weekendBoost,
    april20Multiplier: row.april20Multiplier,
    specialMonth: row.specialMonth,
    specialDay: row.specialDay,
    specialMode: asMode(row.specialMode),
    specialDates: asSpecialDates(row.specialDates),
    pending: asPending(row.pendingConfig),
    timezone: row.timezone,
    provisional: row.provisional,
    title: row.title,
    subtitle: row.subtitle,
    updatedAt: row.updatedAt,
    updatedById: row.updatedById,
  };
}

function toData(record: CounterRecord) {
  return {
    startingEstimate: record.startingEstimate,
    remainderMicros: record.remainderMicros,
    anchorAt: record.anchorAt,
    paused: record.paused,
    enabled: record.enabled,
    frozenHits: record.frozenHits,
    estimatedUsers: record.estimatedUsers,
    averageUsesPerUserPerDay: record.averageUsesPerUserPerDay,
    manualRatePerSecond: record.manualRatePerSecond,
    useAssumptions: record.useAssumptions,
    baseRatePerSecond: record.baseRatePerSecond,
    weekdayMultipliers: record.weekdayMultipliers,
    fridayBoost: record.fridayBoost,
    weekendBoost: record.weekendBoost,
    april20Multiplier: record.april20Multiplier,
    specialMonth: record.specialMonth,
    specialDay: record.specialDay,
    specialMode: record.specialMode,
    specialDates: record.specialDates,
    pendingConfig: record.pending,
    timezone: record.timezone,
    provisional: record.provisional,
    title: record.title,
    subtitle: record.subtitle,
    updatedAt: new Date(),
    updatedById: record.updatedById,
  };
}

function fromDoc(row: MongoDoc) {
  return toRecord({
    startingEstimate: String(row.startingEstimate),
    remainderMicros: Number(row.remainderMicros),
    anchorAt: row.anchorAt as Date,
    paused: Boolean(row.paused),
    enabled: Boolean(row.enabled),
    frozenHits: (row.frozenHits as string | null) ?? null,
    estimatedUsers: String(row.estimatedUsers),
    averageUsesPerUserPerDay: Number(row.averageUsesPerUserPerDay),
    manualRatePerSecond:
      row.manualRatePerSecond == null ? null : Number(row.manualRatePerSecond),
    useAssumptions: Boolean(row.useAssumptions),
    baseRatePerSecond: Number(row.baseRatePerSecond),
    weekdayMultipliers: row.weekdayMultipliers as Prisma.JsonValue,
    fridayBoost: Number(row.fridayBoost),
    weekendBoost: Number(row.weekendBoost),
    april20Multiplier: Number(row.april20Multiplier),
    specialMonth: Number(row.specialMonth),
    specialDay: Number(row.specialDay),
    specialMode: String(row.specialMode),
    specialDates: row.specialDates as Prisma.JsonValue,
    pendingConfig: (row.pendingConfig as Prisma.JsonValue | null) ?? null,
    timezone: String(row.timezone),
    provisional: Boolean(row.provisional),
    title: String(row.title),
    subtitle: String(row.subtitle),
    updatedAt: row.updatedAt as Date,
    updatedById: (row.updatedById as string | null) ?? null,
  });
}

const mongoStore: CounterStore = {
  async load() {
    const row = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('ripskis_counter')
      .findOne({ _id: COUNTER_ID });
    return row ? fromDoc(row) : null;
  },
  async createIfMissing(record) {
    const collection = (await getMongoDb()).collection<MongoDoc>('ripskis_counter');
    await collection.updateOne(
      { _id: COUNTER_ID },
      { $setOnInsert: { ...toData(record), _id: COUNTER_ID } },
      { upsert: true },
    );
    const row = await collection.findOne({ _id: COUNTER_ID });
    return fromDoc(row!);
  },
  async save(record, audit) {
    const db = await getMongoDb();
    const session = db.client.startSession();
    try {
      let saved: MongoDoc | null = null;
      await session.withTransaction(async () => {
        saved = await db
          .collection<MongoDoc>('ripskis_counter')
          .findOneAndUpdate(
            { _id: COUNTER_ID },
            { $set: toData(record) },
            { returnDocument: 'after', session },
          );
        if (audit) {
          await db.collection<MongoDoc>('ripskis_counter_audits').insertOne(
            {
              _id: randomUUID(),
              actorId: audit.actorId,
              createdAt: audit.createdAt,
              before: audit.before,
              after: audit.after,
            },
            { session },
          );
        }
      });
      return fromDoc(saved!);
    } finally {
      await session.endSession();
    }
  },
  async listAudits(limit) {
    const rows = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('ripskis_counter_audits')
      .find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return rows.map((row) => ({
      id: String(row._id),
      actorId: String(row.actorId),
      createdAt: (row.createdAt as Date).toISOString(),
      before: row.before,
      after: row.after,
    }));
  },
};

let override: CounterStore | null = null;

export function setCounterStoreForTests(store: CounterStore | null): void {
  override = store;
}

export function getCounterStore(): CounterStore {
  return override ?? mongoStore;
}
