import { z } from 'zod';
import { ComedyContentStatus } from '@prisma/client';
import { FastifySchema } from 'fastify';
import { SYSTEM_CONSTANTS } from '../config/constants.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from './auth.schema.js';

export const comedyModerationPageQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(SYSTEM_CONSTANTS.MAX_PAGE_LIMIT)
      .default(SYSTEM_CONSTANTS.DEFAULT_PAGE_LIMIT),
  })
  .strict();

export type ComedyModerationPageQuery = z.infer<typeof comedyModerationPageQuerySchema>;

export const comedyCatalogQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(SYSTEM_CONSTANTS.MAX_PAGE_LIMIT)
      .default(SYSTEM_CONSTANTS.DEFAULT_PAGE_LIMIT),
    q: z.string().trim().min(1).max(80).optional(),
    status: z.nativeEnum(ComedyContentStatus).optional(),
    category: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .optional(),
  })
  .strict();

export type ComedyCatalogQuery = z.infer<typeof comedyCatalogQuerySchema>;

export const comedyModerationIdParamSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const approveComedyHighlightSchema = z
  .object({
    note: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();

export const rejectComedyHighlightSchema = z
  .object({
    reason: z.string().trim().min(1, 'Rejection reason is required').max(2000),
  })
  .strict();

export const emptyModerationBodySchema = z.object({}).strict();

const queueItemSchema = { type: 'object', additionalProperties: true };
const decisionSchema = { type: 'object', additionalProperties: true };

function actionSchema(summary: string, message: string): FastifySchema {
  return {
    tags: ['Comedy Highlights'],
    summary,
    security: [{ bearerAuth: [] }],
    params: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string', format: 'uuid' } },
    },
    response: {
      200: swaggerSuccessEnvelope(decisionSchema, message),
      401: swaggerErrorEnvelope('Unauthorized'),
      403: swaggerErrorEnvelope('Forbidden'),
      404: swaggerErrorEnvelope('Comedy highlight not found'),
      409: swaggerErrorEnvelope('This highlight cannot make that transition'),
    },
  };
}

export const listComedyCatalogSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'List comedy highlights for administrators',
  description:
    'ADMIN only. Every non-deleted highlight. Optional title search, status, and category slug. Object keys are not returned.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(
      { type: 'object', additionalProperties: true },
      'Comedy highlights retrieved successfully',
    ),
    401: swaggerErrorEnvelope('Unauthorized'),
    403: swaggerErrorEnvelope('Forbidden'),
  },
};

export const removeComedyHighlightSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Soft-delete a comedy highlight',
  description:
    'ADMIN only. Sets deletedAt and writes a REMOVE moderation event in the same transaction. Missing and already-deleted rows are 404.',
  security: [{ bearerAuth: [] }],
  params: {
    type: 'object',
    required: ['id'],
    properties: { id: { type: 'string', format: 'uuid' } },
  },
  response: {
    200: swaggerSuccessEnvelope(decisionSchema, 'Comedy highlight removed'),
    401: swaggerErrorEnvelope('Unauthorized'),
    403: swaggerErrorEnvelope('Forbidden'),
    404: swaggerErrorEnvelope('Comedy highlight not found'),
  },
};

export const listComedyModerationQueueSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'List comedy highlights waiting for review',
  description:
    'ADMIN only. PENDING_REVIEW rows that are not soft-deleted. Object keys are not returned.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(
      { type: 'object', additionalProperties: true },
      'Comedy moderation queue retrieved successfully',
    ),
  },
};

export const approveComedyHighlightSwaggerSchema = actionSchema(
  'Approve a comedy highlight without publishing it',
  'Comedy highlight approved',
);

export const rejectComedyHighlightSwaggerSchema = actionSchema(
  'Reject a comedy highlight',
  'Comedy highlight rejected',
);

export const publishComedyHighlightSwaggerSchema = actionSchema(
  'Publish an approved comedy highlight',
  'Comedy highlight published',
);

export const unpublishComedyHighlightSwaggerSchema = actionSchema(
  'Unpublish a comedy highlight',
  'Comedy highlight unpublished',
);

export const featureComedyHighlightSwaggerSchema = actionSchema(
  'Feature a published comedy highlight',
  'Comedy highlight featured',
);

export const unfeatureComedyHighlightSwaggerSchema = actionSchema(
  'Remove a comedy highlight from featured',
  'Comedy highlight unfeatured',
);

export const getComedyHighlightReviewSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Read one comedy highlight for moderation',
  description:
    'ADMIN only. Returns the normalized source URL and a YouTube embed URL so a pending highlight can be played. Object keys are not returned.',
  security: [{ bearerAuth: [] }],
  params: {
    type: 'object',
    required: ['id'],
    properties: { id: { type: 'string', format: 'uuid' } },
  },
  response: {
    200: swaggerSuccessEnvelope(
      queueItemSchema,
      'Comedy highlight retrieved successfully',
    ),
    401: swaggerErrorEnvelope('Unauthorized'),
    403: swaggerErrorEnvelope('Forbidden'),
    404: swaggerErrorEnvelope('Comedy highlight not found'),
  },
};

export const listComedyModerationHistorySwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'List moderation events for a comedy highlight',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(
      {
        type: 'object',
        properties: { items: { type: 'array', items: queueItemSchema } },
      },
      'Comedy moderation history retrieved successfully',
    ),
    404: swaggerErrorEnvelope('Comedy highlight not found'),
  },
};
