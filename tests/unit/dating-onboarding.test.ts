import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatingGender, DatingProfileStatus, DatingVerificationStatus } from '@prisma/client';
import {
  DatingOnboardingRepository,
  DatingVerificationRepository,
} from '../../src/repositories/dating-onboarding.repository.js';
import { DatingProfileRepository } from '../../src/repositories/dating-profile.repository.js';
import { DatingGeocodeService, toPlaceSuggestion } from '../../src/services/dating-geocode.service.js';
import {
  ONBOARDING_STEPS,
  firstBlockingStep,
  hasProfileCore,
  onboardingStepError,
  type OnboardingAnswers,
} from '../../src/services/dating-onboarding-steps.js';
import { onboardingAnswersSchema } from '../../src/schemas/dating-onboarding.schema.js';
import {
  DATING_CONSUMPTION_HABITS,
  DATING_ETHNICITIES,
  DATING_METHODS,
} from '../../src/services/dating-constants.js';
import {
  assertAnswersValid,
  DatingOnboardingService,
  maskPhone,
  mergeAnswers,
  presentOnboarding,
  profileDetails,
  profileInput,
} from '../../src/services/dating-onboarding.service.js';
import { normalizePhone } from '../../src/services/dating-phone.service.js';
import {
  generateHandoffCode,
  hashSecret,
  normalizeHandoffCode,
  presentVerificationSession,
} from '../../src/services/dating-liveness.service.js';
import { DatingProfileService } from '../../src/services/dating-profile.service.js';
import { assertPublicProfileHasNoSecrets, presentDetails } from '../../src/services/dating-view.js';
import {
  DevelopmentPhoneOtpProvider,
  UnavailablePhoneOtpProvider,
} from '../../src/services/phone-otp/phone-otp.provider.js';
import { DevelopmentLivenessProvider } from '../../src/services/liveness/liveness.provider.js';
import { AppError, ForbiddenError, ValidationError } from '../../src/utils/response.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROFILE = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-11-29T12:00:00.000Z');
const PASSED = { phoneVerified: true, imageCount: 1, verificationFulfilled: true };

const core: OnboardingAnswers = {
  firstName: 'Maya',
  lastName: 'Rivera',
  birthDate: '2000-03-14',
  birthDateConfirmed: true,
  location: { label: 'Denver, Colorado, United States', city: 'Denver', state: 'Colorado', country: 'United States', latitude: 39.74, longitude: -104.99 },
  gender: 'WOMAN',
  openTo: ['MAN'],
  intention: 'LONG_TERM',
  prompts: [{ promptId: 'green-flag', question: 'A green flag I look for is...', answer: 'Kindness' }],
};

function onboardingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'onb',
    userId: USER,
    currentStep: 'intro',
    answers: {},
    phoneE164: '+14155550123',
    phoneVerifiedAt: NOW,
    pendingPhone: null,
    otpCodeHash: null,
    otpExpiresAt: null,
    otpSentAt: null,
    otpAttempts: 0,
    completedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function profileRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PROFILE,
    userId: USER,
    displayName: 'Maya',
    birthDate: new Date('2000-03-14T00:00:00.000Z'),
    statedAge: null,
    gender: DatingGender.WOMAN,
    interestedIn: [DatingGender.MAN],
    status: DatingProfileStatus.DRAFT,
    verificationStatus: DatingVerificationStatus.UNVERIFIED,
    photos: [],
    ...overrides,
  };
}

