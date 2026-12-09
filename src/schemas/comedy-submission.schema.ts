import { z } from 'zod';
import { ComedyContentStatus } from '@prisma/client';
import { FastifySchema } from 'fastify';
import { SYSTEM_CONSTANTS } from '../config/constants.js';
import { COMEDY_THUMBNAIL_CONTENT_TYPES } from '../services/storage.service.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from './auth.schema.js';

const title = z.string().trim().min(1).max(120);
const description = z.string().trim().min(1).max(2000);
const attributionName = z.string().trim().min(1).max(120);
const thumbnailTypes = Object.keys(COMEDY_THUMBNAIL_CONTENT_TYPES) as [
  keyof typeof COMEDY_THUMBNAIL_CONTENT_TYPES,
  ...(keyof typeof COMEDY_THUMBNAIL_CONTENT_TYPES)[],
];

export const comedySubmissionBodySchema = z
  .object({
    title,
    description,
    categoryId: z.string().uuid(),
    sourceUrl: z.string().trim().min(1).max(2000),
    sourceCreatorName: attributionName.optional(),
    sourceCreatorUrl: z.string().trim().min(1).max(2000).optional(),
    thumbnailObjectKey: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export type ComedySubmissionBody = z.infer<typeof comedySubmissionBodySchema>;

export const adminComedySubmissionBodySchema = comedySubmissionBodySchema
  .omit({ description: true })
  .extend({
    description: z.string().trim().max(2000).optional(),
    publish: z.boolean().optional(),
  })
  .strict();

export type AdminComedySubmissionBody = z.infer<typeof adminComedySubmissionBodySchema>;

export const comedySubmissionPatchSchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    categoryId: z.string().uuid().optional(),
    sourceUrl: z.string().trim().min(1).max(2000).optional(),
    sourceCreatorName: attributionName.nullable().optional(),
    sourceCreatorUrl: z.string().trim().min(1).max(2000).nullable().optional(),
    thumbnailObjectKey: z.string().trim().min(1).max(300).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export type ComedySubmissionPatch = z.infer<typeof comedySubmissionPatchSchema>;

export const comedyThumbnailPresignSchema = z
  .object({
    contentType: z.enum(thumbnailTypes),
  })
  .strict();

export const creatorSubmissionListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(SYSTEM_CONSTANTS.MAX_PAGE_LIMIT)
      .default(SYSTEM_CONSTANTS.DEFAULT_PAGE_LIMIT),
    status: z.nativeEnum(ComedyContentStatus).optional(),
  })
  .strict();

export type CreatorSubmissionListQuery = z.infer<typeof creatorSubmissionListQuerySchema>;

export const comedySubmissionIdParamSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

const submissionSchema = {
  type: 'object',
  additionalProperties: true,
};

const presignSchema = {
  type: 'object',
  properties: {
    uploadUrl: { type: 'string' },
    objectKey: { type: 'string' },
    expiresInSeconds: { type: 'integer' },
    method: { type: 'string' },
    headers: { type: 'object', additionalProperties: { type: 'string' } },
  },
};

export const createCreatorSubmissionSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Submit a comedy highlight for review',
  description:
    'CREATOR only. Status is PENDING_REVIEW. The source URL is normalized. A duplicate normalized URL is 409.',
  security: [{ bearerAuth: [] }],
  response: {
    201: swaggerSuccessEnvelope(submissionSchema, 'Comedy highlight submitted'),
    400: swaggerErrorEnvelope('Validation error'),
    401: swaggerErrorEnvelope('Unauthorized'),
    403: swaggerErrorEnvelope('Forbidden'),
    409: swaggerErrorEnvelope('A highlight with this source URL already exists'),
  },
};

export const presignComedyThumbnailSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Presign a comedy thumbnail upload',
  description:
    'Private PUT for a comedy/{userId}/{uuid} JPEG, PNG, or WebP. The bucket stays private.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(presignSchema, 'Thumbnail upload prepared'),
    400: swaggerErrorEnvelope('Validation error'),
  },
};

export const listOwnSubmissionsSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'List the authenticated creator submissions',
  description: 'Own rows only. Rejection reasons are included. Object keys are not.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(
      { type: 'object', additionalProperties: true },
      'Comedy submissions retrieved successfully',
    ),
  },
};

export const getOwnSubmissionSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Get one submission owned by the authenticated creator',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(
      submissionSchema,
      'Comedy submission retrieved successfully',
    ),
    404: swaggerErrorEnvelope('Submission not found'),
  },
};

export const patchOwnSubmissionSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Edit a pending or rejected comedy submission',
  description:
    'Owner only. Approved, published, and unpublished rows cannot be edited. A rejected edit returns to PENDING_REVIEW.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(submissionSchema, 'Comedy submission updated'),
    403: swaggerErrorEnvelope('This submission can no longer be edited'),
    404: swaggerErrorEnvelope('Submission not found'),
    409: swaggerErrorEnvelope('A highlight with this source URL already exists'),
  },
};

export const createAdminSubmissionSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Submit a comedy highlight as an administrator',
  description:
    'ADMIN only. The row starts APPROVED and unpublished. publish true is an explicit publish and sets PUBLISHED.',
  security: [{ bearerAuth: [] }],
  response: {
    201: swaggerSuccessEnvelope(submissionSchema, 'Comedy highlight submitted'),
    409: swaggerErrorEnvelope('A highlight with this source URL already exists'),
  },
};

export const patchAdminSubmissionSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Edit comedy highlight fields as an administrator',
  description:
    'ADMIN only. Does not approve, feature, or publish. Removed rows are rejected.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(submissionSchema, 'Comedy highlight updated'),
    400: swaggerErrorEnvelope('This highlight has been removed'),
    404: swaggerErrorEnvelope('Comedy highlight not found'),
  },
};
