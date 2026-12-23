import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';

export async function potCol(name: string) {
  return (await getMongoDb()).collection<MongoDoc>(name);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function potId(doc: MongoDoc): any {
  return { ...doc, id: String(doc._id) };
}

export async function userBrief(id: string | null | undefined) {
  if (!id) return null;
  const row = await (await potCol('users')).findOne({ _id: id });
  if (!row) return null;
  return { id: String(row._id), name: String(row.name), email: String(row.email) };
}
