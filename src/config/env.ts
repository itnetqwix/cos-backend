/**
 * Frozen COS backend environment schema (M01-P01-T02).
 *
 * `dotenv.config()` loads `.env` from process cwd, then Zod parses `process.env`.
 * Parse failure logs the Zod error and `process.exit(1)`.
 *
 * Keys currently in this schema:
 * - `PORT` — coerced number; default `SYSTEM_CONSTANTS.DEFAULT_PORT` (5000)
 * - `DATABASE_URL` — string; default `process.env.DATABASE_URL || ''` (empty string if unset)
 * - `JWT_SECRET` — string; missing key uses a hardcoded fallback in this file
 * - `NODE_ENV` — `'development' | 'production' | 'test'`; default `'development'`
 * - `LOG_LEVEL` — string; default `'info'`
 *
 * `CORS_ORIGINS` is a comma-separated browser origin list. Empty uses the
 * discovered defaults in `src/config/cors-policy.ts` (local `http://localhost:3000`,
 * production `https://www.ripskis.com` and `https://ripskis.com`). `*` is rejected.
 * `API_PUBLIC_ORIGIN` empty uses `http://localhost:$PORT` or `https://api.ripskis.com`.
 * `GUEST_COOKIE_SAMESITE` empty follows that pair (lax when same-site). `none` forces Secure.
 *
 * None of `DATABASE_URL`, `JWT_SECRET`, or `PORT` are required
 * at parse time (empty / missing values do not fail this schema).
 * `DATABASE_URL` is unused at runtime. MongoDB uses `MONGODB_URI` and `MONGODB_DB_NAME`.
 *
 * JWT expiry is `SYSTEM_CONSTANTS.JWT_EXPIRES_IN` (`7d`), not an env var.
 * Secret rotation / minimum entropy: NOT SPECIFIED (see later M12 JWT review).
 *
 * `.env.example` lists placeholders for these keys plus the M06 AWS/S3 keys
 * and the CORS/cookie keys. Do not commit real secrets.
 *
 * AWS keys (M06-P02-T01) are optional at parse time (empty-string defaults)
 * so unit tests and local boot still succeed without credentials.
 * `S3StorageAdapter` refuses to sign when region/bucket are empty.
 * There is no silent local-filesystem fallback.
 *
 * `MEDIA_CDN_BASE_URL` is optional. Empty keeps presigned S3 GET playback.
 * A value is used only for approved public queue and leaderboard URLs.
 * Set it only after `media.ripskis.com` is actually serving the media worker.
 * Do not put AWS keys in this value.
 *
 * `STORAGE_PROVIDER` is `s3`. There is no disk storage provider.
 * Missing AWS config does not fall back to local files.
 *
 * Admin bootstrap reads `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME`, or the
 * legacy `RIPSKIS_ADMIN_*` names, from CLI flags or the process environment.
 * Those keys are not required to boot the API.
 */
import dotenv from 'dotenv';
import { z } from 'zod';
import { SYSTEM_CONSTANTS } from './constants.js';
import { resolveDeploymentCors } from './cors-policy.js';
import { resolveDatingPhoneOtp } from './dating-phone-otp.js';

dotenv.config();

const DEFAULT_NEON_DATABASE_URL = process.env.DATABASE_URL || '';

