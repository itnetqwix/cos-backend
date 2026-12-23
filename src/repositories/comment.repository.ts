import { randomUUID } from 'node:crypto';
import { getMongoDb } from '../config/mongodb.js';
import type { MongoDoc } from '../utils/mongo-doc.js';

export type CommentRecord = {
  id: string;
  submissionId: string;
  authorId: string;
  body: string;
  createdAt: Date;
  author: {
    id: string;
    name: string;
    avatarObjectKey: string | null;
  };
};

async function withAuthor(doc: MongoDoc): Promise<CommentRecord> {
  const author = await (
    await getMongoDb()
  )
    .collection<MongoDoc>('users')
    .findOne({ _id: doc.authorId }, { projection: { name: 1, avatarObjectKey: 1 } });
  return {
    id: String(doc._id),
    submissionId: String(doc.submissionId),
    authorId: String(doc.authorId),
    body: String(doc.body),
    createdAt: doc.createdAt as Date,
    author: {
      id: String(doc.authorId),
      name: String(author?.name ?? ''),
      avatarObjectKey: (author?.avatarObjectKey as string | null) ?? null,
    },
  };
}

export class CommentRepository {
  static async listBySubmissionId(submissionId: string): Promise<CommentRecord[]> {
    const docs = await (
      await getMongoDb()
    )
      .collection<MongoDoc>('comments')
      .find({ submissionId })
      .sort({ createdAt: -1, _id: -1 })
      .toArray();
    return Promise.all(docs.map(withAuthor));
  }

  static async countForCreator(creatorId: string): Promise<number> {
    const db = await getMongoDb();
    const submissionIds = await db.collection<MongoDoc>('submissions').distinct('_id', {
      creatorId,
    });
    if (submissionIds.length === 0) return 0;
    return db.collection<MongoDoc>('comments').countDocuments({
      submissionId: { $in: submissionIds },
    });
  }

  static async create(data: {
    submissionId: string;
    authorId: string;
    body: string;
  }): Promise<CommentRecord> {
    const doc = {
      _id: randomUUID(),
      submissionId: data.submissionId,
      authorId: data.authorId,
      body: data.body,
      createdAt: new Date(),
    };
    await (await getMongoDb()).collection<MongoDoc>('comments').insertOne(doc);
    return withAuthor(doc);
  }
}
