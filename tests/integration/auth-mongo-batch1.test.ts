import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { getMongoDb } from '../../src/config/mongodb.js';
import { EmailService } from '../../src/services/email/email.service.js';
import { PasswordResetService } from '../../src/services/password-reset.service.js';
import type { SendEmailOptions, SendEmailResult } from '../../src/services/email/email-provider.interface.js';

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Phase 6 Batch 1 auth against ripskis_staging', () => {
  let app: FastifyInstance;
  const createdUserIds: string[] = [];
  const sent: SendEmailOptions[] = [];

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-secret-key-1234567890-cos-auth';
    EmailService.setProvider({
      name: 'test',
      isConfigured: () => true,
      async sendEmail(options) {
        sent.push(options);
        return { delivered: true, provider: 'test' } satisfies SendEmailResult;
      },
    });
    app = await buildApp();
    await app.ready();
  });

  after(async () => {
    EmailService.setProvider(null);
    if (createdUserIds.length > 0) {
      const db = await getMongoDb();
      await db.collection('users').deleteMany({ _id: { $in: createdUserIds } });
      await db.collection('email_verification_tokens').deleteMany({
        userId: { $in: createdUserIds },
      });
      await db.collection('password_reset_tokens').deleteMany({
        userId: { $in: createdUserIds },
      });
      await db.collection('creator_activity_logs').deleteMany({
        creatorId: { $in: createdUserIds },
      });
    }
    await app.close();
  });

  it('rejects a duplicate email, verifies the token, resets the password, and logs in', async () => {
    const suffix = uniqueSuffix();
    const email = `batch1-${suffix}@contestos.test`;
    const password = 'Password123';
    const name = 'Batch One Creator';

    const registerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/creator',
      payload: { email, password, name },
    });
    assert.equal(registerRes.statusCode, 201);

    const duplicateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/creator',
      payload: { email, password, name },
    });
    assert.equal(duplicateRes.statusCode, 409);

    const user = await (await getMongoDb()).collection('users').findOne({ email });
    assert.ok(user);
    createdUserIds.push(String(user._id));

    const verifyToken = sent.at(-1)?.text.match(/token=([a-f0-9]+)/)?.[1];
    assert.ok(verifyToken);
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      payload: { token: verifyToken },
    });
    assert.equal(verifyRes.statusCode, 200);

    const forgotRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email },
    });
    assert.equal(forgotRes.statusCode, 200);

    const resetMail = [...sent].reverse().find((item) => item.text.includes('token='));
    const resetToken = resetMail?.text.match(/token=([a-f0-9]+)/)?.[1];
    assert.ok(resetToken);

    const verifyReset = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/verify-reset-token?token=${resetToken}`,
    });
    assert.equal(verifyReset.statusCode, 200);
    assert.equal(JSON.parse(verifyReset.payload).data.valid, true);

    const newPassword = 'Password456';
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: resetToken, password: newPassword },
    });
    assert.equal(resetRes.statusCode, 200);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: newPassword },
    });
    assert.equal(loginRes.statusCode, 200);
    const loginBody = JSON.parse(loginRes.payload);
    assert.equal(loginBody.data.user.email, email);
    assert.equal(typeof loginBody.data.token, 'string');

    const hashed = PasswordResetService.hashToken(resetToken);
    const stored = await (await getMongoDb())
      .collection('password_reset_tokens')
      .findOne({ tokenHash: hashed });
    assert.ok(stored?.usedAt);
  });
});
