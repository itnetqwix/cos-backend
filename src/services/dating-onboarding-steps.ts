import { ageFromBirthDate, parseBirthDate } from './dating-geo.js';

/** Ordered Ripmates onboarding steps. The frontend mirrors this list in features/dating/lib/onboarding-steps.ts. */
export const ONBOARDING_STEPS = [
  'phone',
  'intro',
  'name',
  'birthday',
  'location',
  'gender',
  'height',
  'ethnicity',
  'sexuality',
  'about',
  'open-to',
  'intention',
  'connection',
  'education',
  'work',
  'hometown',
  'children',
  'religion',
  'politics',
  'cannabis-experience',
  'cannabis-occasions',
  'cannabis-methods',
  'cannabis-vibes',
  'cannabis-strains',
  'photos',
  'prompts',
  'verification',
  'complete',
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Steps that need the DRAFT profile row (photo uploads, verification). */
export const PROFILE_REQUIRED_FROM: OnboardingStep = 'photos';

export interface OnboardingAnswers {
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  birthDateConfirmed?: boolean;
  location?: {
    label: string;
    city: string;
    state: string;
    country: string;
    countryCode?: string;
    latitude?: number;
    longitude?: number;
  };
  gender?: 'MAN' | 'WOMAN' | 'NON_BINARY';
  genderIdentity?: string | null;
  genderSelfDescription?: string | null;
  sexCharacteristics?: string | null;
  pronouns?: string[];
  pronounsCustom?: string | null;
  heightCm?: number | null;
  heightUnit?: 'cm' | 'ft';
  ethnicity?: string[];
  ethnicitySelfDescription?: string | null;
  sexuality?: string | null;
  sexualitySelfDescription?: string | null;
  bio?: string | null;
  interests?: string[];
  openTo?: string[];
  intention?: string | string[];
  connectionTypes?: string[];
  educationShared?: boolean;
  schoolStartYear?: number | null;
  schoolEndYear?: number | null;
  educationLevel?: string | null;
  workplace?: string | null;
  jobTitle?: string | null;
  hometown?: { city: string; state: string; country: string } | null;
  childrenStatus?: string | null;
  familyPlans?: string | null;
  religion?: string | null;
  politics?: string | null;
  cannabisExperience?: string;
  cannabisOccasions?: string[];
  cannabisMethods?: string[];
  cannabisVibes?: string[];
  favoriteStrains?: string[];
  prompts?: { promptId: string; question: string; answer: string }[];
  visibility?: Record<string, boolean>;
}

export interface OnboardingContext {
  phoneVerified: boolean;
  imageCount: number;
  verificationFulfilled: boolean;
}

export function stepIndex(step: string): number {
  return ONBOARDING_STEPS.indexOf(step as OnboardingStep);
}

export function isOnboardingStep(step: string): step is OnboardingStep {
  return stepIndex(step) >= 0;
}

/** Message for an unmet required step, or null when the step may be passed. Optional steps always pass. */
export function onboardingStepError(
  step: OnboardingStep,
  answers: OnboardingAnswers,
  context: OnboardingContext,
  now = new Date(),
): string | null {
  switch (step) {
    case 'phone':
      return context.phoneVerified ? null : 'Verify your phone number first.';
    case 'name':
      if (!answers.firstName?.trim()) return 'Enter your first name.';
      if (!answers.lastName?.trim()) return 'Enter your last name.';
      return null;
    case 'birthday': {
      if (!answers.birthDate) return 'Enter your date of birth.';
      let birth: Date;
      try {
        birth = parseBirthDate(answers.birthDate);
      } catch {
        return 'Enter a real calendar date.';
      }
      if (birth.getTime() > now.getTime())
        return 'Your birthday cannot be in the future.';
      const age = ageFromBirthDate(birth, now);
      if (age < 18) return 'You must be at least 18 years old to use Ripmates.';
      if (age > 120) return 'Enter a valid date of birth.';
      if (!answers.birthDateConfirmed) return 'Confirm your age to continue.';
      return null;
    }
    case 'location':
      return answers.location?.city && answers.location.country
        ? null
        : 'Choose your location.';
    case 'gender':
      return answers.gender ? null : 'Choose the gender that describes you best.';
    case 'open-to':
      return answers.openTo && answers.openTo.length > 0
        ? null
        : 'Choose who you are open to dating.';
    case 'intention': {
      const hasIntention = Array.isArray(answers.intention)
        ? answers.intention.length > 0
        : Boolean(answers.intention);
      return hasIntention ? null : 'Choose what you are looking for.';
    }
    case 'photos':
      return context.imageCount > 0
        ? null
        : 'Add at least one photo. Videos cannot be your display picture.';
    case 'prompts':
      return answers.prompts && answers.prompts.some((prompt) => prompt.answer.trim())
        ? null
        : 'Answer at least one prompt.';
    case 'verification':
      return context.verificationFulfilled ? null : 'Complete verification to continue.';
    default:
      return null;
  }
}

/** First required step before `target` that is not satisfied, so a client cannot skip ahead. */
export function firstBlockingStep(
  target: OnboardingStep,
  answers: OnboardingAnswers,
  context: OnboardingContext,
  now = new Date(),
): { step: OnboardingStep; message: string } | null {
  const end = stepIndex(target);
  for (const step of ONBOARDING_STEPS.slice(0, end)) {
    const message = onboardingStepError(step, answers, context, now);
    if (message) return { step, message };
  }
  return null;
}

/** True once the answers carry every column a DatingProfile row requires. */
export function hasProfileCore(answers: OnboardingAnswers): boolean {
  return Boolean(
    answers.firstName?.trim() &&
    answers.birthDate &&
    answers.birthDateConfirmed &&
    answers.location?.city &&
    answers.location.country &&
    answers.gender &&
    answers.openTo &&
    answers.openTo.length > 0,
  );
}
