import { MongoClient } from 'mongodb';

function requireEnv(name: 'MONGODB_URI' | 'MONGODB_DB_NAME'): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

async function main(): Promise<void> {
  const uri = requireEnv('MONGODB_URI');
  const dbName = requireEnv('MONGODB_DB_NAME');
  const client = new MongoClient(uri);

  try {
    await client.connect();
    const db = client.db(dbName);
    const ping = await db.command({ ping: 1 });
    const hello = await client.db('admin').command({ hello: 1 });
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();

    const session = client.startSession();
    let transactionOk = false;
    try {
      await session.withTransaction(async () => {
        await db.collection('categories').findOne({}, { session });
      });
      transactionOk = true;
    } finally {
      await session.endSession();
    }

    console.log(
      JSON.stringify({
        ok: ping.ok === 1,
        db: dbName,
        collections: collections.length,
        replicaSet: typeof hello.setName === 'string' ? hello.setName : null,
        isWritablePrimary: Boolean(hello.isWritablePrimary ?? hello.ismaster),
        transactions: transactionOk,
      }),
    );
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'connection verification failed');
  process.exitCode = 1;
});
