import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ComedySourcePlatform } from '@prisma/client';
import { ValidationError } from '../../src/utils/response.js';
import { normalizeComedySourceUrl } from '../../src/utils/comedy-source-url.js';

const YOUTUBE_A = 'dQw4w9WgXcQ';
const YOUTUBE_B = 'jNQXAC9IVRw';
const YOUTUBE_CANONICAL = `https://www.youtube.com/watch?v=${YOUTUBE_A}`;
const INSTAGRAM_CODE = 'Cxyz12345AB';
const TIKTOK_ID = '1234567890123456789';
const TIKTOK_CANONICAL = `https://www.tiktok.com/@example.user/video/${TIKTOK_ID}`;

function rejected(input: string, message: RegExp): void {
  assert.throws(
    () => normalizeComedySourceUrl(input),
    (error: unknown) => {
      assert.ok(error instanceof ValidationError);
      assert.equal(error.statusCode, 400);
      assert.match(error.message, message);
      return true;
    },
  );
}

describe('Comedy source URL normalizer', () => {
  it('accepts a YouTube watch URL and drops tracking parameters', () => {
    const source = `https://www.youtube.com/watch?v=${YOUTUBE_A}&feature=share&si=track`;
    const result = normalizeComedySourceUrl(source);
    assert.equal(result.sourceUrl, source);
    assert.equal(result.normalizedUrl, YOUTUBE_CANONICAL);
    assert.equal(result.platform, ComedySourcePlatform.YOUTUBE);
    assert.equal(result.externalId, YOUTUBE_A);
    assert.equal(result.embedPath, `/embed/${YOUTUBE_A}`);
  });

  it('canonicalizes youtu.be and Shorts to the same watch URL', () => {
    const shortLink = normalizeComedySourceUrl(`https://youtu.be/${YOUTUBE_A}`);
    const shorts = normalizeComedySourceUrl(
      `http://www.youtube.com/shorts/${YOUTUBE_A}/?si=track`,
    );
    const embed = normalizeComedySourceUrl(`https://m.youtube.com/embed/${YOUTUBE_A}`);
    assert.equal(shortLink.normalizedUrl, YOUTUBE_CANONICAL);
    assert.equal(shorts.normalizedUrl, YOUTUBE_CANONICAL);
    assert.equal(embed.normalizedUrl, YOUTUBE_CANONICAL);
    assert.equal(shorts.platform, ComedySourcePlatform.YOUTUBE);
    assert.equal(shorts.sourceUrl, `http://www.youtube.com/shorts/${YOUTUBE_A}/?si=track`);
  });

  it('lowercases the hostname and ignores a trailing slash and fragment', () => {
    const result = normalizeComedySourceUrl(
      `  HTTPS://WWW.YOUTUBE.COM/shorts/${YOUTUBE_A}/#t=12  `,
    );
    assert.equal(result.sourceUrl, `HTTPS://WWW.YOUTUBE.COM/shorts/${YOUTUBE_A}/#t=12`);
    assert.equal(result.normalizedUrl, YOUTUBE_CANONICAL);
  });

  it('keeps distinct YouTube ids distinct and preserves id case', () => {
    const lower = YOUTUBE_A.toLowerCase();
    const first = normalizeComedySourceUrl(`https://youtu.be/${YOUTUBE_A}`);
    const second = normalizeComedySourceUrl(`https://www.youtube.com/watch?v=${YOUTUBE_B}`);
    const cased = normalizeComedySourceUrl(`https://youtu.be/${lower}`);
    assert.notEqual(first.normalizedUrl, second.normalizedUrl);
    assert.notEqual(first.externalId, second.externalId);
    assert.equal(cased.normalizedUrl, `https://www.youtube.com/watch?v=${lower}`);
    assert.notEqual(cased.normalizedUrl, first.normalizedUrl);
  });

  it('accepts Instagram post and reel URLs and strips the account and tracking query', () => {
    const post = normalizeComedySourceUrl(
      `https://instagram.com/p/${INSTAGRAM_CODE}/?img_index=1`,
    );
    const reel = normalizeComedySourceUrl(
      `https://www.instagram.com/some.creator/reel/${INSTAGRAM_CODE}`,
    );
    const reels = normalizeComedySourceUrl(
      `https://www.instagram.com/reels/${INSTAGRAM_CODE}/?igsh=track`,
    );
    assert.equal(post.platform, ComedySourcePlatform.INSTAGRAM);
    assert.equal(post.normalizedUrl, `https://www.instagram.com/p/${INSTAGRAM_CODE}/`);
    assert.equal(post.embedPath, null);
    assert.equal(reel.normalizedUrl, `https://www.instagram.com/reel/${INSTAGRAM_CODE}/`);
    assert.equal(reels.normalizedUrl, reel.normalizedUrl);
    assert.notEqual(post.normalizedUrl, reel.normalizedUrl);
  });

  it('accepts a TikTok video URL and canonicalizes host, handle case, and query', () => {
    const result = normalizeComedySourceUrl(
      `https://tiktok.com/@Example.User/video/${TIKTOK_ID}/?is_from_webapp=1&sender_device=pc`,
    );
    assert.equal(result.platform, ComedySourcePlatform.TIKTOK);
    assert.equal(result.normalizedUrl, TIKTOK_CANONICAL);
    assert.equal(result.externalId, TIKTOK_ID);
    assert.equal(result.embedPath, null);
    assert.equal(
      normalizeComedySourceUrl(`https://WWW.TIKTOK.COM/@example.user/video/${TIKTOK_ID}`)
        .normalizedUrl,
      TIKTOK_CANONICAL,
    );
  });

  it('keeps distinct TikTok video ids distinct', () => {
    const other = '9876543210987654321';
    const first = normalizeComedySourceUrl(
      `https://www.tiktok.com/@example.user/video/${TIKTOK_ID}`,
    );
    const second = normalizeComedySourceUrl(
      `https://www.tiktok.com/@example.user/video/${other}`,
    );
    assert.notEqual(first.normalizedUrl, second.normalizedUrl);
  });

  it('rejects a missing identifier, an invalid URL, and an unsupported platform', () => {
    rejected(`https://www.youtube.com/watch?feature=share`, /valid video identifier/);
    rejected(`https://www.youtube.com/shorts/`, /valid video identifier/);
    rejected(`https://www.instagram.com/reel/`, /valid video identifier/);
    rejected(`https://www.tiktok.com/@example.user/video/`, /valid video identifier/);
    rejected('not a url', /not a valid URL/);
    rejected('', /required/);
    rejected('   ', /required/);
    rejected('https://vimeo.com/123456789', /not a supported platform/);
  });

  it('rejects lookalike hosts instead of matching a brand substring', () => {
    rejected(
      `https://www.youtube.com.evil.example/watch?v=${YOUTUBE_A}`,
      /not a supported platform/,
    );
    rejected(`https://youtu.be.evil.example/${YOUTUBE_A}`, /not a supported platform/);
    rejected(`https://notyoutube.com/watch?v=${YOUTUBE_A}`, /not a supported platform/);
    rejected(`https://instagrarn.com/p/${INSTAGRAM_CODE}/`, /not a supported platform/);
    rejected(
      `https://tiktok.com.evil.example/@example.user/video/${TIKTOK_ID}`,
      /not a supported platform/,
    );
    rejected('https://142.250.1.1/watch?v=' + YOUTUBE_A, /not a supported platform/);
  });

  it('rejects unsafe schemes, embedded credentials, and non-default ports', () => {
    rejected('javascript:alert(1)', /http or https/);
    rejected('data:text/html,hello', /http or https/);
    rejected('file:///tmp/video.mp4', /http or https/);
    rejected(`ftp://youtube.com/watch?v=${YOUTUBE_A}`, /http or https/);
    rejected(`https://user:secret@www.youtube.com/watch?v=${YOUTUBE_A}`, /credentials/);
    rejected(`https://www.youtube.com:8443/watch?v=${YOUTUBE_A}`, /port/);
  });

  it('rejects short links that would require a redirect', () => {
    rejected('https://vm.tiktok.com/ZMabcdef/', /without following a redirect/);
    rejected('https://vt.tiktok.com/ZS123456/', /without following a redirect/);
    rejected('https://www.tiktok.com/t/ZTxxxx/', /without following a redirect/);
    rejected(`https://www.instagram.com/share/${INSTAGRAM_CODE}/`, /without following a redirect/);
    rejected(
      `https://www.instagram.com/share/reel/${INSTAGRAM_CODE}/`,
      /without following a redirect/,
    );
  });

  it('does not call the network from this module', () => {
    const source = readFileSync(new URL('../../src/utils/comedy-source-url.ts', import.meta.url), 'utf8');
    assert.equal(source.includes('fetch('), false);
    assert.equal(source.includes('http.get'), false);
    assert.equal(source.includes('https.get'), false);
    assert.equal(source.includes('dns'), false);
    assert.equal(source.includes('lookup('), false);
    assert.equal(source.includes('axios'), false);
  });
});
