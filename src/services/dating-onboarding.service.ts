import {
  DatingGender,
  DatingIntention,
  DatingOnboarding,
  DatingProfileStatus,
  DatingVerificationStatus,
  Prisma,
} from '@prisma/client';
import {
  DatingOnboardingRepository,
  DatingVerificationRepository,
} from '../repositories/dating-onboarding.repository.js';
import {
  DatingProfileDetails,
  DatingProfileRecord,
  DatingProfileRepository,
} from '../repositories/dating-profile.repository.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/response.js';
import { isDuplicateKeyError } from '../utils/mongo-id.js';
import {
  DATING_VISIBILITY_DEFAULTS,
  DATING_VISIBILITY_KEYS,
} from './dating-constants.js';
import { assertLegalAge, parseBirthDate } from './dating-geo.js';
import {
  firstBlockingStep,
  hasProfileCore,
  isOnboardingStep,
  OnboardingAnswers,
  OnboardingContext,
  OnboardingStep,
} from './dating-onboarding-steps.js';
import { assertDatingTextsAllowed } from './dating-policy.js';
import { buildProfileWrite, DatingOnboardingInput } from './dating-profile.service.js';
import { presentPhotos, readPrompts } from './dating-view.js';
import { isDatingVideoObjectKey, signedDatingPhotoUrl } from './storage.service.js';
import { getPhoneOtpProvider } from './phone-otp/phone-otp.provider.js';
import { presentVerificationSession } from './dating-liveness.service.js';

export function readAnswers(
  value: Prisma.JsonValue | null | undefined,
): OnboardingAnswers {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as unknown as OnboardingAnswers;
}

/** "+1 ••• ••• 4567". The full number never leaves the server. */
export function maskPhone(phoneE164: string | null | undefined): string | null {
  if (!phoneE164) return null;
  const digits = phoneE164.replace(/\D/g, '');
  return `+${digits.slice(0, Math.max(1, digits.length - 10))} ••• ••• ${digits.slice(-4)}`;
}

/** Prefills a resumed onboarding from a legacy DRAFT profile so nobody retypes answers. */
export function answersFromProfile(profile: DatingProfileRecord): OnboardingAnswers {
  const gender =
    profile.gender === 'MAN' ||
    profile.gender === 'WOMAN' ||
    profile.gender === 'NON_BINARY'
      ? profile.gender
      : undefined;
  return {
    firstName: profile.firstName ?? profile.displayName,
    ...(profile.lastName ? { lastName: profile.lastName } : {}),
    ...(profile.birthDate
      ? { birthDate: profile.birthDate.toISOString().slice(0, 10) }
      : {}),
    location: {
      label: [profile.city, profile.state, profile.country].filter(Boolean).join(', '),
      city: profile.city,
      state: profile.state,
      country: profile.country,
    },
    ...(gender ? { gender } : {}),
    openTo: profile.interestedIn,
    intention: profile.datingIntention,
    bio: profile.bio,
    interests: profile.lifestyleInterests,
    cannabisExperience: profile.cannabisExperienceLevel,
    cannabisOccasions: profile.consumptionHabits,
    cannabisMethods: profile.favoriteMethods,
    favoriteStrains: profile.favoriteStrains,
    prompts: readPrompts(profile.profilePrompts),
  };
}

export function mergeAnswers(
  existing: OnboardingAnswers,
  patch: OnboardingAnswers | undefined,
): OnboardingAnswers {
  if (!patch) return existing;
  const merged: OnboardingAnswers = { ...existing, ...patch };
  if (patch.visibility)
    merged.visibility = { ...existing.visibility, ...patch.visibility };
  const birthDateChanged =
    patch.birthDate !== undefined && patch.birthDate !== existing.birthDate;
  if (birthDateChanged && patch.birthDateConfirmed === undefined) {
    merged.birthDateConfirmed = false;
  }
  return merged;
}

