import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  DatingLivenessChannel,
  DatingLivenessStatus,
  DatingNotificationType,
  DatingVerificationSession,
  DatingVerificationStatus,
} from '@prisma/client';
import { env } from '../config/env.js';
import { DatingVerificationRepository } from '../repositories/dating-onboarding.repository.js';
import { DatingProfileRepository } from '../repositories/dating-profile.repository.js';
import { DatingNotificationRepository } from '../repositories/dating-safety.repository.js';
import { DatingAccountRepository } from '../repositories/dating-account.repository.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/response.js';
import { requireDatingProfile } from './dating-access.js';
import { assertHourlyPresignBudget } from './dating-profile.service.js';
import { EmailService } from './email/email.service.js';
import {
  getLivenessProvider,
  livenessProviderNamed,
  LivenessOutcome,
} from './liveness/liveness.provider.js';
import {
  assertDatingImageSize,
  buildDatingVerificationClipKey,
  buildDatingVerificationPhotoKey,
  DATING_VERIFICATION_CLIP_CONTENT_TYPES,
  DATING_VERIFICATION_CLIP_MAX_BYTES,
  getStorageService,
  isAllowedDatingImageContentType,
  isDatingVideoObjectKey,
  parseDatingVerificationClipKey,
  parseDatingVerificationPhotoKey,
  signedDatingPhotoUrl,
  signedDatingVerificationUrl,
} from './storage.service.js';

export const LIVENESS_SESSION_TTL_MS = 30 * 60 * 1000;
export const HANDOFF_CODE_TTL_MS = 15 * 60 * 1000;
export const HANDOFF_TOKEN_TTL_MS = 20 * 60 * 1000;
const HANDOFF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const HANDOFF_CODE_LENGTH = 8;

export const LIVENESS_CHALLENGES = [
  'TURN_LEFT',
  'TURN_RIGHT',
  'LOOK_UP',
  'SMILE',
] as const;

export function hashSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function generateHandoffCode(): string {
  let code = '';
  for (let index = 0; index < HANDOFF_CODE_LENGTH; index += 1) {
    code += HANDOFF_ALPHABET[randomInt(HANDOFF_ALPHABET.length)];
  }
  return code;
}

/** Accepts "abcd-efgh", "ABCD EFGH" and similar renderings of the emailed code. */
export function normalizeHandoffCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Client view. Never includes object keys, handoff hashes, or the email address. */
export function presentVerificationSession(session: DatingVerificationSession) {
  return {
    id: session.id,
    status: session.status,
    channel: session.channel,
    challenge: session.challenge,
    failureReason: session.failureReason,
    expiresAt: session.expiresAt.toISOString(),
    submittedAt: session.submittedAt?.toISOString() ?? null,
    completedAt: session.completedAt?.toISOString() ?? null,
    developmentProvider: livenessProviderNamed(session.provider).isDevelopment,
  };
}

function isExpired(session: DatingVerificationSession, now: Date): boolean {
  return (
    session.status === DatingLivenessStatus.PENDING &&
    session.expiresAt.getTime() < now.getTime()
  );
}

function assertAcceptsCapture(session: DatingVerificationSession, now: Date): void {
  if (session.status !== DatingLivenessStatus.PENDING) {
    throw new ConflictError('This verification session is no longer accepting captures');
  }
  if (isExpired(session, now)) {
    throw new ValidationError('This verification session expired. Start a new one.');
  }
}

async function applyOutcome(
  session: DatingVerificationSession,
  outcome: LivenessOutcome,
  now: Date,
): Promise<DatingVerificationSession> {
  if (outcome.status === 'PROCESSING') {
    if (outcome.reference && outcome.reference !== session.providerReference) {
      return DatingVerificationRepository.update(session.id, {
        providerReference: outcome.reference,
      });
    }
    return session;
  }
  const fulfilled = outcome.status === 'FULFILLED';
  const updated = await DatingVerificationRepository.update(session.id, {
    status: fulfilled ? DatingLivenessStatus.FULFILLED : DatingLivenessStatus.FAILED,
    failureReason: fulfilled
      ? null
      : (outcome.failureReason ?? 'We could not confirm it was you.'),
    completedAt: now,
    ...(outcome.reference ? { providerReference: outcome.reference } : {}),
  });
  await DatingProfileRepository.updateVerification(
    session.profileId,
    fulfilled ? DatingVerificationStatus.VERIFIED : DatingVerificationStatus.REJECTED,
  );
  await DatingNotificationRepository.create({
    profileId: session.profileId,
    type: fulfilled
      ? DatingNotificationType.VERIFICATION_APPROVED
      : DatingNotificationType.VERIFICATION_REJECTED,
    title: fulfilled ? 'Dating profile verified' : 'Verification was not approved',
    body: fulfilled ? null : updated.failureReason,
    relatedEntityId: session.profileId,
  });
  return updated;
}

