import { isIP } from 'node:net';
import { ComedySourcePlatform } from '@prisma/client';
import { ValidationError } from './response.js';

/**
 * CH-2. Parses a submitted highlight URL into the ComedyContent source fields.
 * This module does not open sockets, follow redirects, resolve DNS, or fetch pages.
 * `node:net` `isIP` is a local string check.
 *
 * Submitted http and https URLs are accepted. The canonical `normalizedUrl` is always https.
 * Other schemes are rejected. Video ids keep their original case.
 */

export const COMEDY_SOURCE_URL_MAX_LENGTH = 2000;

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const INSTAGRAM_HOSTS = new Set(['instagram.com', 'www.instagram.com']);
const TIKTOK_HOSTS = new Set(['tiktok.com', 'www.tiktok.com']);
const TIKTOK_SHORT_HOSTS = new Set(['vm.tiktok.com', 'vt.tiktok.com']);

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const INSTAGRAM_CODE = /^[A-Za-z0-9_-]{5,30}$/;
const TIKTOK_HANDLE = /^[a-z0-9._]{1,24}$/;
const TIKTOK_VIDEO_ID = /^[0-9]{8,22}$/;

export interface NormalizedComedySource {
  sourceUrl: string;
  normalizedUrl: string;
  platform: ComedySourcePlatform;
  externalId: string;
  embedPath: string | null;
}

export function normalizeComedySourceUrl(input: string): NormalizedComedySource {
  const sourceUrl = input.trim();
  if (!sourceUrl) {
    throw new ValidationError('Source URL is required');
  }
  if (sourceUrl.length > COMEDY_SOURCE_URL_MAX_LENGTH) {
    throw new ValidationError('Source URL cannot exceed 2000 characters');
  }

  let url: URL;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw new ValidationError('Source URL is not a valid URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ValidationError('Source URL must use http or https');
  }
  if (url.username || url.password) {
    throw new ValidationError('Source URL must not include credentials');
  }
  if (url.port) {
    throw new ValidationError('Source URL must not include a port');
  }

  const host = hostnameOf(url);
  if (!host || host === 'localhost' || isIP(host) !== 0) {
    throw new ValidationError('Source URL host is not a supported platform');
  }
  if (TIKTOK_SHORT_HOSTS.has(host)) {
    throw shortLinkError();
  }

  if (YOUTUBE_HOSTS.has(host)) {
    return finish(sourceUrl, ComedySourcePlatform.YOUTUBE, youtubeId(url, host));
  }
  if (INSTAGRAM_HOSTS.has(host)) {
    return finish(sourceUrl, ComedySourcePlatform.INSTAGRAM, instagramTarget(url));
  }
  if (TIKTOK_HOSTS.has(host)) {
    return finish(sourceUrl, ComedySourcePlatform.TIKTOK, tiktokTarget(url));
  }

  throw new ValidationError('Source URL host is not a supported platform');
}

const ATTRIBUTION_HOSTS = new Set([
  ...YOUTUBE_HOSTS,
  ...INSTAGRAM_HOSTS,
  ...TIKTOK_HOSTS,
]);

/**
 * Optional source-creator profile link. Same scheme and host rules as a
 * highlight URL. No video id is required and the URL is not fetched.
 */
export function assertComedyProfileUrl(input: string): string {
  const value = input.trim();
  if (!value) throw new ValidationError('Source creator URL is required');
  if (value.length > COMEDY_SOURCE_URL_MAX_LENGTH) {
    throw new ValidationError('Source creator URL cannot exceed 2000 characters');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError('Source creator URL is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ValidationError('Source creator URL must use http or https');
  }
  if (url.username || url.password) {
    throw new ValidationError('Source creator URL must not include credentials');
  }
  if (url.port) {
    throw new ValidationError('Source creator URL must not include a port');
  }
  const host = hostnameOf(url);
  if (!ATTRIBUTION_HOSTS.has(host)) {
    throw new ValidationError('Source creator URL host is not a supported platform');
  }
  return value;
}

function finish(
  sourceUrl: string,
  platform: ComedySourcePlatform,
  target: { externalId: string; normalizedUrl: string; embedPath: string | null },
): NormalizedComedySource {
  return {
    sourceUrl,
    normalizedUrl: target.normalizedUrl,
    platform,
    externalId: target.externalId,
    embedPath: target.embedPath,
  };
}

function hostnameOf(url: URL): string {
  let host = url.hostname.toLowerCase();
  if (host.endsWith('.')) host = host.slice(0, -1);
  return host;
}

function pathSegments(url: URL): string[] {
  return url.pathname
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        throw new ValidationError('Source URL is not a valid URL');
      }
    });
}

function youtubeId(url: URL, host: string): {
  externalId: string;
  normalizedUrl: string;
  embedPath: string;
} {
  const segments = pathSegments(url);
  let id: string | undefined;

  if (host === 'youtu.be') {
    id = segments.length === 1 ? segments[0] : undefined;
  } else if (segments.length === 1 && segments[0] === 'watch') {
    id = url.searchParams.get('v') ?? undefined;
  } else if (segments.length === 2 && ['shorts', 'embed', 'live'].includes(segments[0])) {
    id = segments[1];
  }

  if (!id || !YOUTUBE_ID.test(id)) {
    throw new ValidationError('Source URL is missing a valid video identifier');
  }

  return {
    externalId: id,
    normalizedUrl: `https://www.youtube.com/watch?v=${id}`,
    embedPath: `/embed/${id}`,
  };
}

function instagramTarget(url: URL): {
  externalId: string;
  normalizedUrl: string;
  embedPath: null;
} {
  const segments = pathSegments(url);
  if (segments[0] === 'share') {
    throw shortLinkError();
  }

  const markerIndex = segments.findIndex((segment) =>
    ['p', 'reel', 'reels', 'tv'].includes(segment),
  );
  const marker = markerIndex >= 0 ? segments[markerIndex] : undefined;
  const code = markerIndex >= 0 ? segments[markerIndex + 1] : undefined;
  if (!marker || !code || segments.length !== markerIndex + 2 || !INSTAGRAM_CODE.test(code)) {
    throw new ValidationError('Source URL is missing a valid video identifier');
  }

  const kind = marker === 'reels' ? 'reel' : marker;
  return {
    externalId: code,
    normalizedUrl: `https://www.instagram.com/${kind}/${code}/`,
    embedPath: null,
  };
}

function tiktokTarget(url: URL): {
  externalId: string;
  normalizedUrl: string;
  embedPath: null;
} {
  const segments = pathSegments(url);
  if (segments[0] === 't') {
    throw shortLinkError();
  }

  const handle = segments[0]?.startsWith('@') ? segments[0].slice(1).toLowerCase() : '';
  const videoId = segments[2];
  if (
    segments.length !== 3 ||
    segments[1] !== 'video' ||
    !TIKTOK_HANDLE.test(handle) ||
    !TIKTOK_VIDEO_ID.test(videoId ?? '')
  ) {
    throw new ValidationError('Source URL is missing a valid video identifier');
  }

  return {
    externalId: videoId,
    normalizedUrl: `https://www.tiktok.com/@${handle}/video/${videoId}`,
    embedPath: null,
  };
}

function shortLinkError(): ValidationError {
  return new ValidationError(
    'This short link cannot be normalized without following a redirect. Paste the full video URL.',
  );
}
