import { randomUUID } from 'node:crypto';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';
import { withApiId } from '../utils/mongo-id.js';

async function withIssuer(doc: {
  _id: string;
  creatorId: string;
  issuedById: string;
  reason: string;
  createdAt: Date;
}) {
  const issuer = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('users')
    .findOne({ _id: doc.issuedById }, { projection: { name: 1, email: 1 } });
  return {
    ...withApiId(doc),
    issuedBy: issuer
      ? { id: String(issuer._id), name: String(issuer.name), email: String(issuer.email) }
      : { id: doc.issuedById, name: '', email: '' },
  };
}

export class CreatorWarningRepository {
  static async create(data: { creatorId: string; issuedById: string; reason: string }) {
    const doc = {
      _id: randomUUID(),
      creatorId: data.creatorId,
      issuedById: data.issuedById,
      reason: data.reason,
      createdAt: new Date(),
    };
    await (await getMongoDb()).collection<MongoDoc>('creator_warnings').insertOne(doc);
    return withIssuer(doc);
  }

  static async listByCreator(creatorId: string) {
    const docs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('creator_warnings')
      .find({ creatorId })
      .sort({ createdAt: -1, _id: -1 })
      .toArray();
    return Promise.all(
      docs.map((doc) =>
        withIssuer({
          _id: String(doc._id),
          creatorId: String(doc.creatorId),
          issuedById: String(doc.issuedById),
          reason: String(doc.reason),
          createdAt: doc.createdAt as Date,
        }),
      ),
    );
  }
}