async function ownedSession(userId: string, sessionId: string) {
  const profile = await requireDatingProfile(userId);
  const session = await DatingVerificationRepository.findById(sessionId);
  if (!session || session.profileId !== profile.id) {
    throw new NotFoundError('Verification session not found');
  }
  return session;
}

async function sendHandoffEmail(input: {
  to: string;
  name: string;
  code: string;
}): Promise<boolean> {
  const link = `${EmailService.frontendBase()}/ripmates-verify`;
  const pretty = `${input.code.slice(0, 4)}-${input.code.slice(4)}`;
  const minutes = HANDOFF_CODE_TTL_MS / 60000;
  const result = await EmailService.getProvider().sendEmail({
    to: input.to,
    subject: 'Finish your Ripmates verification on your phone',
    text: `Hi ${input.name},\n\nOpen ${link} on your phone and enter this code: ${pretty}\n\nThe code works once and expires in ${minutes} minutes. If you did not request this, ignore this email.`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#0f172a">
  <h2 style="color:#13491e;margin:0 0 12px">Finish verifying on your phone</h2>
  <p>Hi ${escapeHtml(input.name)}, open the link below on your phone and enter your one-time code.</p>
  <p style="font-size:28px;font-weight:800;letter-spacing:6px;background:#ecfdf5;border-radius:12px;padding:16px;text-align:center">${pretty}</p>
  <p><a href="${link}" style="display:inline-block;background:#13491e;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:700">Open Ripmates verification</a></p>
  <p style="font-size:12px;color:#64748b">The code works once and expires in ${minutes} minutes. If you did not request this, ignore this email.</p>
</div>`,
  });
  return result.delivered;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

async function presignFor(
  session: DatingVerificationSession,
  input: { kind: 'selfie' | 'clip'; contentType: string; fileSizeBytes: number },
  now: Date,
) {
  assertAcceptsCapture(session, now);
  assertHourlyPresignBudget(`liveness:${session.id}`, 12);
  let objectKey: string;
  if (input.kind === 'selfie') {
    if (!isAllowedDatingImageContentType(input.contentType)) {
      throw new ValidationError('Verification selfies must be JPEG, PNG, or WebP');
    }
    assertDatingImageSize(input.fileSizeBytes);
    objectKey = buildDatingVerificationPhotoKey({
      profileId: session.profileId,
      contentType: input.contentType,
    });
  } else {
    if (!(input.contentType in DATING_VERIFICATION_CLIP_CONTENT_TYPES)) {
      throw new ValidationError('Verification clips must be WebM or MP4');
    }
    if (input.fileSizeBytes > DATING_VERIFICATION_CLIP_MAX_BYTES) {
      throw new ValidationError('Verification clips must be 15 MB or smaller');
    }
    objectKey = buildDatingVerificationClipKey({
      profileId: session.profileId,
      contentType: input.contentType,
    });
  }
  return getStorageService().createPresignedUpload({
    objectKey,
    contentType: input.contentType,
    contentLength: input.fileSizeBytes,
  });
}

async function assertUploaded(
  objectKey: string,
  label: 'selfie' | 'video',
): Promise<void> {
  const storage = getStorageService();
  if (!storage.inspectUploadedObject) return;
  const metadata = await storage.inspectUploadedObject(objectKey);
  if (!metadata || metadata.contentLength <= 0)
    throw new ValidationError(
      `Your verification ${label} upload did not finish. Try again.`,
    );
}

async function submitFor(
  session: DatingVerificationSession,
  input: { selfieObjectKey: string; clipObjectKey?: string },
  now: Date,
) {
  assertAcceptsCapture(session, now);
  const selfie = parseDatingVerificationPhotoKey(input.selfieObjectKey);
  if (!selfie || selfie.profileId !== session.profileId) {
    throw new ValidationError('Verification selfie does not belong to this profile');
  }
  if (input.clipObjectKey) {
    const clip = parseDatingVerificationClipKey(input.clipObjectKey);
    if (!clip || clip.profileId !== session.profileId) {
      throw new ValidationError('Verification clip does not belong to this profile');
    }
  }
  await assertUploaded(input.selfieObjectKey, 'selfie');
  if (input.clipObjectKey) await assertUploaded(input.clipObjectKey, 'video');

  const submitted = await DatingVerificationRepository.update(session.id, {
    status: DatingLivenessStatus.PROCESSING,
    selfieObjectKey: input.selfieObjectKey,
    clipObjectKey: input.clipObjectKey ?? null,
    submittedAt: now,
    handoffCodeHash: null,
    handoffTokenHash: null,
    handoffTokenExpiresAt: null,
  });
  await DatingProfileRepository.updateVerification(
    session.profileId,
    DatingVerificationStatus.PENDING_SELFIE,
    input.selfieObjectKey,
  );
  const outcome = await livenessProviderNamed(submitted.provider).submit(submitted);
  return applyOutcome(submitted, outcome, now);
}

async function sessionForHandoffToken(token: string | undefined, now: Date) {
  if (!token || token.length < 20 || token.length > 200) {
    throw new ForbiddenError('Verification link is not active');
  }
  const session = await DatingVerificationRepository.findByHandoffTokenHash(
    hashSecret(token),
  );
  if (
    !session ||
    !session.handoffTokenExpiresAt ||
    session.handoffTokenExpiresAt.getTime() < now.getTime()
  ) {
    throw new ForbiddenError('Verification link is not active');
  }
  return session;
}

export class DatingLivenessService {
  static async start(
    userId: string,
    input: { consent: true; channel: 'DESKTOP' | 'MOBILE_HANDOFF'; email?: string },
    now = new Date(),
  ) {
    const profile = await requireDatingProfile(userId);
    const latest = await DatingVerificationRepository.latestForProfile(profile.id);
    if (
      latest &&
      (latest.status === DatingLivenessStatus.PROCESSING ||
        (latest.status === DatingLivenessStatus.FULFILLED &&
          profile.verificationStatus === DatingVerificationStatus.VERIFIED))
    ) {
      return {
        session: presentVerificationSession(latest),
        emailDelivered: null,
        developmentCode: null,
      };
    }
    await DatingVerificationRepository.expireOpen(profile.id);
    const provider = getLivenessProvider();
    const challenge = LIVENESS_CHALLENGES[randomInt(LIVENESS_CHALLENGES.length)];
    const handoff = input.channel === 'MOBILE_HANDOFF';
    let email: string | null = null;
    let code: string | null = null;
    if (handoff) {
      const account = await DatingAccountRepository.findById(userId);
      email = input.email ?? account?.email ?? null;
      if (!email)
        throw new ValidationError('Add an email address to continue on your phone');
      code = generateHandoffCode();
    }
    const session = await DatingVerificationRepository.create({
      profileId: profile.id,
      status: DatingLivenessStatus.PENDING,
      channel: handoff
        ? DatingLivenessChannel.MOBILE_HANDOFF
        : DatingLivenessChannel.DESKTOP,
      provider: provider.name,
      challenge,
      consentedAt: now,
      expiresAt: new Date(now.getTime() + LIVENESS_SESSION_TTL_MS),
      ...(handoff && code
        ? {
            handoffEmail: email,
            handoffCodeHash: hashSecret(code),
            handoffCodeExpiresAt: new Date(now.getTime() + HANDOFF_CODE_TTL_MS),
          }
        : {}),
    });
    let emailDelivered: boolean | null = null;
    if (handoff && code && email) {
      emailDelivered = await sendHandoffEmail({
        to: email,
        name: profile.displayName,
        code,
      });
    }
    return {
      session: presentVerificationSession(session),
      emailDelivered,
      // Lets local testing continue when no email provider is configured. Never in production.
      developmentCode:
        handoff && emailDelivered === false && env.NODE_ENV !== 'production'
          ? code
          : null,
    };
  }

  /** The Done button reads this. It never marks a profile verified on its own. */
  static async current(userId: string, now = new Date()) {
    const profile = await requireDatingProfile(userId);
    let session = await DatingVerificationRepository.latestForProfile(profile.id);
    if (!session)
      return { session: null, profileVerificationStatus: profile.verificationStatus };
    if (isExpired(session, now)) {
      session = await DatingVerificationRepository.update(session.id, {
        status: DatingLivenessStatus.EXPIRED,
        handoffCodeHash: null,
        handoffTokenHash: null,
      });
    }
    if (session.status === DatingLivenessStatus.PROCESSING) {
      const outcome = await livenessProviderNamed(session.provider).refresh(session, now);
      if (outcome) session = await applyOutcome(session, outcome, now);
    }
    const fresh = await DatingProfileRepository.findById(profile.id);
    return {
      session: presentVerificationSession(session),
      profileVerificationStatus: fresh?.verificationStatus ?? profile.verificationStatus,
    };
  }

  static async presign(
    userId: string,
    sessionId: string,
    input: { kind: 'selfie' | 'clip'; contentType: string; fileSizeBytes: number },
    now = new Date(),
  ) {
    return presignFor(await ownedSession(userId, sessionId), input, now);
  }

  static async submit(
    userId: string,
    sessionId: string,
    input: { selfieObjectKey: string; clipObjectKey?: string },
    now = new Date(),
  ) {
    const session = await submitFor(await ownedSession(userId, sessionId), input, now);
    return { session: presentVerificationSession(session) };
  }

  /** One-time: the emailed code is cleared as soon as it is exchanged. */
  static async exchangeHandoffCode(rawCode: string, now = new Date()) {
    const code = normalizeHandoffCode(rawCode);
    const invalid = new ValidationError('That code is not valid or has expired');
    if (code.length !== HANDOFF_CODE_LENGTH) throw invalid;
    const session = await DatingVerificationRepository.findByHandoffCodeHash(
      hashSecret(code),
    );
    if (
      !session ||
      session.status !== DatingLivenessStatus.PENDING ||
      !session.handoffCodeExpiresAt ||
      session.handoffCodeExpiresAt.getTime() < now.getTime() ||
      isExpired(session, now)
    ) {
      throw invalid;
    }
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      Math.min(now.getTime() + HANDOFF_TOKEN_TTL_MS, session.expiresAt.getTime()),
    );
    const updated = await DatingVerificationRepository.update(session.id, {
      handoffCodeHash: null,
      handoffCodeExpiresAt: null,
      handoffAttempts: { increment: 1 },
      handoffTokenHash: hashSecret(token),
      handoffTokenExpiresAt: expiresAt,
    });
    const profile = await DatingProfileRepository.findById(session.profileId);
    return {
      handoffToken: token,
      expiresAt: expiresAt.toISOString(),
      displayName: profile?.displayName ?? null,
      session: presentVerificationSession(updated),
    };
  }

  static async handoffPresign(
    token: string | undefined,
    input: { kind: 'selfie' | 'clip'; contentType: string; fileSizeBytes: number },
    now = new Date(),
  ) {
    return presignFor(await sessionForHandoffToken(token, now), input, now);
  }

  static async handoffSubmit(
    token: string | undefined,
    input: { selfieObjectKey: string; clipObjectKey?: string },
    now = new Date(),
  ) {
    const session = await submitFor(await sessionForHandoffToken(token, now), input, now);
    return { session: presentVerificationSession(session) };
  }

  /** Mirrors an admin decision onto the open manual-review session. */
  static async recordManualDecision(
    profileId: string,
    approved: boolean,
    now = new Date(),
  ) {
    const session = await DatingVerificationRepository.latestForProfile(profileId);
    if (!session || session.status !== DatingLivenessStatus.PROCESSING) return;
    await DatingVerificationRepository.update(session.id, {
      status: approved ? DatingLivenessStatus.FULFILLED : DatingLivenessStatus.FAILED,
      failureReason: approved
        ? null
        : 'A reviewer could not confirm the capture matches your profile photos.',
      completedAt: now,
    });
  }

  static async reviewQueue(page: number, limit: number) {
    const { items, total } = await DatingVerificationRepository.listAwaitingReview(
      page,
      limit,
    );
    const rows = await Promise.all(
      items.map(async (item) => ({
        sessionId: item.id,
        profileId: item.profile.id,
        displayName: item.profile.displayName,
        challenge: item.challenge,
        channel: item.channel,
        submittedAt: item.submittedAt?.toISOString() ?? null,
        selfieUrl: await signedDatingVerificationUrl(item.selfieObjectKey),
        clipUrl: await signedDatingVerificationUrl(item.clipObjectKey),
        profilePhotoUrls: await Promise.all(
          item.profile.photos
            .filter(
              (photo: { objectKey: string }) => !isDatingVideoObjectKey(photo.objectKey),
            )
            .slice(0, 3)
            .map((photo: { objectKey: string }) => signedDatingPhotoUrl(photo.objectKey)),
        ),
      })),
    );
    return {
      items: rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }
}
