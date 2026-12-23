import { getMongoDb } from '../config/mongodb.js';

/** Confirms the process can reach MongoDB. The error is left for the caller to log. */
export const healthChecks = {
  async assertDatabaseReady(): Promise<void> {
    const db = await getMongoDb();
    await db.command({ ping: 1 });
  },
};

export async function assertDatabaseReady(): Promise<void> {
  await healthChecks.assertDatabaseReady();
}
