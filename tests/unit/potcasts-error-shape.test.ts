import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { globalErrorHandler } from '../../src/middleware/error.middleware.js';

describe('POTCasts API error shape', () => {
  it('hides a missing-column failure and keeps HTTP 500', () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'The column `potcasts_live_sessions.hostEndedAt` does not exist',
      { code: 'P2022', clientVersion: 'test' },
    );
    let status = 0;
    let body: { message?: string; errors?: unknown; success?: boolean } = {};
    const reply = {
      status(code: number) {
        status = code;
        return this;
      },
      send(payload: typeof body) {
        body = payload;
        return this;
      },
    };
    globalErrorHandler(error, { log: { error() {} } } as never, reply as never);
    assert.equal(status, 500);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Studio data is missing a required update.');
    assert.equal(body.errors, null);
    assert.equal(JSON.stringify(body).includes('hostEndedAt'), false);
  });
});
