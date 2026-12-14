import { FastifySchema } from 'fastify';
import { z } from 'zod';

const email = z.string().trim().email('Invalid email address format').toLowerCase();

export const datingRegisterSchema = z.object({
  email,
  password: z.string().min(6, 'Password must be at least 6 characters long'),
});

export const datingLoginSchema = z.object({
  email,
  password: z.string().min(1, 'Password is required'),
});

const credentialsBody = {
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string' },
    password: { type: 'string' },
  },
} as const;

export const datingRegisterSwaggerSchema: FastifySchema = {
  tags: ['Dating'],
  summary: 'Register a Hippie Mates account',
  body: credentialsBody,
};

export const datingLoginSwaggerSchema: FastifySchema = {
  tags: ['Dating'],
  summary: 'Log in to Hippie Mates',
  body: credentialsBody,
};

export const datingSessionSwaggerSchema: FastifySchema = {
  tags: ['Dating'],
  summary: 'Read the Hippie Mates session',
};

export const datingLogoutSwaggerSchema: FastifySchema = {
  tags: ['Dating'],
  summary: 'Log out of Hippie Mates',
};