/** Server-side validation that Zod cannot express: age, prohibited text, exclusive choices. */
export function assertAnswersValid(answers: OnboardingAnswers, now = new Date()): void {
  if (answers.birthDate) {
    const birth = parseBirthDate(answers.birthDate);
    assertLegalAge(birth, now);
  }
  if (answers.pronouns?.includes('PREFER_NOT_TO_SAY') && answers.pronouns.length > 1) {
    throw new ValidationError(
      '"Prefer not to say" cannot be combined with other pronouns',
    );
  }
  if (answers.ethnicity?.includes('PREFER_NOT_TO_SAY') && answers.ethnicity.length > 1) {
    throw new ValidationError(
      '"Prefer not to say" cannot be combined with other ethnicities',
    );
  }
  assertDatingTextsAllowed([
    answers.firstName,
    answers.lastName,
    answers.genderSelfDescription,
    answers.pronounsCustom,
    answers.ethnicitySelfDescription,
    answers.sexualitySelfDescription,
    answers.bio,
    answers.workplace,
    answers.jobTitle,
    ...(answers.interests ?? []),
    ...(answers.favoriteStrains ?? []),
    ...(answers.prompts ?? []).map((prompt) => prompt.answer),
  ]);
}

function withCustom(
  codes: string[] | undefined,
  custom: string | null | undefined,
  marker: string,
) {
  const list = codes ?? [];
  const text = custom?.trim();
  return list.flatMap((code) => (code === marker ? (text ? [text] : []) : [code]));
}

function visibilityMap(answers: OnboardingAnswers): Record<string, boolean> {
  const map: Record<string, boolean> = { ...DATING_VISIBILITY_DEFAULTS };
  for (const key of DATING_VISIBILITY_KEYS) {
    const value = answers.visibility?.[key];
    if (typeof value === 'boolean') map[key] = value;
  }
  return map;
}

export function profileDetails(answers: OnboardingAnswers): DatingProfileDetails {
  const educationShared = answers.educationShared === true;
  const sexuality =
    answers.sexuality === 'SELF_DESCRIBE'
      ? answers.sexualitySelfDescription?.trim() || null
      : (answers.sexuality ?? null);
  return {
    firstName: answers.firstName?.trim() ?? null,
    lastName: answers.lastName?.trim() ?? null,
    genderIdentity: answers.genderIdentity ?? null,
    genderSelfDescription:
      answers.genderIdentity === 'SELF_DESCRIBE'
        ? answers.genderSelfDescription?.trim() || null
        : null,
    sexCharacteristics: answers.sexCharacteristics ?? null,
    pronouns: withCustom(answers.pronouns, answers.pronounsCustom, 'OTHER'),
    heightCm: answers.heightCm ?? null,
    ethnicity: withCustom(
      answers.ethnicity,
      answers.ethnicitySelfDescription,
      'SELF_DESCRIBE',
    ),
    sexuality,
    connectionTypes: answers.connectionTypes ?? [],
    cannabisVibes: answers.cannabisVibes ?? [],
    schoolStartYear: educationShared ? (answers.schoolStartYear ?? null) : null,
    schoolEndYear: educationShared ? (answers.schoolEndYear ?? null) : null,
    educationLevel: educationShared ? (answers.educationLevel ?? null) : null,
    workplace: answers.workplace?.trim() || null,
    jobTitle: answers.jobTitle?.trim() || null,
    hometownCity: answers.hometown?.city?.trim() || null,
    hometownState: answers.hometown?.state?.trim() || null,
    hometownCountry: answers.hometown?.country?.trim() || null,
    childrenStatus: answers.childrenStatus ?? null,
    familyPlans: answers.familyPlans ?? null,
    religion: answers.religion ?? null,
    politics: answers.politics ?? null,
    fieldVisibility: visibilityMap(answers),
  };
}