describe('Ripmates onboarding rules', () => {
  it('supports removed pronouns step, multi-select intention, and updated lifestyle catalogs', async () => {
    assert.equal((ONBOARDING_STEPS as readonly string[]).includes('pronouns'), false);
    assert.equal(DATING_ETHNICITIES[0], 'WHITE_CAUCASIAN');
    assert.ok(DATING_CONSUMPTION_HABITS.includes('Always'));
    assert.equal(DATING_METHODS.length, 9);

    assert.equal(
      onboardingStepError('intention', { intention: ['LONG_TERM', 'CASUAL'] }, PASSED, NOW),
      null,
    );
    assert.ok(onboardingStepError('intention', { intention: [] }, PASSED, NOW));
    assert.equal(onboardingStepError('intention', { intention: 'LONG_TERM' }, PASSED, NOW), null);

    assert.equal(
      onboardingAnswersSchema.safeParse({ intention: ['LONG_TERM', 'NEW_FRIENDS'] }).success,
      true,
    );
    assert.equal(onboardingAnswersSchema.safeParse({ intention: 'LONG_TERM' }).success, true);
    assert.equal(onboardingAnswersSchema.safeParse({ intention: [] }).success, true);
    assert.equal(
      onboardingAnswersSchema.safeParse({ cannabisOccasions: ['Weekends', 'Always'] }).success,
      true,
    );
    assert.equal(
      onboardingAnswersSchema.safeParse({ cannabisMethods: [...DATING_METHODS] }).success,
      true,
    );

    const mapped = profileInput(
      { ...core, intention: ['CASUAL', 'NEW_FRIENDS'] },
      false,
    );
    assert.equal(mapped.datingIntention, 'CASUAL');

    const resumed = await presentOnboarding(onboardingRow({ currentStep: 'pronouns' }) as never, null);
    assert.equal(resumed.currentStep, 'height');
  });

  it('requires every earlier required step before a later step', () => {
    assert.equal(firstBlockingStep('photos', core, PASSED, NOW), null);
    const noName = { ...core, lastName: undefined };
    assert.deepEqual(firstBlockingStep('photos', noName, PASSED, NOW)?.step, 'name');
    assert.equal(
      firstBlockingStep('intro', {}, { ...PASSED, phoneVerified: false }, NOW)?.step,
      'phone',
    );
    assert.equal(
      firstBlockingStep('complete', core, { ...PASSED, verificationFulfilled: false }, NOW)?.step,
      'verification',
    );
    assert.equal(firstBlockingStep('prompts', core, { ...PASSED, imageCount: 0 }, NOW)?.step, 'photos');
  });

  it('rejects minors, future dates, and unconfirmed ages', () => {
    const minor = { ...core, birthDate: '2010-01-01' };
    assert.match(onboardingStepError('birthday', minor, PASSED, NOW) ?? '', /18/);
    const future = { ...core, birthDate: '2030-01-01' };
    assert.match(onboardingStepError('birthday', future, PASSED, NOW) ?? '', /future/);
    const unconfirmed = { ...core, birthDateConfirmed: false };
    assert.match(onboardingStepError('birthday', unconfirmed, PASSED, NOW) ?? '', /Confirm/);
    assert.throws(() => assertAnswersValid(minor, NOW), ValidationError);
  });

  it('clears the age confirmation when the birth date changes', () => {
    const merged = mergeAnswers(core, { birthDate: '1995-06-01' });
    assert.equal(merged.birthDateConfirmed, false);
    const kept = mergeAnswers(core, { firstName: 'May' });
    assert.equal(kept.birthDateConfirmed, true);
  });

  it('rejects "prefer not to say" combined with other answers', () => {
    assert.throws(
      () => assertAnswersValid({ pronouns: ['SHE_HER', 'PREFER_NOT_TO_SAY'] }, NOW),
      ValidationError,
    );
  });

  it('knows when the DRAFT profile can be created', () => {
    assert.equal(hasProfileCore(core), true);
    assert.equal(hasProfileCore({ ...core, openTo: [] }), false);
  });

  it('stores self descriptions and drops education when not shared', () => {
    const details = profileDetails({
      ...core,
      pronouns: ['SHE_HER', 'OTHER'],
      pronounsCustom: 'xe/xem',
      sexuality: 'SELF_DESCRIBE',
      sexualitySelfDescription: 'Heteroflexible',
      educationShared: false,
      schoolStartYear: 2014,
      educationLevel: 'UNDERGRADUATE',
      visibility: { religion: false },
    });
    assert.deepEqual(details.pronouns, ['SHE_HER', 'xe/xem']);
    assert.equal(details.sexuality, 'Heteroflexible');
    assert.equal(details.schoolStartYear, null);
    assert.equal(details.educationLevel, null);
    assert.equal((details.fieldVisibility as Record<string, boolean>).religion, false);
    assert.equal((details.fieldVisibility as Record<string, boolean>).workplace, true);
  });

  it('hides details the owner chose not to show and never exposes private fields', () => {
    const view = presentDetails({
      workplace: 'Studio',
      jobTitle: 'Designer',
      religion: 'SPIRITUAL',
      heightCm: 170,
      fieldVisibility: { workplace: false, religion: false },
    });
    assert.equal(view.workplace, null);
    assert.equal(view.religion, null);
    assert.equal(view.jobTitle, 'Designer');
    assert.equal(view.heightCm, 170);
    assert.throws(() => assertPublicProfileHasNoSecrets({ lastName: 'Rivera' }), /lastName/);
    assert.throws(() => assertPublicProfileHasNoSecrets({ sexCharacteristics: 'INTERSEX' }));
    assert.throws(() => assertPublicProfileHasNoSecrets({ phoneE164: '+1' }));
  });
});

