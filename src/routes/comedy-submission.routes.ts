import { FastifyInstance } from 'fastify';
import { Role } from '@prisma/client';
import { ComedySubmissionController } from '../controllers/comedy-submission.controller.js';
import { authorizeRoles, requireActiveCreator } from '../middleware/auth.middleware.js';
import {
  createAdminSubmissionSwaggerSchema,
  createCreatorSubmissionSwaggerSchema,
  getOwnSubmissionSwaggerSchema,
  listOwnSubmissionsSwaggerSchema,
  patchAdminSubmissionSwaggerSchema,
  patchOwnSubmissionSwaggerSchema,
  presignComedyThumbnailSwaggerSchema,
} from '../schemas/comedy-submission.schema.js';

export async function registerComedySubmissionRoutes(fastify: FastifyInstance): Promise<void> {
  const creator = {
    onRequest: [fastify.authenticate, authorizeRoles(Role.CREATOR), requireActiveCreator],
  };
  const admin = {
    onRequest: [fastify.authenticate, authorizeRoles(Role.ADMIN)],
  };

  fastify.post(
    '/comedy/submissions/thumbnail/presign',
    { ...creator, schema: presignComedyThumbnailSwaggerSchema },
    ComedySubmissionController.presign,
  );
  fastify.post(
    '/admin/comedy/highlights/thumbnail/presign',
    { ...admin, schema: presignComedyThumbnailSwaggerSchema },
    ComedySubmissionController.presign,
  );
  fastify.get(
    '/comedy/submissions/me',
    { ...creator, schema: listOwnSubmissionsSwaggerSchema },
    ComedySubmissionController.listMine,
  );
  fastify.get(
    '/comedy/submissions/me/:id',
    { ...creator, schema: getOwnSubmissionSwaggerSchema },
    ComedySubmissionController.getMine,
  );
  fastify.patch(
    '/comedy/submissions/me/:id',
    { ...creator, schema: patchOwnSubmissionSwaggerSchema },
    ComedySubmissionController.updateMine,
  );
  fastify.post(
    '/comedy/submissions',
    { ...creator, schema: createCreatorSubmissionSwaggerSchema },
    ComedySubmissionController.create,
  );
  fastify.post(
    '/admin/comedy/highlights',
    { ...admin, schema: createAdminSubmissionSwaggerSchema },
    ComedySubmissionController.createAsAdmin,
  );
  fastify.patch(
    '/admin/comedy/highlights/:id',
    { ...admin, schema: patchAdminSubmissionSwaggerSchema },
    ComedySubmissionController.updateAsAdmin,
  );
}
