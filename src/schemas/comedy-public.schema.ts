import { z } from 'zod';
import { FastifySchema } from 'fastify';
import { SYSTEM_CONSTANTS } from '../config/constants.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from './auth.schema.js';

/**
 * Public Comedy Highlights reads (CH-3).
 * Sort is a closed enum. Callers cannot name Prisma fields.
 */

export const comedyHighlightSortSchema = z.enum(['latest', 'most_liked', 'trending']);

export const listComedyHighlightsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(SYSTEM_CONSTANTS.MAX_PAGE_LIMIT)
      .default(SYSTEM_CONSTANTS.DEFAULT_PAGE_LIMIT),
    category: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .optional(),
    sort: comedyHighlightSortSchema.default('latest'),
    q: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export type ListComedyHighlightsQuery = z.infer<typeof listComedyHighlightsQuerySchema>;

export const featuredComedyHighlightsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(24).default(8),
  })
  .strict();

export type FeaturedComedyHighlightsQuery = z.infer<typeof featuredComedyHighlightsQuerySchema>;

export const comedyHighlightIdParamSchema = z
  .object({
    id: z.string().uuid('Highlight id must be a valid UUID'),
  })
  .strict();

const highlightSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    description: { type: 'string' },
    category: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        slug: { type: 'string' },
      },
    },
    platform: { type: 'string', enum: ['YOUTUBE', 'INSTAGRAM', 'TIKTOK'] },
    normalizedUrl: { type: 'string' },
    embedPath: { type: 'string', nullable: true },
    embedUrl: { type: 'string', nullable: true },
    sourceCreatorName: { type: 'string', nullable: true },
    sourceCreatorUrl: { type: 'string', nullable: true },
    thumbnailUrl: { type: 'string', nullable: true },
    likeCount: { type: 'integer' },
    isFeatured: { type: 'boolean' },
    publishedAt: { type: 'string', nullable: true },
    likedByMe: { type: 'boolean' },
  },
};

const paginatedHighlightsSchema = {
  type: 'object',
  properties: {
    items: { type: 'array', items: highlightSchema },
    pagination: { type: 'object', additionalProperties: true },
  },
};

const querystring = {
  type: 'object',
  additionalProperties: false,
  properties: {
    page: { type: 'string' },
    limit: { type: 'string' },
    category: { type: 'string' },
    sort: { type: 'string', enum: ['latest', 'most_liked', 'trending'] },
    q: { type: 'string' },
  },
};

export const listComedyHighlightsSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'List published comedy highlights',
  description:
    'Public. Published, non-deleted highlights in an active category. sort is latest, most_liked, or trending. trending counts likes from the last 7 days UTC.',
  querystring,
  response: {
    200: swaggerSuccessEnvelope(paginatedHighlightsSchema, 'Comedy highlights retrieved successfully'),
    400: swaggerErrorEnvelope('Validation error'),
  },
};

export const featuredComedyHighlightsSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'List featured published comedy highlights',
  description:
    'Public. Featured flag, published, not deleted, active category. Ordered by featuredAt descending.',
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: { limit: { type: 'string' } },
  },
  response: {
    200: swaggerSuccessEnvelope(
      { type: 'object', properties: { items: { type: 'array', items: highlightSchema } } },
      'Featured comedy highlights retrieved successfully',
    ),
    400: swaggerErrorEnvelope('Validation error'),
  },
};

export const listComedyCategoriesSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'List active comedy categories',
  description: 'Public. Inactive categories are omitted. publishedCount counts public highlights.',
  response: {
    200: swaggerSuccessEnvelope(
      {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                slug: { type: 'string' },
                description: { type: 'string', nullable: true },
                sortOrder: { type: 'integer' },
                publishedCount: { type: 'integer' },
              },
            },
          },
        },
      },
      'Comedy categories retrieved successfully',
    ),
  },
};

export const getComedyHighlightSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Get one published comedy highlight',
  description:
    'Public. Unpublished, rejected, pending, and soft-deleted rows are not found. Object keys and moderation fields are not returned.',
  params: {
    type: 'object',
    required: ['id'],
    properties: { id: { type: 'string', format: 'uuid' } },
  },
  response: {
    200: swaggerSuccessEnvelope(highlightSchema, 'Comedy highlight retrieved successfully'),
    404: swaggerErrorEnvelope('Comedy highlight not found'),
  },
};

const likeResultSchema = {
  type: 'object',
  properties: {
    liked: { type: 'boolean' },
    likeCount: { type: 'integer' },
  },
};

const likeParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', format: 'uuid' } },
};

export const likeComedyHighlightSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Like a published comedy highlight',
  description:
    'Authenticated active user. One like per user. A repeat like does not increment likeCount. Unpublished, deleted, and inactive-category rows are not found.',
  security: [{ bearerAuth: [] }],
  params: likeParams,
  response: {
    200: swaggerSuccessEnvelope(likeResultSchema, 'Comedy highlight liked'),
    401: swaggerErrorEnvelope('Unauthorized'),
    403: swaggerErrorEnvelope('Forbidden: This creator account is blocked'),
    404: swaggerErrorEnvelope('Comedy highlight not found'),
  },
};

export const unlikeComedyHighlightSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Remove a like from a published comedy highlight',
  description:
    'Authenticated active user. likeCount decrements only when this user had a like. It does not go below zero.',
  security: [{ bearerAuth: [] }],
  params: likeParams,
  response: {
    200: swaggerSuccessEnvelope(likeResultSchema, 'Comedy highlight unliked'),
    401: swaggerErrorEnvelope('Unauthorized'),
    403: swaggerErrorEnvelope('Forbidden: This creator account is blocked'),
    404: swaggerErrorEnvelope('Comedy highlight not found'),
  },
};