describe('Ripmates phone verification', () => {
  it('accepts only 0000 from the development provider and refuses production', async () => {
    const provider = new DevelopmentPhoneOtpProvider('development');
    assert.equal(await provider.check({ code: '0000' }), true);
    assert.equal(await provider.check({ code: '1234' }), false);
    assert.equal(await provider.check({ code: '00000' }), false);
    assert.throws(() => new DevelopmentPhoneOtpProvider('production'), /production/);
    await assert.rejects(
      () => new UnavailablePhoneOtpProvider().send(),
      (error: unknown) => error instanceof AppError && error.statusCode === 503,
    );
  });

  it('normalizes valid international numbers and masks them', () => {
    assert.equal(normalizePhone('+1 415 555 0123'), '+14155550123');
    assert.equal(normalizePhone('+44 20 7946 0958'), '+442079460958');
    assert.throws(() => normalizePhone('4155550123'), ValidationError);
    assert.throws(() => normalizePhone('+1 123'), ValidationError);
    assert.equal(maskPhone('+14155550123'), '+1 ••• ••• 0123');
  });
});

describe('Ripmates liveness verification', () => {
  it('normalizes handoff codes and stores only hashes', () => {
    const code = generateHandoffCode();
    assert.match(code, /^[A-Z2-9]{8}$/);
    assert.equal(normalizeHandoffCode(`${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`), code);
    assert.notEqual(hashSecret(code), code);
    assert.equal(hashSecret(code).length, 64);
  });

  it('never returns object keys, hashes, or the handoff email', () => {
    const view = presentVerificationSession({
      id: 's1',
      profileId: PROFILE,
      status: 'PROCESSING',
      channel: 'MOBILE_HANDOFF',
      provider: 'manual',
      providerReference: null,
      challenge: 'TURN_LEFT',
      selfieObjectKey: `dating-verification/${PROFILE}/x.jpg`,
      clipObjectKey: null,
      failureReason: null,
      consentedAt: NOW,
      handoffEmail: 'maya@example.com',
      handoffCodeHash: 'abc',
      handoffCodeExpiresAt: NOW,
      handoffAttempts: 0,
      handoffTokenHash: 'def',
      handoffTokenExpiresAt: NOW,
      submittedAt: NOW,
      completedAt: null,
      expiresAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const serialized = JSON.stringify(view);
    assert.equal(serialized.includes('dating-verification/'), false);
    assert.equal(serialized.includes('maya@example.com'), false);
    assert.equal(serialized.includes('abc'), false);
    assert.equal(view.developmentProvider, false);
  });

  it('only decides after a submitted capture and refuses production', async () => {
    const provider = new DevelopmentLivenessProvider('development');
    const submittedAt = new Date(NOW.getTime() - 1000);
    const session = { submittedAt } as never;
    assert.equal(await provider.refresh(session, NOW), null);
    const later = new Date(NOW.getTime() + DevelopmentLivenessProvider.DECISION_DELAY_MS);
    assert.deepEqual(await provider.refresh(session, later), { status: 'FULFILLED' });
    assert.equal(await provider.refresh({ submittedAt: null } as never, later), null);
    assert.throws(() => new DevelopmentLivenessProvider('production'), /production/);
  });
});

describe('Ripmates onboarding service', { concurrency: false }, () => {
  const originals = {
    onbFind: DatingOnboardingRepository.findByUserId,
    onbUpdate: DatingOnboardingRepository.update,
    profileFind: DatingProfileRepository.findByUserId,
    profileStatus: DatingProfileRepository.updateStatus,
    latest: DatingVerificationRepository.latestForProfile,
  };

  after(() => {
    DatingOnboardingRepository.findByUserId = originals.onbFind;
    DatingOnboardingRepository.update = originals.onbUpdate;
    DatingProfileRepository.findByUserId = originals.profileFind;
    DatingProfileRepository.updateStatus = originals.profileStatus;
    DatingVerificationRepository.latestForProfile = originals.latest;
  });

  it('refuses to save before the phone is verified', async () => {
    DatingOnboardingRepository.findByUserId = async () =>
      onboardingRow({ phoneVerifiedAt: null }) as never;
    await assert.rejects(
      () => DatingOnboardingService.save(USER, { currentStep: 'name', answers: {} }, NOW),
      ForbiddenError,
    );
  });

  it('refuses to skip ahead and saves a valid step', async () => {
    let saved: Record<string, unknown> | null = null;
    DatingOnboardingRepository.findByUserId = async () => onboardingRow() as never;
    DatingProfileRepository.findByUserId = async () => null;
    DatingVerificationRepository.latestForProfile = async () => null;
    DatingOnboardingRepository.update = async (_userId, data) => {
      saved = data as Record<string, unknown>;
      return onboardingRow({ currentStep: data.currentStep, answers: data.answers }) as never;
    };
    await assert.rejects(
      () => DatingOnboardingService.save(USER, { currentStep: 'location', answers: {} }, NOW),
      (error: unknown) => error instanceof ValidationError && /first name/.test(error.message),
    );
    assert.equal(saved, null);
    const view = await DatingOnboardingService.save(
      USER,
      { currentStep: 'birthday', answers: { firstName: 'Maya', lastName: 'Rivera' } },
      NOW,
    );
    assert.equal(view.currentStep, 'birthday');
    assert.equal(JSON.stringify(view).includes('+14155550123'), false);
  });

  it('will not activate a profile until verification is fulfilled', async () => {
    let activated = false;
    DatingOnboardingRepository.findByUserId = async () =>
      onboardingRow({ answers: core, currentStep: 'verification' }) as never;
    DatingProfileRepository.findByUserId = async () =>
      profileRow({
        photos: [{ id: 'p', objectKey: `dating-photos/${PROFILE}/x.jpg`, sortOrder: 0, isPrimary: true, caption: null, moderationStatus: 'APPROVED' }],
      }) as never;
    DatingProfileRepository.updateStatus = async () => {
      activated = true;
      return profileRow({ status: DatingProfileStatus.ACTIVE }) as never;
    };
    await assert.rejects(
      () => DatingOnboardingService.complete(USER, NOW),
      (error: unknown) => error instanceof ValidationError && /verification/i.test(error.message),
    );
    assert.equal(activated, false);
  });

  it('blocks the legacy activate endpoint while onboarding is unfinished', async () => {
    DatingOnboardingRepository.findByUserId = async () => onboardingRow() as never;
    DatingProfileRepository.findByUserId = async () => profileRow() as never;
    await assert.rejects(
      () => DatingProfileService.setStatus(USER, 'ACTIVE'),
      (error: unknown) => error instanceof ValidationError && /onboarding/.test(error.message),
    );
  });
});

describe('Ripmates address search', () => {
  it('rounds coordinates to about 1 km and keeps city, region, and country', () => {
    const place = toPlaceSuggestion({
      place_id: 9,
      lat: '39.739236',
      lon: '-104.984862',
      address: { city: 'Denver', state: 'Colorado', country: 'United States', country_code: 'us' },
    });
    assert.deepEqual(place, {
      id: '9',
      label: 'Denver, Colorado, United States',
      city: 'Denver',
      state: 'Colorado',
      country: 'United States',
      countryCode: 'US',
      latitude: 39.74,
      longitude: -104.98,
    });
    assert.equal(toPlaceSuggestion({ lat: '1', lon: '2', address: {} }), null);
    assert.equal(typeof DatingGeocodeService.search, 'function');
  });
});
