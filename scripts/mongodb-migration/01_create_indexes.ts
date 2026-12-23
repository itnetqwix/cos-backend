import { MongoClient, type CreateIndexesOptions, type Db } from 'mongodb';
import { ALL_INDEXES, type IndexSpec } from './index-spec.js';

const dryRun = process.argv.includes('--dry-run');

function requireEnv(name: 'MONGODB_URI' | 'MONGODB_DB_NAME'): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function optionsFor(spec: IndexSpec): CreateIndexesOptions {
  const options: CreateIndexesOptions = {
    name: spec.name,
    unique: spec.unique === true,
  };
  if (spec.partialFilterExpression) {
    options.partialFilterExpression = spec.partialFilterExpression;
  }
  if (spec.collation) {
    options.collation = spec.collation;
  }
  return options;
}

function sameKeys(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  return aKeys.length === bKeys.length && aKeys.every((key) => a[key] === b[key]);
}

async function ensureIndex(db: Db, spec: IndexSpec): Promise<void> {
  const collection = db.collection(spec.collection);
  const existing = await collection.listIndexes().toArray();
  const found = existing.find((index) => index.name === spec.name);

  if (found) {
    const uniqueOk = Boolean(found.unique) === Boolean(spec.unique);
    const keysOk = sameKeys(found.key as Record<string, unknown>, spec.keys);
    if (!uniqueOk || !keysOk) {
      throw new Error(`Index ${spec.name} exists with a different definition`);
    }
    console.log(JSON.stringify({ index: spec.name, status: 'exists' }));
    return;
  }

  if (dryRun) {
    console.log(JSON.stringify({ index: spec.name, status: 'dry-run' }));
    return;
  }

  await collection.createIndex(spec.keys, optionsFor(spec));
  const verified = (await collection.listIndexes().toArray()).find(
    (index) => index.name === spec.name,
  );
  if (!verified) {
    throw new Error(`Index ${spec.name} was not found after create`);
  }
  if (spec.unique && !verified.unique) {
    throw new Error(`Index ${spec.name} is not unique`);
  }
  console.log(JSON.stringify({ index: spec.name, status: 'created' }));
}

async function probeUnique(db: Db): Promise<void> {
  const collection = db.collection('categories');
  const slug = `uidx-probe-${Date.now()}`;
  const firstId = `uidx-probe-a-${Date.now()}`;
  const secondId = `uidx-probe-b-${Date.now()}`;

  try {
    await collection.insertOne({ _id: firstId, slug, name: 'probe' });
    let duplicateRejected = false;
    try {
      await collection.insertOne({ _id: secondId, slug, name: 'probe' });
    } catch (error: unknown) {
      duplicateRejected =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000;
    }
    if (!duplicateRejected) {
      throw new Error('Unique probe failed: duplicate slug was accepted');
    }
    console.log(JSON.stringify({ probe: 'uidx_categories_slug', status: 'enforced' }));
  } finally {
    await collection.deleteMany({ _id: { $in: [firstId, secondId] } });
  }
}

async function main(): Promise<void> {
  if (dryRun && !process.env.MONGODB_URI) {
    for (const spec of ALL_INDEXES) {
      console.log(JSON.stringify({ index: spec.name, collection: spec.collection, status: 'dry-run' }));
    }
    return;
  }

  const uri = requireEnv('MONGODB_URI');
  const dbName = requireEnv('MONGODB_DB_NAME');
  if (dbName !== 'ripskis_staging' && dbName !== 'ripskis_production') {
    throw new Error('MONGODB_DB_NAME must be ripskis_staging or ripskis_production');
  }

  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db(dbName);
    for (const spec of ALL_INDEXES) {
      await ensureIndex(db, spec);
    }
    if (!dryRun) {
      await probeUnique(db);
    }
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'index creation failed');
  process.exitCode = 1;
});
