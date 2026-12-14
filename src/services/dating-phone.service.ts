import { Prisma } from '@prisma/client';
import { isValidPhoneNumber, parsePhoneNumberFromString } from 'libphonenumber-js';
import { DatingOnboardingRepository } from '../repositories/dating-onboarding.repository.js';
import { DatingProfileRepository } from '../repositories/dating-profile.repository.js';
import { AppError, ConflictError, ValidationError } from '../utils/response.js';
import { datingOwnerMatches } from './dating-access.js';
import {
  ensureOnboarding,
  maskPhone,
  presentOnboarding,
} from './dating-onboarding.service.js';
import { getPhoneOtpProvider } from './phone-otp/phone-otp.provider.js';

export const PHONE_CODE_TTL_MS = 10 * 60 * 1000;
export const PHONE_RESEND_MS = 30 * 1000;
export const PHONE_MAX_ATTEMPTS = 5;

/** E.164 for a valid international number, or a validation error. */
export function normalizePhone(raw: string): string {
  const value = raw.trim();
  if (!value.startsWith('+') || !isValidPhoneNumber(value)) {
    throw new ValidationError('Enter a valid phone number including the country code');
  }
  const parsed = parsePhoneNumberFromString(value);
  if (!parsed)
    throw new ValidationError('Enter a valid phone number including the country code');
  return parsed.number;
}

const PHONE_TAKEN = 'This phone number is already linked to another Ripmates account';

export class DatingPhoneService {
  static async sendCode(userId: string, rawPhone: string, now = new Date()) {
    const phone = normalizePhone(rawPhone);
    const onboarding = await ensureOnboarding(userId);
    const owner = await DatingOnboardingRepository.findByPhone(phone);
    if (owner && !datingOwnerMatches(owner, userId)) throw new ConflictError(PHONE_TAKEN);
    if (
      onboarding.pendingPhone === phone &&
      onboarding.otpSentAt &&
      now.getTime() - onboarding.otpSentAt.getTime() < PHONE_RESEND_MS
    ) {
      const wait = Math.ceil(
        (PHONE_RESEND_MS - (now.getTime() - onboarding.otpSentAt.getTime())) / 1000,
      );
      throw new AppError(`Wait ${wait} seconds before requesting another code`, 429);
    }
    const provider = getPhoneOtpProvider();
    const { codeHash } = await provider.send(phone);
    await DatingOnboardingRepository.update(userId, {
      pendingPhone: phone,
      otpCodeHash: codeHash,
      otpSentAt: now,
      otpExpiresAt: new Date(now.getTime() + PHONE_CODE_TTL_MS),
      otpAttempts: 0,
    });
    return {
      maskedNumber: maskPhone(phone),
      expiresInSeconds: PHONE_CODE_TTL_MS / 1000,
      resendInSeconds: PHONE_RESEND_MS / 1000,
      developmentHint: provider.developmentHint,
    };
  }

  static async verifyCode(userId: string, code: string, now = new Date()) {
    const onboarding = await ensureOnboarding(userId);
    const phone = onboarding.pendingPhone;
    if (!phone || !onboarding.otpExpiresAt) {
      throw new ValidationError('Request a verification code first');
    }
    if (onboarding.otpExpiresAt.getTime() < now.getTime()) {
      throw new ValidationError('This code has expired. Request a new one.');
    }
    if (onboarding.otpAttempts >= PHONE_MAX_ATTEMPTS) {
      throw new AppError('Too many incorrect attempts. Request a new code.', 429);
    }
    const valid = await getPhoneOtpProvider().check({
      phoneE164: phone,
      code,
      codeHash: onboarding.otpCodeHash,
    });
    if (!valid) {
      await DatingOnboardingRepository.update(userId, { otpAttempts: { increment: 1 } });
      throw new ValidationError('That code is not correct');
    }
    const owner = await DatingOnboardingRepository.findByPhone(phone);
    if (owner && !datingOwnerMatches(owner, userId)) throw new ConflictError(PHONE_TAKEN);
    try {
      const updated = await DatingOnboardingRepository.update(userId, {
        phoneE164: phone,
        phoneVerifiedAt: now,
        pendingPhone: null,
        otpCodeHash: null,
        otpExpiresAt: null,
        otpAttempts: 0,
        currentStep:
          onboarding.currentStep === 'phone' ? 'intro' : onboarding.currentStep,
      });
      const profile = await DatingProfileRepository.findByUserId(userId);
      return presentOnboarding(updated, profile);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictError(PHONE_TAKEN);
      }
      throw error;
    }
  }
}
