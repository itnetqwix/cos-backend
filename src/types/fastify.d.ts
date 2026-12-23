import { PrismaClient } from '@prisma/client';
import type { Db } from 'mongodb';
import { JWTPayload } from './auth.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JWTPayload;
    user: JWTPayload;
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    mongo: Db;
    authenticate: (
      request: import('fastify').FastifyRequest,
      reply: import('fastify').FastifyReply,
    ) => Promise<void>;
  }

  interface FastifyRequest {
    user: JWTPayload;
    datingAccount?: {
      id: string;
      email: string;
      role: 'MEMBER' | 'STAFF';
      csrf: string;
      sessionId: string;
    };
  }
}

export {};
