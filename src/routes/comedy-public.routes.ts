import { FastifyInstance } from 'fastify';
import { ComedyPublicController } from '../controllers/comedy-public.controller.js';
import { ComedyLikeController } from '../controllers/comedy-like.controller.js';
import { authenticateOptional, requireActiveCreator } from '../middleware/auth.middleware.js';
import {
  featuredComedyHighlightsSwaggerSchema,
  getComedyHighlightSwaggerSchema,
  likeComedyHighlightSwaggerSchema,
  listComedyCategoriesSwaggerSchema,
  listComedyHighlightsSwaggerSchema,
  unlikeComedyHighlightSwaggerSchema,
} from '../schemas/comedy-public.schema.js';

export async function registerComedyPublicRoutes(fastify: FastifyInstance): Promise<void> {
  const publicRead = { onRequest: [authenticateOptional] };

  fastify.get(
    '/comedy/categories',
    { ...publicRead, schema: listComedyCategoriesSwaggerSchema },
    ComedyPublicController.categories,
  );
  fastify.get(
    '/comedy/highlights/featured',
    { ...publicRead, schema: featuredComedyHighlightsSwaggerSchema },
    ComedyPublicController.featured,
  );
  fastify.get(
    '/comedy/highlights',
    { ...publicRead, schema: listComedyHighlightsSwaggerSchema },
    ComedyPublicController.list,
  );
  fastify.get(
    '/comedy/highlights/:id',
    { ...publicRead, schema: getComedyHighlightSwaggerSchema },
    ComedyPublicController.detail,
  );

  const likeGuards = { onRequest: [fastify.authenticate, requireActiveCreator] };
  fastify.post(
    '/comedy/highlights/:id/like',
    { ...likeGuards, schema: likeComedyHighlightSwaggerSchema },
    ComedyLikeController.like,
  );
  fastify.delete(
    '/comedy/highlights/:id/like',
    { ...likeGuards, schema: unlikeComedyHighlightSwaggerSchema },
    ComedyLikeController.unlike,
  );
}
