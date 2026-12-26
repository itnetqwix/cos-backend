/**
 * Admin bootstrap for the single Ripskis MongoDB deployment.
 * Reads credentials from CLI flags or temporary environment variables.
 * Does not print email, password, hash, or connection strings.
 *
 * Accepted inputs (first match wins):
 * - `--email` / `--password` / `--name`
 * - `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME`
 * - `RIPSKIS_ADMIN_EMAIL` / `RIPSKIS_ADMIN_PASSWORD` / `RIPSKIS_ADMIN_NAME`
 *
 * Idempotent: creates one ADMIN user, or ensures an existing email has
 * `role: 'ADMIN'`. Unrelated user fields are left unchanged.
 */
import { randomUUID } from 'node:crypto';
import {
  CASE_INSENSITIVE_COLLATION,
  closeMongo,
  connectMongo,
  getMongoDb,
} from '../src/config/mongodb.js';
import { env } from '../src/config/env.js';
import { hashPassword } from '../src/utils/crypto.js';

type UserDoc = {
  _id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: 'ADMIN' | 'CREATOR';
  accountStatus: 'ACTIVE' | 'BLOCKED';
  testerStatus: 'NOT_VERIFIED' | 'VERIFIED' | 'SUSPENDED' | 'REVOKED';
  testerBio: string | null;
  reviewApprovalEnabled: boolean;
  avatarObjectKey: string | null;
  emailVerifiedAt: Date | null;
  pledgeIntroSeenAt: Date | null;
  pledgeIntroVersion: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function flagValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index < 0) return undefined;
  return process.argv[index + 1];
}

function firstNonEmpty(...values: Array<string | undefined>): string {
  for (const value of values) {
    if (value?.trim()) return value.trim();
  }
  return '';
}

function readCredentials(): { email: string; password: string; name: string } {
  const email = firstNonEmpty(
    flagValue('--email'),
    process.env.ADMIN_EMAIL,
    process.env.RIPSKIS_ADMIN_EMAIL,
  ).toLowerCase();
  const password = firstNonEmpty(
    flagValue('--password'),
    process.env.ADMIN_PASSWORD,
    process.env.RIPSKIS_ADMIN_PASSWORD,
  );
  const name =
    firstNonEmpty(
      flagValue('--name'),
      process.env.ADMIN_NAME,
      process.env.RIPSKIS_ADMIN_NAME,
    ) || 'Ripskis Admin';

  if (!email || !password) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD are required');
  }
  if (password.length < 6) {
    throw new Error('ADMIN_PASSWORD must be at least 6 characters');
  }
  return { email, password, name };
}

async function main(): Promise<void> {
  if (env.MONGODB_DB_NAME !== 'ripskis_staging' && env.MONGODB_DB_NAME !== 'ripskis_production') {
    throw new Error('MONGODB_DB_NAME must be ripskis_staging or ripskis_production');
  }

  const { email, password, name } = readCredentials();
  await connectMongo();
  const users = (await getMongoDb()).collection<UserDoc>('users');
  const existing = await users.findOne({ email }, { collation: CASE_INSENSITIVE_COLLATION });
  const now = new Date();

  if (existing) {
    const update: Partial<UserDoc> = {
      role: 'ADMIN',
      passwordHash: await hashPassword(password),
      updatedAt: now,
    };
    if (!existing.emailVerifiedAt) {
      update.emailVerifiedAt = now;
    }
    if (firstNonEmpty(flagValue('--name'), process.env.ADMIN_NAME, process.env.RIPSKIS_ADMIN_NAME)) {
      update.name = name;
    }
    await users.updateOne({ _id: existing._id }, { $set: update });
    const verified = await users.findOne(
      { _id: existing._id },
      { projection: { role: 1, emailVerifiedAt: 1 } },
    );
    if (verified?.role !== 'ADMIN') {
      throw new Error('existing user was not promoted to ADMIN');
    }
    console.log(JSON.stringify({ ok: true, action: 'ensured', role: 'ADMIN' }));
    return;
  }

  const passwordHash = await hashPassword(password);
  const doc: UserDoc = {
    _id: randomUUID(),
    email,
    passwordHash,
    name,
    role: 'ADMIN',
    accountStatus: 'ACTIVE',
    testerStatus: 'NOT_VERIFIED',
    testerBio: null,
    reviewApprovalEnabled: false,
    avatarObjectKey: null,
    emailVerifiedAt: now,
    pledgeIntroSeenAt: null,
    pledgeIntroVersion: null,
    createdAt: now,
    updatedAt: now,
  };

  await users.insertOne(doc);
  const created = await users.findOne(
    { _id: doc._id },
    { projection: { role: 1, emailVerifiedAt: 1 } },
  );
  if (created?.role !== 'ADMIN' || !created.emailVerifiedAt) {
    throw new Error('admin insert verification failed');
  }
  console.log(JSON.stringify({ ok: true, action: 'created', role: 'ADMIN' }));
}

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'bootstrap failed';
    console.error(message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeMongo();
  });
