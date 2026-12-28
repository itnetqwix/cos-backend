import { FastifySchema } from 'fastify';
import { z } from 'zod';
import { CannabisExperienceLevel, DatingGender, DatingIntention } from '@prisma/client';
import { swaggerErrorEnvelope, swaggerSuccessEnvelope } from './auth.schema.js';
import {
  DATING_CANNABIS_VIBES,
  DATING_CHILDREN_STATUSES,
  DATING_CONNECTION_TYPES,
  DATING_CONSUMPTION_HABITS,
  DATING_EDUCATION_LEVELS,
  DATING_ETHNICITIES,
  DATING_FAMILY_PLANS,
  DATING_GENDER_IDENTITIES,
  DATING_HEIGHT_MAX_CM,
  DATING_HEIGHT_MIN_CM,
  DATING_METHODS,
  DATING_POLITICS,
  DATING_PRONOUNS,
  DATING_RELIGIONS,
  DATING_SEX_CHARACTERISTICS,
  DATING_SEXUALITIES,
  DATING_SHORT_TEXT_MAX,
  DATING_VISIBILITY_KEYS,
} from '../services/dating-constants.js';
import { ONBOARDING_STEPS } from '../services/dating-onboarding-steps.js';
import {
  DATING_IMAGE_CONTENT_TYPES,
  DATING_VERIFICATION_CLIP_CONTENT_TYPES,
  DATING_VERIFICATION_CLIP_MAX_BYTES,
} from '../services/storage.service.js';

const genderValues = Object.values(DatingGender) as [DatingGender, ...DatingGender[]];
const intentionValues = Object.values(DatingIntention) as [
  DatingIntention,
  ...DatingIntention[],
];
const experienceValues = Object.values(CannabisExperienceLevel) as [
  CannabisExperienceLevel,
  ...CannabisExperienceLevel[],
];
const shortText = z.string().trim().max(DATING_SHORT_TEXT_MAX).nullable().optional();
const currentYear = new Date().getUTCFullYear();
const schoolYear = z
  .number()
  .int()
  .min(1940)
  .max(currentYear + 8)
  .nullable()
  .optional();

const visibilitySchema = z
  .object(
    Object.fromEntries(
      DATING_VISIBILITY_KEYS.map((key) => [key, z.boolean().optional()]),
    ) as Record<(typeof DATING_VISIBILITY_KEYS)[number], z.ZodOptional<z.ZodBoolean>>,
  )
  .strict();

const placeSchema = z
  .object({
    label: z.string().trim().min(1).max(200),
    city: z.string().trim().min(1).max(80),
    state: z.string().trim().max(80),
    country: z.string().trim().min(1).max(80),
    countryCode: z.string().trim().length(2).optional(),
    latitude: z.number().gte(-90).lte(90).optional(),
    longitude: z.number().gte(-180).lte(180).optional(),
  })
  .strict();

