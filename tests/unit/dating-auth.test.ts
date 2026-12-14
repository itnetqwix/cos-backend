import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Role } from '@prisma/client';
import { buildApp } from '../../src/app.js';
import {
  DatingAccountRepository,
  DatingSessionRepository,
} from '../../src/repositories/dating-account.repository.js';
import { assertSingleDatingOwner } from '../../src/services/dating-access.js';
import { normalizeDatingEmail } from '../../src/services/dating-auth.service.js';
import {
  hmSessionSetCookie,
  signDatingToken,
  verifyDatingToken,
} from '../../src/services/dating-session.js';
import { ConflictError } from '../../src/utils/response.js';

const ACCOUNT = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

describe('Hippie Mates auth isolation', () => {
  const originalSession = DatingSessionRepository.findById;
  const originalAccount = DatingAccountRepository.findById;
  after(() => {
    DatingSessionRepository.findById = originalSession;
    DatingAccountRepository.findById = originalAccount;
  });

  it('normalizes email and rejects an inconsistent owner', () => {
    assert.equal(normalizeDatingEmail('  Ada@Hippie.TEST '), 'ada@hippie.test');
    assert.equal(assertSingleDatingOwner({ accountId: ACCOUNT, userId: null }), ACCOUNT);
    assert.equal(assertSingleDatingOwner({ accountId: null, userId: ACCOUNT }), ACCOUNT);
    assert.throws(() => assertSingleDatingOwner({ accountId: ACCOUNT, userId: ACCOUNT }), ConflictError);
    assert.throws(() => assertSingleDatingOwner({ accountId: null, userId: null }), ConflictError);
  });

  it('rejects a Ripskis JWT on dating routes and a Hippie Mates JWT on Ripskis routes', async () => {
    const app = await buildApp();
    const ripskis = app.jwt.sign({
      id: ACCOUNT,
      email: 'ada@ripskis.test',
      role: Role.CREATOR,
    });
    const dating = signDatingToken({
      sub: ACCOUNT,
      role: 'MEMBER',
      jti: 'hm-session',
      csrf: 'csrf-token',
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    assert.equal(verifyDatingToken(ripskis), null);
    assert.equal(verifyDatingToken(dating)?.sub, ACCOUNT);

    const datingWithRipskis = await app.inject({
      method: 'GET',
      url: '/api/v1/dating/profile/me',
      headers: { authorization: `Bearer ${ripskis}` },
    });
    assert.equal(datingWithRipskis.statusCode, 401);

    const ripskisWithDating = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${dating}` },
    });
    assert.equal(ripskisWithDating.statusCode, 401);

    const ripskisWithCookie = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: hmSessionSetCookie(dating, 600).split(';')[0] },
    });
    assert.equal(ripskisWithCookie.statusCode, 401);

    DatingSessionRepository.findById = async () =>
      ({
        id: 'hm-session',
        accountId: ACCOUNT,
        expiresAt: new Date(Date.now() + 600_000),
      }) as never;
    DatingAccountRepository.findById = async () =>
      ({
        id: ACCOUNT,
        email: 'ada@hippie.test',
        role: 'MEMBER',
        status: 'ACTIVE',
        passwordHash: 'hash',
      }) as never;
    const session = await app.inject({
      method: 'GET',
      url: '/api/v1/dating/auth/session',
      headers: {
        authorization: `Bearer ${ripskis}`,
        cookie: hmSessionSetCookie(dating, 600).split(';')[0],
      },
    });
    assert.equal(session.statusCode, 200);
    assert.equal(session.json().data.account.email, 'ada@hippie.test');
    assert.equal(JSON.stringify(session.json()).includes('cos_auth_token'), false);
    assert.equal(JSON.stringify(session.headers['set-cookie'] ?? '').includes('cos_auth_token'), false);

    await app.close();
  });
});
