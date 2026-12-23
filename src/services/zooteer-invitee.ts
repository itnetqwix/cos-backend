import { AccountStatus, Role } from '@prisma/client';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';

export interface ZooteerInvitee {
  id: string;
  email: string;
  name: string;
  role: Role;
  accountStatus: AccountStatus;
  emailVerifiedAt: Date | null;
}

async function readInvitee(id: string): Promise<ZooteerInvitee | null> {
  const row = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('users')
    .findOne({ _id: id });
  if (!row) return null;
  return {
    id: String(row._id),
    email: String(row.email),
    name: String(row.name),
    role: row.role as Role,
    accountStatus: row.accountStatus as AccountStatus,
    emailVerifiedAt: (row.emailVerifiedAt as Date | null) ?? null,
  };
}

let lookup: (id: string) => Promise<ZooteerInvitee | null> = readInvitee;

/** Test seam. Pass null to read Prisma again. */
export function setZooteerInviteeLookup(
  next: ((id: string) => Promise<ZooteerInvitee | null>) | null,
): void {
  lookup = next ?? readInvitee;
}

export function findZooteerInvitee(id: string): Promise<ZooteerInvitee | null> {
  return lookup(id);
}
