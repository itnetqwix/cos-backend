import { FastifyInstance } from 'fastify';
import { Role } from '@prisma/client';
import { ComedyCategoryAdminController } from '../controllers/comedy-category-admin.controller.js';
import { authorizeRoles } from '../middleware/auth.middleware.js';
import {
  createAdminComedyCategorySwaggerSchema,
  listAdminComedyCategoriesSwaggerSchema,
  setAdminComedyCategoryStatusSwaggerSchema,
  updateAdminComedyCategorySwaggerSchema,
} from '../schemas/comedy-category-admin.schema.js';

export async function registerComedyCategoryAdminRoutes(fastify: FastifyInstance): Promise<void> {
  const admin = { onRequest: [fastify.authenticate, authorizeRoles(Role.ADMIN)] };

  fastify.get(
    '/admin/comedy/categories',
    { ...admin, schema: listAdminComedyCategoriesSwaggerSchema },
    ComedyCategoryAdminController.list,
  );
  fastify.post(
    '/admin/comedy/categories',
    { ...admin, schema: createAdminComedyCategorySwaggerSchema },
    ComedyCategoryAdminController.create,
  );
  fastify.patch(
    '/admin/comedy/categories/:id/status',
    { ...admin, schema: setAdminComedyCategoryStatusSwaggerSchema },
    ComedyCategoryAdminController.setStatus,
  );
  fastify.patch(
    '/admin/comedy/categories/:id',
    { ...admin, schema: updateAdminComedyCategorySwaggerSchema },
    ComedyCategoryAdminController.update,
  );
}
