import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDatingPhoneOtp } from '../../src/config/dating-phone-otp.js';
import { DatingOnboardingRepository } from '../../src/repositories/dating-onboarding.repository.js';
import { DatingProfileRepository } from '../../src/repositories/dating-profile.repository.js';
import { DatingPhoneService, PHONE_CODE_TTL_MS } from '../../src/services/dating-phone.service.js';
import {
  DevelopmentPhoneOtpProvider,
  UnavailablePhoneOtpProvider,
  setPhoneOtpProvider,
} from '../../src/services/phone-otp/phone-otp.provider.js';
import { AppError, ConflictError, ValidationError } from '../../src/utils/response.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = new Date('2026-11-29T12:00:00.000Z');
const PHONE = '+1 415 555 0123';

type Row = Record<string, unknown> & { otpAttempts: number };
let row: Row;
let phoneOwner: { userId: string } | null;

function freshRow(): Row {
  return {
    id: 'onb',
    userId: USER,
    currentStep: 'phone',
    answers: {},
    phoneE164: null,
    phoneVerifiedAt: null,
    pendingPhone: null,
    otpCodeHash: null,
    otpExpiresAt: null,
    otpSentAt: null,
    otpAttempts: 0,
    completedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const originals = {
  find: DatingOnboardingRepository.findByUserId,
  findByPhone: DatingOnboardingRepository.findByPhone,
  update: DatingOnboardingRepository.update,
  profile: DatingProfileRepository.findByUserId,
};

beforeEach(() => {
  row = freshRow();
  phoneOwner = null;
  setPhoneOtpProvider(new DevelopmentPhoneOtpProvider('development'));
  DatingOnboardingRepository.findByUserId = async () => row as never;
  DatingOnboardingRepository.findByPhone = async () => phoneOwner as never;
  DatingProfileRepository.findByUserId = async () => null;
  DatingOnboardingRepository.update = async (_userId, data) => {
    const patch = data as Record<string, unknown>;
    for (const [key, value] of Object.entries(patch)) {
      row[key] =
        value && typeof value === 'object' && 'increment' in value
          ? (row[key] as number) + (value as { increment: number }).increment
          : value;
    }
    return row as never;
  };
});

after(() => {
  DatingOnboardingRepository.findByUserId = originals.find;
  DatingOnboardingRepository.findByPhone = originals.findByPhone;
  DatingOnboardingRepository.update = originals.update;
  DatingProfileRepository.findByUserId = originals.profile;
  setPhoneOtpProvider(null);
});

describe('Ripmates development phone OTP', () => {
  it('sends successfully in development and returns the development hint', async () => {
    const sent = await DatingPhoneService.sendCode(USER, PHONE, NOW);
    assert.equal(sent.developmentHint, 'Development verification code: 0000');
    assert.equal(sent.maskedNumber, '+1 ••• ••• 0123');
    assert.equal(row.pendingPhone, '+14155550123');
    assert.equal((row.otpExpiresAt as Date).getTime(), NOW.getTime() + PHONE_CODE_TTL_MS);
  });

  it('verifies 0000 for the pending number and moves to the intro step', async () => {
    await DatingPhoneService.sendCode(USER, PHONE, NOW);
    const state = await DatingPhoneService.verifyCode(USER, '0000', new Date(NOW.getTime() + 1000));
    assert.equal(state.phone.verified, true);
    assert.equal(state.currentStep, 'intro');
    assert.equal(row.phoneE164, '+14155550123');
    assert.equal(row.pendingPhone, null);
  });

  it('rejects an incorrect code and counts the attempt', async () => {
    await DatingPhoneService.sendCode(USER, PHONE, NOW);
    await assert.rejects(() => DatingPhoneService.verifyCode(USER, '1234', NOW), ValidationError);
    assert.equal(row.otpAttempts, 1);
    assert.equal(row.phoneVerifiedAt, null);
  });

  it('rejects 0000 after the code expires', async () => {
    await DatingPhoneService.sendCode(USER, PHONE, NOW);
    const later = new Date(NOW.getTime() + PHONE_CODE_TTL_MS + 1);
    await assert.rejects(() => DatingPhoneService.verifyCode(USER, '0000', later), /expired/);
    assert.equal(row.phoneVerifiedAt, null);
  });

  it('keeps validation, resend throttling, attempt limits and ownership checks', async () => {
    await assert.rejects(() => DatingPhoneService.sendCode(USER, '4155550123', NOW), ValidationError);
    await DatingPhoneService.sendCode(USER, PHONE, NOW);
    await assert.rejects(
      () => DatingPhoneService.sendCode(USER, PHONE, new Date(NOW.getTime() + 5000)),
      (error: unknown) => error instanceof AppError && error.statusCode === 429,
    );
    row.otpAttempts = 5;
    await assert.rejects(
      () => DatingPhoneService.verifyCode(USER, '0000', NOW),
      (error: unknown) => error instanceof AppError && error.statusCode === 429,
    );
    phoneOwner = { userId: OTHER };
    await assert.rejects(() => DatingPhoneService.sendCode(USER, '+1 415 555 0199', NOW), ConflictError);
  });

  it('never accepts 0000 or exposes a hint in production', async () => {
    assert.throws(() => new DevelopmentPhoneOtpProvider('production'), /production/);
    setPhoneOtpProvider(new UnavailablePhoneOtpProvider());
    await assert.rejects(
      () => DatingPhoneService.sendCode(USER, PHONE, NOW),
      (error: unknown) => error instanceof AppError && error.statusCode === 503,
    );
    row.pendingPhone = '+14155550123';
    row.otpExpiresAt = new Date(NOW.getTime() + 60000);
    await assert.rejects(
      () => DatingPhoneService.verifyCode(USER, '0000', NOW),
      (error: unknown) => error instanceof AppError && error.statusCode === 503,
    );
    assert.equal(row.phoneVerifiedAt, null);
    assert.equal(new UnavailablePhoneOtpProvider().developmentHint, null);
  });
});

describe('Ripmates OTP environment resolution', () => {
  it('defaults to the development provider only in development', () => {
    assert.deepEqual(resolveDatingPhoneOtp({ nodeEnv: 'development' }), {
      deploymentEnv: 'development',
      provider: 'dev',
    });
    assert.deepEqual(resolveDatingPhoneOtp({ nodeEnv: 'test' }).provider, 'dev');
    assert.deepEqual(resolveDatingPhoneOtp({ nodeEnv: 'production' }), {
      deploymentEnv: 'production',
      provider: 'none',
    });
  });

  it('requires staging to opt in explicitly', () => {
    assert.equal(
      resolveDatingPhoneOtp({ nodeEnv: 'production', deploymentEnv: 'staging' }).provider,
      'none',
    );
    assert.deepEqual(
      resolveDatingPhoneOtp({ nodeEnv: 'production', deploymentEnv: 'staging', provider: 'dev' }),
      { deploymentEnv: 'staging', provider: 'dev' },
    );
  });

  it('refuses the development provider in production', () => {
    assert.throws(() => resolveDatingPhoneOtp({ nodeEnv: 'production', provider: 'dev' }), /production/);
    assert.throws(
      () => resolveDatingPhoneOtp({ nodeEnv: 'development', deploymentEnv: 'production', provider: 'dev' }),
      /production/,
    );
    assert.throws(
      () => resolveDatingPhoneOtp({ nodeEnv: 'production', deploymentEnv: 'development' }),
      /not allowed/,
    );
  });
});
