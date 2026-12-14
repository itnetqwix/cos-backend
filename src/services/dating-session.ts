import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { DatingAccountRole } from '@prisma/client';
import { SYSTEM_CONSTANTS } from '../config/constants.js';
import { env } from '../config/env.js';
import { guestVoterCookieOptions } from './guest-voter-cookie.js';

export const HM_SESSION_COOKIE = 'hm_session';
export const HM_CSRF_HEADER = 'x-hm-csrf';
export const HM_TOKEN_ISS = 'hippiemates';
export const HM_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type DatingTokenRole = 'MEMBER' | 'STAFF';

export interface DatingTokenClaims {
  iss: typeof HM_TOKEN_ISS;
  sub: string;
  role: DatingTokenRole;
  jti: string;
  csrf: string;
  iat: number;
  exp: number;
}

function b64url(input: string): string {
  return Buffer.from(input).toString('base64url');
}

export function datingTokenRole(role: DatingAccountRole): DatingTokenRole {
  return role === DatingAccountRole.STAFF ? 'STAFF' : 'MEMBER';
}

export function signDatingToken(
  claims: Omit<DatingTokenClaims, 'iss' | 'iat'> & { iat?: number },
  secret = env.DATING_JWT_SECRET,
  now = new Date(),
): string {
  const iat = claims.iat ?? Math.floor(now.getTime() / 1000);
  const payload: DatingTokenClaims = { ...claims, iss: HM_TOKEN_ISS, iat };
  const data = `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify(payload))}`;
  const sig = createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyDatingToken(
  token: string,
  secret = env.DATING_JWT_SECRET,
  now = new Date(),
): DatingTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  if (!header || !body || !sig) return null;
  const expected = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  let payload: DatingTokenClaims;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as DatingTokenClaims;
  } catch {
    return null;
  }
  if (payload.iss !== HM_TOKEN_ISS) return null;
  if (payload.role !== 'MEMBER' && payload.role !== 'STAFF') return null;
  if (!payload.sub || !payload.jti || !payload.csrf) return null;
  if (!Number.isFinite(payload.exp) || payload.exp * 1000 <= now.getTime()) return null;
  return payload;
}

export function readHmSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) !== HM_SESSION_COOKIE) continue;
    try {
      const value = decodeURIComponent(trimmed.slice(eq + 1));
      return value.split('.').length === 3 ? value : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function csrfMatches(header: string | undefined, expected: string): boolean {
  if (!header) return false;
  const actual = Buffer.from(header);
  const want = Buffer.from(expected);
  return actual.length === want.length && timingSafeEqual(actual, want);
}

function cookieFlags(): { secure: boolean; sameSite: 'Lax' | 'None' } {
  const options = guestVoterCookieOptions({
    nodeEnv: env.NODE_ENV,
    sameSite: env.GUEST_COOKIE_SAMESITE,
  });
  return {
    secure: options.secure,
    sameSite: options.sameSite === 'none' ? 'None' : 'Lax',
  };
}

export function hmSessionSetCookie(token: string, maxAgeSeconds: number): string {
  const flags = cookieFlags();
  const parts = [
    `${HM_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    `Path=${SYSTEM_CONSTANTS.API_PREFIX}`,
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    `SameSite=${flags.sameSite}`,
  ];
  if (flags.secure) parts.push('Secure');
  return parts.join('; ');
}

export function hmSessionClearCookie(): string {
  const flags = cookieFlags();
  const parts = [
    `${HM_SESSION_COOKIE}=`,
    `Path=${SYSTEM_CONSTANTS.API_PREFIX}`,
    'Max-Age=0',
    'HttpOnly',
    `SameSite=${flags.sameSite}`,
  ];
  if (flags.secure) parts.push('Secure');
  return parts.join('; ');
}

export function newCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}
