import { MongoClient, type Db } from 'mongodb';
import { env } from './env.js';

const globalForMongo = globalThis as unknown as {
  mongoClient: MongoClient | undefined;
};

function createClient(): MongoClient {
  return new MongoClient(env.MONGODB_URI, {
    maxPoolSize: 10,
    minPoolSize: 0,
    serverSelectionTimeoutMS: 15000,
  });
}

export const mongoClient = globalForMongo.mongoClient ?? createClient();

if (env.NODE_ENV !== 'production') {
  globalForMongo.mongoClient = mongoClient;
}

let connectPromise: Promise<MongoClient> | null = null;

export async function connectMongo(): Promise<MongoClient> {
  if (!env.MONGODB_URI || !env.MONGODB_DB_NAME) {
    throw new Error('MONGODB_URI and MONGODB_DB_NAME are required');
  }
  connectPromise ??= mongoClient.connect();
  return connectPromise;
}

export async function getMongoDb(): Promise<Db> {
  const client = await connectMongo();
  return client.db(env.MONGODB_DB_NAME);
}

export async function closeMongo(): Promise<void> {
  connectPromise = null;
  await mongoClient.close();
}

export const CASE_INSENSITIVE_COLLATION = { locale: 'en', strength: 2 } as const;