export function profileInput(
  answers: OnboardingAnswers,
  includeCoordinates: boolean,
): DatingOnboardingInput {
  const location = answers.location;
  if (!location || !answers.firstName || !answers.gender || !answers.openTo) {
    throw new ValidationError('Onboarding answers are missing required profile fields');
  }
  const coordinates =
    includeCoordinates &&
    location.latitude !== undefined &&
    location.longitude !== undefined
      ? { latitude: location.latitude, longitude: location.longitude }
      : {};
  const primaryIntention = Array.isArray(answers.intention)
    ? answers.intention[0]
    : answers.intention;
  return {
    displayName: answers.firstName.trim(),
    birthDate: answers.birthDate,
    ageConfirmed: true,
    gender: answers.gender as DatingGender,
    interestedIn: answers.openTo as DatingGender[],
    datingIntention: primaryIntention as DatingIntention | undefined,
    consumptionHabits: answers.cannabisOccasions,
    favoriteStrains: answers.favoriteStrains,
    cannabisExperienceLevel:
      answers.cannabisExperience as DatingOnboardingInput['cannabisExperienceLevel'],
    favoriteMethods: answers.cannabisMethods,
    lifestyleInterests: answers.interests,
    bio: answers.bio ?? null,
    city: location.city,
    state: location.state || location.city,
    country: location.country,
    ...coordinates,
    prompts: (answers.prompts ?? []).filter((prompt) => prompt.answer.trim()),
  };
}

