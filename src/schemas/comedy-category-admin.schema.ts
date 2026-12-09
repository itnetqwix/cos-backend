import { z } from 'zod';
import { FastifySchema } from 'fastify';
import { SYSTEM_CONSTANTS } from '../config/constants.js';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from './auth.schema.js';

const name = z.string().trim().min(1).max(80);
const slug = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase letters, numbers, and hyphens');
const description = z.string().trim().min(1).max(2000);
const sortOrder = z.number().int().min(0).max(10000);

export const comedyCategoryPageQuerySchema = z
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

export type ComedyCategoryPageQuery = z.infer<typeof comedyCategoryPageQuerySchema>;

export const createComedyCategorySchema = z
  .object({
    name,
    slug,
    description: description.optional(),
    sortOrder: sortOrder.optional(),
  })
  .strict();

export type CreateComedyCategoryBody = z.infer<typeof createComedyCategorySchema>;

export const updateComedyCategorySchema = z
  .object({
    name: name.optional(),
    slug: slug.optional(),
    description: description.nullable().optional(),
    sortOrder: sortOrder.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export type UpdateComedyCategoryBody = z.infer<typeof updateComedyCategorySchema>;

export const comedyCategoryStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const comedyCategoryIdParamSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

const categorySchema = { type: 'object', additionalProperties: true };

export const listAdminComedyCategoriesSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'List all comedy categories',
  description: 'ADMIN only. Includes inactive categories and content counts. Does not delete rows.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(categorySchema, 'Comedy categories retrieved successfully'),
    401: swaggerErrorEnvelope('Unauthorized'),
    403: swaggerErrorEnvelope('Forbidden'),
  },
};

export const createAdminComedyCategorySwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Create a comedy category',
  security: [{ bearerAuth: [] }],
  response: {
    201: swaggerSuccessEnvelope(categorySchema, 'Comedy category created'),
    409: swaggerErrorEnvelope('A category with this slug already exists'),
  },
};

export const updateAdminComedyCategorySwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Update comedy category display fields',
  description: 'ADMIN only. Does not change isActive. Use the status route for that.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(categorySchema, 'Comedy category updated'),
    404: swaggerErrorEnvelope('Category not found'),
    409: swaggerErrorEnvelope('A category with this slug already exists'),
  },
};

export const setAdminComedyCategoryStatusSwaggerSchema: FastifySchema = {
  tags: ['Comedy Highlights'],
  summary: 'Activate or deactivate a comedy category',
  description:
    'ADMIN only. Deactivation keeps existing content linked. Inactive categories cannot be used for new submissions.',
  security: [{ bearerAuth: [] }],
  response: {
    200: swaggerSuccessEnvelope(categorySchema, 'Comedy category status updated'),
    404: swaggerErrorEnvelope('Category not found'),
  },
};
