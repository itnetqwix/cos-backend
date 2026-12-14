import { randomUUID } from 'node:crypto';
import { DatingAccount, DatingAccountStatus } from '@prisma/client';
import {
  DatingAccountRepository,
  DatingSessionRepository,
  isDatingUniqueEmail,
} from '../repositories/dating-account.repository.js';
import { comparePassword, hashPassword } from '../utils/crypto.js';
import { ConflictError, ForbiddenError, UnauthorizedError } from '../utils/response.js';
import {
  HM_SESSION_TTL_MS,
  datingTokenRole,
  newCsrfToken,
  signDatingToken,
} from './dating-session.js';

export interface DatingPublicAccount {
  id: string;
  email: string;
  role: 'MEMBER' | 'STAFF';
  status: DatingAccountStatus;
}

export interface IssuedDatingSession {
  account: DatingPublicAccount;
  csrfToken: string;
  token: string;
  maxAgeSeconds: number;
}

export function normalizeDatingEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function toPublicDatingAccount(account: DatingAccount): DatingPublicAccount {
  return {
    id: account.id,
    email: account.email,
    role: datingTokenRole(account.role),
    status: account.status,
  };
}

async function issueSession(account: DatingAccount, now = new Date()): Promise<IssuedDatingSession> {
  const csrfToken = newCsrfToken();
  const jti = randomUUID();
  const expiresAt = new Date(now.getTime() + HM_SESSION_TTL_MS);
  await DatingSessionRepository.create({ id: jti, accountId: account.id, expiresAt });
  const exp = Math.floor(expiresAt.getTime() / 1000);
  const token = signDatingToken({
    sub: account.id,
    role: datingTokenRole(account.role),
    jti,
    csrf: csrfToken,
    exp,
  }, undefined, now);
  return {
    account: toPublicDatingAccount(account),
    csrfToken,
    token,
    maxAgeSeconds: Math.floor(HM_SESSION_TTL_MS / 1000),
  };
}

export class DatingAuthService {
  static async register(email: string, password: string, now = new Date()): Promise<IssuedDatingSession> {
    const normalized = normalizeDatingEmail(email);
    const passwordHash = await hashPassword(password);
    try {
      const account = await DatingAccountRepository.create({ email: normalized, passwordHash });
      return await issueSession(account, now);
    } catch (error) {
      if (isDatingUniqueEmail(error)) {
        throw new ConflictError('An account with this email already exists');
      }
      throw error;
    }
  }

  static async login(email: string, password: string, now = new Date()): Promise<IssuedDatingSession> {
    const account = await DatingAccountRepository.findByEmail(normalizeDatingEmail(email));
    if (!account) throw new UnauthorizedError('Invalid email or password');
    const matches = await comparePassword(password, account.passwordHash);
    if (!matches) throw new UnauthorizedError('Invalid email or password');
    if (account.status !== DatingAccountStatus.ACTIVE) {
      throw new ForbiddenError('This Hippie Mates account is suspended');
    }
    return issueSession(account, now);
  }

  static async logout(sessionId: string): Promise<void> {
    await DatingSessionRepository.deleteById(sessionId);
  }
}