/** Every key is optional so each step can autosave only what it owns. */
export const onboardingAnswersSchema = z
  .object({
    firstName: z.string().trim().min(1).max(40).optional(),
    lastName: z.string().trim().min(1).max(40).optional(),
    birthDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    birthDateConfirmed: z.boolean().optional(),
    location: placeSchema.optional(),
    gender: z.enum(['MAN', 'WOMAN', 'NON_BINARY']).optional(),
    genderIdentity: z.enum(DATING_GENDER_IDENTITIES).nullable().optional(),
    genderSelfDescription: shortText,
    sexCharacteristics: z.enum(DATING_SEX_CHARACTERISTICS).nullable().optional(),
    pronouns: z.array(z.enum(DATING_PRONOUNS)).max(3).optional(),
    pronounsCustom: z.string().trim().max(30).nullable().optional(),
    heightCm: z
      .number()
      .int()
      .min(DATING_HEIGHT_MIN_CM)
      .max(DATING_HEIGHT_MAX_CM)
      .nullable()
      .optional(),
    heightUnit: z.enum(['cm', 'ft']).optional(),
    ethnicity: z.array(z.enum(DATING_ETHNICITIES)).max(5).optional(),
    ethnicitySelfDescription: shortText,
    sexuality: z.enum(DATING_SEXUALITIES).nullable().optional(),
    sexualitySelfDescription: shortText,
    bio: z.string().trim().max(1000).nullable().optional(),
    interests: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    openTo: z.array(z.enum(genderValues)).min(1).max(5).optional(),
    intention: z
      .union([
        z.enum(intentionValues),
        z.array(z.enum(intentionValues)).max(intentionValues.length),
      ])
      .optional(),
    connectionTypes: z.array(z.enum(DATING_CONNECTION_TYPES)).max(5).optional(),
    educationShared: z.boolean().optional(),
    schoolStartYear: schoolYear,
    schoolEndYear: schoolYear,
    educationLevel: z.enum(DATING_EDUCATION_LEVELS).nullable().optional(),
    workplace: shortText,
    jobTitle: shortText,
    hometown: z
      .object({
        city: z.string().trim().max(80),
        state: z.string().trim().max(80),
        country: z.string().trim().max(80),
      })
      .strict()
      .nullable()
      .optional(),
    childrenStatus: z.enum(DATING_CHILDREN_STATUSES).nullable().optional(),
    familyPlans: z.enum(DATING_FAMILY_PLANS).nullable().optional(),
    religion: z.enum(DATING_RELIGIONS).nullable().optional(),
    politics: z.enum(DATING_POLITICS).nullable().optional(),
    cannabisExperience: z.enum(experienceValues).optional(),
    cannabisOccasions: z
      .array(z.enum(DATING_CONSUMPTION_HABITS))
      .max(DATING_CONSUMPTION_HABITS.length)
      .optional(),
    cannabisMethods: z
      .array(z.enum(DATING_METHODS))
      .max(DATING_METHODS.length)
      .optional(),
    cannabisVibes: z.array(z.enum(DATING_CANNABIS_VIBES)).max(5).optional(),
    favoriteStrains: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    prompts: z
      .array(
        z
          .object({
            promptId: z.string().trim().min(1).max(64),
            question: z.string().trim().min(1).max(160),
            answer: z.string().trim().max(280),
          })
          .strict(),
      )
      .max(3)
      .optional(),
    visibility: visibilitySchema.optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.schoolStartYear == null ||
      data.schoolEndYear == null ||
      data.schoolEndYear >= data.schoolStartYear,
    { message: 'School end year must be after the start year', path: ['schoolEndYear'] },
  );

export const onboardingSaveSchema = z
  .object({
    currentStep: z.enum(ONBOARDING_STEPS),
    answers: onboardingAnswersSchema.optional(),
  })
  .strict();

export const phoneSendSchema = z
  .object({ phone: z.string().trim().min(4).max(24) })
  .strict();

export const phoneVerifySchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{4,8}$/, 'Enter the code from your text message'),
  })
  .strict();

export const placeSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(120),
});

export const placeReverseQuerySchema = z.object({
  lat: z.coerce.number().gte(-90).lte(90),
  lng: z.coerce.number().gte(-180).lte(180),
});

export const verificationStartSchema = z
  .object({
    consent: z.literal(true),
    channel: z.enum(['DESKTOP', 'MOBILE_HANDOFF']),
    email: z.string().trim().email().max(254).optional(),
  })
  .strict();

const captureContentTypes = [
  ...Object.keys(DATING_IMAGE_CONTENT_TYPES),
  ...Object.keys(DATING_VERIFICATION_CLIP_CONTENT_TYPES),
] as [string, ...string[]];

export const verificationPresignSchema = z
  .object({
    kind: z.enum(['selfie', 'clip']),
    contentType: z.enum(captureContentTypes),
    fileSizeBytes: z.number().int().positive().max(DATING_VERIFICATION_CLIP_MAX_BYTES),
  })
  .strict();