/** Creates or refreshes the DRAFT profile that backs photo uploads and verification. */
async function syncProfile(
  userId: string,
  answers: OnboardingAnswers,
  existing: DatingProfileRecord | null,
  locationChanged: boolean,
): Promise<DatingProfileRecord | null> {
  if (!hasProfileCore(answers)) return existing;
  if (!existing) {
    const write = buildProfileWrite(userId, profileInput(answers, true));
    try {
      return await DatingProfileRepository.create({
        ...write,
        details: profileDetails(answers),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return DatingProfileRepository.findByUserId(userId);
      }
      throw error;
    }
  }
  const write = buildProfileWrite(userId, profileInput(answers, locationChanged));
  const data: Prisma.DatingProfileUpdateInput = {
    displayName: write.displayName,
    birthDate: write.birthDate,
    statedAge: null,
    gender: write.gender,
    interestedIn: write.interestedIn,
    bio: write.bio,
    datingIntention: write.datingIntention,
    consumptionHabits: write.consumptionHabits,
    favoriteStrains: write.favoriteStrains,
    cannabisExperienceLevel: write.cannabisExperienceLevel,
    favoriteMethods: write.favoriteMethods,
    lifestyleInterests: write.lifestyleInterests,
    city: write.city,
    state: write.state,
    country: write.country,
    profilePrompts: write.profilePrompts as unknown as Prisma.InputJsonValue,
    ...profileDetails(answers),
  };
  if (locationChanged && write.latitudeFuzzy != null) {
    data.latitudeFuzzy = write.latitudeFuzzy;
    data.longitudeFuzzy = write.longitudeFuzzy;
  }
  await DatingProfileRepository.update(existing.id, data);
  return DatingProfileRepository.updatePreferences(existing.id, {
    targetGenders: write.interestedIn,
  });
}

function imageCount(profile: DatingProfileRecord | null): number {
  return (profile?.photos ?? []).filter(
    (photo: { objectKey: string }) => !isDatingVideoObjectKey(photo.objectKey),
  ).length;
}

function contextFor(
  onboarding: DatingOnboarding,
  profile: DatingProfileRecord | null,
): OnboardingContext {
  return {
    phoneVerified: Boolean(onboarding.phoneVerifiedAt),
    imageCount: imageCount(profile),
    verificationFulfilled:
      profile?.verificationStatus === DatingVerificationStatus.VERIFIED,
  };
}

export async function ensureOnboarding(userId: string): Promise<DatingOnboarding> {
  const found = await DatingOnboardingRepository.findByUserId(userId);
  if (found) return found;
  const legacy = await DatingProfileRepository.findByUserId(userId);
  const answers = legacy ? answersFromProfile(legacy) : {};
  return DatingOnboardingRepository.ensure(userId, {
    currentStep: 'phone',
    answers: answers as unknown as Prisma.InputJsonValue,
  });
}

export async function presentOnboarding(
  onboarding: DatingOnboarding,
  profile: DatingProfileRecord | null,
) {
  const session = profile
    ? await DatingVerificationRepository.latestForProfile(profile.id)
    : null;
  const provider = getPhoneOtpProvider();
  const currentStep =
    onboarding.currentStep === 'pronouns' ? 'height' : onboarding.currentStep;
  return {
    currentStep,
    answers: readAnswers(onboarding.answers),
    completedAt: onboarding.completedAt?.toISOString() ?? null,
    phone: {
      verified: Boolean(onboarding.phoneVerifiedAt),
      maskedNumber: maskPhone(onboarding.phoneE164),
      pendingMaskedNumber: onboarding.otpExpiresAt
        ? maskPhone(onboarding.pendingPhone)
        : null,
      developmentHint: provider.developmentHint,
    },
    profile: profile
      ? {
          id: profile.id,
          status: profile.status,
          verificationStatus: profile.verificationStatus,
          photos: await presentPhotos(profile.photos, signedDatingPhotoUrl, true),
        }
      : null,
    verification: session ? presentVerificationSession(session) : null,
  };
}

export class DatingOnboardingService {
  static async get(userId: string) {
    const onboarding = await ensureOnboarding(userId);
    const profile = await DatingProfileRepository.findByUserId(userId);
    return presentOnboarding(onboarding, profile);
  }

  static async save(
    userId: string,
    input: { currentStep: OnboardingStep; answers?: OnboardingAnswers },
    now = new Date(),
  ) {
    const onboarding = await ensureOnboarding(userId);
    if (!onboarding.phoneVerifiedAt)
      throw new ForbiddenError('Verify your phone number first.');
    let profile = await DatingProfileRepository.findByUserId(userId);
    if (profile?.status === DatingProfileStatus.BANNED) {
      throw new ForbiddenError('Your 420 Dating profile is banned');
    }
    if (onboarding.completedAt) return presentOnboarding(onboarding, profile);
    if (!isOnboardingStep(input.currentStep))
      throw new ValidationError('Unknown onboarding step');

    const existing = readAnswers(onboarding.answers);
    const answers = mergeAnswers(existing, input.answers);
    assertAnswersValid(answers, now);

    const blocking = firstBlockingStep(
      input.currentStep,
      answers,
      contextFor(onboarding, profile),
      now,
    );
    if (blocking) throw new ValidationError(blocking.message, { step: blocking.step });

    if (input.answers && Object.keys(input.answers).length > 0) {
      const locationChanged = input.answers.location !== undefined;
      profile = await syncProfile(userId, answers, profile, locationChanged || !profile);
    }

    const updated = await DatingOnboardingRepository.update(userId, {
      currentStep: input.currentStep,
      answers: answers as unknown as Prisma.InputJsonValue,
    });
    return presentOnboarding(updated, profile);
  }

  static async complete(userId: string, now = new Date()) {
    const onboarding = await ensureOnboarding(userId);
    const profile = await DatingProfileRepository.findByUserId(userId);
    if (!profile)
      throw new NotFoundError('Finish your profile before completing onboarding');
    if (profile.status === DatingProfileStatus.BANNED) {
      throw new ForbiddenError('Your 420 Dating profile is banned');
    }
    if (onboarding.completedAt && profile.status !== DatingProfileStatus.DRAFT) {
      return presentOnboarding(onboarding, profile);
    }
    const answers = readAnswers(onboarding.answers);
    const blocking = firstBlockingStep(
      'complete',
      answers,
      contextFor(onboarding, profile),
      now,
    );
    if (blocking) throw new ValidationError(blocking.message, { step: blocking.step });
    if (profile.birthDate) assertLegalAge(profile.birthDate, now);

    const activated = await DatingProfileRepository.updateStatus(
      profile.id,
      DatingProfileStatus.ACTIVE,
    );
    const updated = await DatingOnboardingRepository.update(userId, {
      currentStep: 'complete',
      completedAt: onboarding.completedAt ?? now,
    });
    return presentOnboarding(updated, activated);
  }
}
