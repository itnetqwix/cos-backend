import type { ClientSession } from 'mongodb';
import { getMongoDb } from '../config/mongodb.js';

export function asMongoSession(tx: unknown): ClientSession | undefined {
  if (tx && typeof tx === 'object' && 'withTransaction' in tx) {
    return tx as ClientSession;
  }
  return undefined;
}

export async function withMongoTransaction<T>(
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const db = await getMongoDb();
  const session = db.client.startSession();
  try {
    let result!: T;
    await session.withTransaction(
      async () => {
        result = await fn(session);
      },
      { maxCommitTimeMS: 30000 },
    );
    return result;
  } finally {
    await session.endSession();
  }
}
