import { createSign, createPrivateKey } from 'node:crypto';
import { env } from '../config/env.js';
import { HTTP_STATUS } from '../config/constants.js';
import { AppError } from '../utils/response.js';

export interface LiveGrant {
  playlistUrl: string;
  path: string;
  expiresInSeconds: number;
  cookies: {
    'CloudFront-Policy': string;
    'CloudFront-Signature': string;
    'CloudFront-Key-Pair-Id': string;
  };
}

export interface LiveGrantSigner {
  sign(input: { sessionId: string; attempt: number }): Promise<LiveGrant>;
}

const SESSION_PATTERN = /^[A-Za-z0-9-]{6,64}$/;

/**
 * Shared parent of the API host and the live CDN host.
 * A cookie can be stored for that parent only. The judging media host is not read.
 * Returns null when the hosts do not share a suffix of at least two labels.
 */
export function sharedCookieDomain(apiHost: string, cdnHost: string): string | null {
  const api = hostLabels(apiHost);
  const cdn = hostLabels(cdnHost);
  if (api.length < 2 || cdn.length < 2) return null;
  const shared: string[] = [];
  let i = api.length - 1;
  let j = cdn.length - 1;
  while (i >= 0 && j >= 0 && api[i] === cdn[j]) {
    shared.unshift(api[i]);
    i -= 1;
    j -= 1;
  }
  if (shared.length < 2) return null;
  if (i < 0 || j < 0) return null;
  return shared.join('.');
}

function hostLabels(host: string): string[] {
  return host
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .split('.')
    .filter(Boolean);
}

export function cloudFrontBase64(value: string | Buffer): string {
  return Buffer.from(value)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/=/g, '_')
    .replace(/\//g, '~');
}

function liveSettings() {
  const host = (
    process.env.POTCASTS_LIVE_CDN_HOST ||
    env.POTCASTS_LIVE_CDN_HOST ||
    ''
  ).trim();
  const keyPairId = (
    process.env.POTCASTS_LIVE_CF_KEY_PAIR_ID ||
    env.POTCASTS_LIVE_CF_KEY_PAIR_ID ||
    ''
  ).trim();
  const privateKey = (
    process.env.POTCASTS_LIVE_CF_PRIVATE_KEY ||
    env.POTCASTS_LIVE_CF_PRIVATE_KEY ||
    ''
  ).replace(/\\n/g, '\n');
  const ttlRaw =
    process.env.POTCASTS_LIVE_GRANT_TTL_SECONDS ||
    String(env.POTCASTS_LIVE_GRANT_TTL_SECONDS);
  const ttl = Number(ttlRaw);
  const expiresInSeconds = Number.isFinite(ttl) && ttl >= 30 && ttl <= 300 ? ttl : 120;
  return {
    host: host.replace(/^https?:\/\//, '').replace(/\/$/, ''),
    keyPairId,
    privateKey,
    expiresInSeconds,
  };
}

export function createCloudFrontGrant(input: {
  cdnHost: string;
  keyPairId: string;
  privateKey: string;
  expiresInSeconds: number;
  sessionId: string;
  attempt: number;
}): LiveGrant {
  const host = input.cdnHost.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const path = `/potcasts/live/${input.sessionId}/${input.attempt}/`;
  const resource = `https://${host}${path}*`;
  const expiresEpoch = Math.floor(Date.now() / 1000) + input.expiresInSeconds;
  const policy = JSON.stringify({
    Statement: [
      {
        Resource: resource,
        Condition: { DateLessThan: { 'AWS:EpochTime': expiresEpoch } },
      },
    ],
  });
  const signature = createSign('RSA-SHA1')
    .update(policy)
    .sign(createPrivateKey(input.privateKey));
  return {
    playlistUrl: `https://${host}${path}live.m3u8`,
    path,
    expiresInSeconds: input.expiresInSeconds,
    cookies: {
      'CloudFront-Policy': cloudFrontBase64(policy),
      'CloudFront-Signature': cloudFrontBase64(signature),
      'CloudFront-Key-Pair-Id': input.keyPairId,
    },
  };
}

class CloudFrontLiveGrantSigner implements LiveGrantSigner {
  async sign(input: { sessionId: string; attempt: number }): Promise<LiveGrant> {
    if (
      !SESSION_PATTERN.test(input.sessionId) ||
      !Number.isInteger(input.attempt) ||
      input.attempt < 1
    ) {
      throw new AppError(
        'Live delivery is not configured',
        HTTP_STATUS.SERVICE_UNAVAILABLE,
      );
    }
    const settings = liveSettings();
    if (!settings.host || !settings.keyPairId || !settings.privateKey.trim()) {
      throw new AppError(
        'Live delivery is not configured',
        HTTP_STATUS.SERVICE_UNAVAILABLE,
      );
    }
    const apiHost = new URL(env.API_PUBLIC_ORIGIN).host;
    if (!sharedCookieDomain(apiHost, settings.host)) {
      throw new AppError(
        'Live CDN host cannot share a signed cookie with this API',
        HTTP_STATUS.SERVICE_UNAVAILABLE,
      );
    }
    return createCloudFrontGrant({
      cdnHost: settings.host,
      keyPairId: settings.keyPairId,
      privateKey: settings.privateKey,
      expiresInSeconds: settings.expiresInSeconds,
      sessionId: input.sessionId,
      attempt: input.attempt,
    });
  }
}

let override: LiveGrantSigner | null = null;

export function setLiveGrantSigner(next: LiveGrantSigner | null): void {
  override = next;
}

export function liveGrantSigner(): LiveGrantSigner {
  if (override) return override;
  return new CloudFrontLiveGrantSigner();
}