export const verificationSubmitSchema = z
  .object({
    selfieObjectKey: z.string().trim().min(1).max(300),
    clipObjectKey: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export const handoffExchangeSchema = z
  .object({ code: z.string().trim().min(6).max(12) })
  .strict();

const errors = {
  400: swaggerErrorEnvelope('Validation error'),
  401: swaggerErrorEnvelope('Unauthorized'),
  403: swaggerErrorEnvelope('Forbidden'),
  404: swaggerErrorEnvelope('Not found'),
  409: swaggerErrorEnvelope('Conflict'),
  429: swaggerErrorEnvelope('Too many requests'),
  503: swaggerErrorEnvelope('Provider unavailable'),
};

const objectData: Record<string, unknown> = {
  type: 'object',
  additionalProperties: true,
};
const anyBody = { body: { type: 'object', additionalProperties: true } };

function onboardingRoute(
  summary: string,
  extras: Partial<FastifySchema> = {},
  authenticated = true,
): FastifySchema {
  return {
    tags: ['Ripmates Onboarding'],
    summary,
    description: authenticated
      ? 'Authenticated Ripskis member. Phone numbers are returned masked. Birth dates, exact coordinates, OTP codes, and verification secrets are never returned.'
      : 'Mobile verification handoff. Authorized by a short-lived handoff token in the X-Ripmates-Handoff header, never by a URL parameter.',
    ...(authenticated ? { security: [{ bearerAuth: [] }] } : {}),
    response: {
      200: swaggerSuccessEnvelope(objectData, 'OK'),
      201: swaggerSuccessEnvelope(objectData, 'OK'),
      ...errors,
    },
    ...extras,
  };
}

export const getOnboardingSwaggerSchema = onboardingRoute(
  'Get my Ripmates onboarding progress',
);
export const saveOnboardingSwaggerSchema = onboardingRoute(
  'Autosave onboarding answers and the current step',
  anyBody,
);
export const completeOnboardingSwaggerSchema = onboardingRoute(
  'Finish onboarding and activate the dating profile',
);
export const sendPhoneCodeSwaggerSchema = onboardingRoute(
  'Send a phone verification code',
  anyBody,
);
export const verifyPhoneCodeSwaggerSchema = onboardingRoute(
  'Verify the phone code',
  anyBody,
);
export const searchPlacesSwaggerSchema = onboardingRoute(
  'Search addresses for the location step',
  {
    querystring: {
      type: 'object',
      required: ['q'],
      properties: { q: { type: 'string' } },
    },
  },
);
export const reversePlaceSwaggerSchema = onboardingRoute(
  'Resolve an approximate place from coordinates',
  {
    querystring: {
      type: 'object',
      required: ['lat', 'lng'],
      properties: { lat: { type: 'number' }, lng: { type: 'number' } },
    },
  },
);
export const startVerificationSwaggerSchema = onboardingRoute(
  'Start a liveness verification session',
  anyBody,
);
export const currentVerificationSwaggerSchema = onboardingRoute(
  'Read the current verification session status from the backend',
);
export const presignVerificationCaptureSwaggerSchema = onboardingRoute(
  'Presign a verification selfie or liveness clip',
  {
    ...anyBody,
    params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } },
  },
);
export const submitVerificationCaptureSwaggerSchema = onboardingRoute(
  'Submit verification captures for processing',
  {
    ...anyBody,
    params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } },
  },
);
export const handoffExchangeSwaggerSchema = onboardingRoute(
  'Exchange an emailed verification code for a short-lived handoff token',
  anyBody,
  false,
);
export const handoffPresignSwaggerSchema = onboardingRoute(
  'Presign a capture from the mobile handoff page',
  anyBody,
  false,
);
export const handoffSubmitSwaggerSchema = onboardingRoute(
  'Submit captures from the mobile handoff page',
  anyBody,
  false,
);
export const adminVerificationQueueSwaggerSchema: FastifySchema = {
  tags: ['Ripmates Onboarding'],
  summary: 'List liveness sessions awaiting manual review',
  security: [{ bearerAuth: [] }],
  response: { 200: swaggerSuccessEnvelope(objectData, 'OK'), ...errors },
};
