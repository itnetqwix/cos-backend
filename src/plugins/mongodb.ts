import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import fp from 'fastify-plugin';
import { closeMongo, connectMongo, getMongoDb } from '../config/mongodb.js';

const mongodbPluginAsync: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  await connectMongo();
  fastify.decorate('mongo', await getMongoDb());

  fastify.addHook('onClose', async () => {
    await closeMongo();
  });
};

export const mongodbPlugin = fp(mongodbPluginAsync, {
  name: 'mongodb-plugin',
});