const envSchema = z.object({
  PORT: z.coerce.number().default(SYSTEM_CONSTANTS.DEFAULT_PORT),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().default(DEFAULT_NEON_DATABASE_URL),
  MONGODB_URI: z.string().default(''),
  MONGODB_DB_NAME: z.string().default(''),
  JWT_SECRET: z.string().default('super-secret-contestos-jwt-key-2026'),
  DATING_JWT_SECRET: z.string().default('hippiemates-session-secret-2026'),
  LOG_LEVEL: z.string().default('info'),
  AWS_REGION: z.string().default(''),
  AWS_S3_BUCKET: z.string().default(''),
  AWS_ACCESS_KEY_ID: z.string().default(''),
  AWS_SECRET_ACCESS_KEY: z.string().default(''),
  STORAGE_PROVIDER: z.enum(['s3']).default('s3'),
  /**
   * Public media hostname, for example `https://media.ripskis.com`.
   * Empty means approved playback still uses a presigned S3 GET.
   * Restricted creator, moderation, and admin playback always presigns.
   */
  MEDIA_CDN_BASE_URL: z.string().default(''),
  /**
   * Trusted reverse-proxy hops for Fastify `request.ip`.
   * 0 keeps the socket address (local and tests).
   * Production defaults to 1 so the immediate proxy hop is trusted.
   * A client-supplied custom header is not read directly.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
  CORS_ORIGINS: z.string().default(''),
  API_PUBLIC_ORIGIN: z.string().default(''),
  GUEST_COOKIE_SAMESITE: z.enum(['lax', 'none']).optional(),
  EMAIL_FROM: z.string().default('Ripskis <noreply@ripskis.com>'),
  RESEND_API_KEY: z.string().default(''),
  FRONTEND_URL: z.string().default(''),
  /**
   * LiveKit is optional at boot. Empty values mean media tokens return 503.
   * The API secret must never be sent to the browser.
   */
  LIVEKIT_URL: z
    .string()
    .default('')
    .refine(
      (value) => value === '' || /^wss:\/\//.test(value) || /^https:\/\//.test(value),
      'LIVEKIT_URL must start with wss:// or https://',
    ),
  LIVEKIT_API_KEY: z.string().default(''),
  LIVEKIT_API_SECRET: z.string().default(''),
  LIVEKIT_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  /**
   * Proposed PC-M03 default, not a frozen product rule.
   * Hours until a guest invitation expires. 1–168, default 72.
   */
  POTCASTS_INVITE_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(72),
  /**
   * Proposed PC-M04 consent slot. Empty text means acceptance is refused.
   * The wording is not a frozen legal text.
   */
  POTCASTS_CONSENT_VERSION: z.string().default('pending-1'),
  POTCASTS_CONSENT_TEXT: z.string().default(''),
  /**
   * PC-M06 live HLS delivery. Empty means the public live endpoint refuses
   * with 503 instead of a public object URL. This is not MEDIA_CDN_BASE_URL.
   * The grant TTL is a proposed default, not a frozen product rule.
   * Already-buffered playback can continue until the buffer ends.
   */
  POTCASTS_LIVE_CDN_HOST: z.string().default(''),
  POTCASTS_LIVE_CF_KEY_PAIR_ID: z.string().default(''),
  POTCASTS_LIVE_CF_PRIVATE_KEY: z.string().default(''),
  POTCASTS_LIVE_GRANT_TTL_SECONDS: z.coerce.number().int().min(30).max(300).default(120),
  /**
   * Ripmates deployment tier. Empty means `production` when NODE_ENV=production, otherwise
   * `development`. Set `staging` on a non-production deployment built with NODE_ENV=production.
   */
  DATING_DEPLOYMENT_ENV: z.enum(['development', 'staging', 'production']).optional(),
  /**
   * Ripmates phone OTP. `dev` accepts the fixed code 0000 and sends no SMS. Empty means `dev`
   * in development and `none` elsewhere. Staging must set `dev` explicitly; production refuses it.
   * `none` makes phone verification return 503 until an SMS provider is wired in.
   */
  DATING_PHONE_OTP_PROVIDER: z.enum(['none', 'dev']).optional(),
  /**
   * Ripmates liveness verification. `manual` queues captures for admin review.
   * `dev` auto-approves a submitted capture and is refused when NODE_ENV=production.
   * Empty means `dev` outside production and `manual` in production.
   */
  DATING_LIVENESS_PROVIDER: z.enum(['manual', 'dev']).optional(),
  /**
   * Mock Hippie Mates plan activation. Empty means on outside production.
   * Production stays off until a payment gateway is wired.
   */
  DATING_MEMBERSHIP_TEST_MODE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  /** Nominatim-compatible search endpoint for onboarding address autocomplete. */
  DATING_GEOCODER_URL: z.string().default('https://nominatim.openstreetmap.org'),
  DATING_GEOCODER_USER_AGENT: z
    .string()
    .default('Ripmates/1.0 (https://www.ripskis.com)'),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables:', parsedEnv.error.format());
  process.exit(1);
}

let deploymentCors: ReturnType<typeof resolveDeploymentCors>;
try {
  deploymentCors = resolveDeploymentCors({
    nodeEnv: parsedEnv.data.NODE_ENV,
    port: parsedEnv.data.PORT,
    corsOrigins: parsedEnv.data.CORS_ORIGINS,
    apiPublicOrigin: parsedEnv.data.API_PUBLIC_ORIGIN,
    sameSiteOverride: parsedEnv.data.GUEST_COOKIE_SAMESITE,
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

let datingPhoneOtp: ReturnType<typeof resolveDatingPhoneOtp>;
try {
  datingPhoneOtp = resolveDatingPhoneOtp({
    nodeEnv: parsedEnv.data.NODE_ENV,
    deploymentEnv: parsedEnv.data.DATING_DEPLOYMENT_ENV,
    provider: parsedEnv.data.DATING_PHONE_OTP_PROVIDER,
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

export const env = {
  ...parsedEnv.data,
  TRUST_PROXY_HOPS:
    parsedEnv.data.TRUST_PROXY_HOPS ?? (parsedEnv.data.NODE_ENV === 'production' ? 1 : 0),
  CORS_ORIGINS: deploymentCors.origins.join(','),
  API_PUBLIC_ORIGIN: deploymentCors.apiOrigin,
  GUEST_COOKIE_SAMESITE: deploymentCors.sameSite,
  DATING_DEPLOYMENT_ENV: datingPhoneOtp.deploymentEnv,
  DATING_PHONE_OTP_PROVIDER: datingPhoneOtp.provider,
  DATING_LIVENESS_PROVIDER:
    parsedEnv.data.DATING_LIVENESS_PROVIDER ??
    (parsedEnv.data.NODE_ENV === 'production' ? 'manual' : 'dev'),
};

if (env.NODE_ENV === 'production' && env.DATING_LIVENESS_PROVIDER === 'dev') {
  console.error('DATING_LIVENESS_PROVIDER cannot be "dev" when NODE_ENV=production.');
  process.exit(1);
}

if (
  env.NODE_ENV === 'production' &&
  env.JWT_SECRET === 'super-secret-contestos-jwt-key-2026'
) {
  console.error(
    'JWT_SECRET must be set to a deployment secret when NODE_ENV=production.',
  );
  process.exit(1);
}

if (
  env.NODE_ENV === 'production' &&
  (env.DATING_JWT_SECRET === 'hippiemates-session-secret-2026' ||
    env.DATING_JWT_SECRET === env.JWT_SECRET)
) {
  console.error(
    'DATING_JWT_SECRET must be a deployment secret distinct from JWT_SECRET when NODE_ENV=production.',
  );
  process.exit(1);
}

export type Environment = z.infer<typeof envSchema>;
