import { Prisma } from '@prisma/client';
import { ageFromBirthDate, distanceMiles } from './dating-geo.js';
import { isDatingVideoObjectKey } from './storage.service.js';
import { DATING_VISIBILITY_DEFAULTS } from './dating-constants.js';
import { effectiveDatingTier } from './dating-entitlements.js';

export interface DatingPrompt {
  promptId: string;
  question: string;
  answer: string;
}

export interface DatingPhotoView {
  id: string;
  url: string | null;
  sortOrder: number;
  isPrimary: string | boolean;
  caption: string | null;
  mediaType: 'image' | 'video';
}

export function readPrompts(value: Prisma.JsonValue | null | undefined): DatingPrompt[] {
  if (!Array.isArray(value)) return [];
  const prompts: DatingPrompt[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.promptId !== 'string' || typeof row.question !== 'string') continue;
    if (typeof row.answer !== 'string') continue;
    prompts.push({
      promptId: row.promptId,
      question: row.question,
      answer: row.answer,
    });
  }
  return prompts;
}

export function datingPage<T>(items: T[], total: number, page: number, limit: number) {
  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

type PhotoLike = {
  id: string;
  objectKey: string;
  sortOrder: number;
  isPrimary: boolean;
  caption: string | null;
  moderationStatus: string;
};

export async function presentPhotos(
  photos: PhotoLike[],
  sign: (objectKey: string) => Promise<string | null>,
  includeUnapproved: boolean,
) {
  const visible = includeUnapproved
    ? photos
    : photos.filter((photo) => photo.moderationStatus === 'APPROVED');
  return Promise.all(
    visible
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(async (photo) => ({
        id: photo.id,
        url: await sign(photo.objectKey),
        sortOrder: photo.sortOrder,
        isPrimary: photo.isPrimary,
        caption: photo.caption,
        mediaType: isDatingVideoObjectKey(photo.objectKey) ? 'video' : 'image',
      })),
  );
}

export function primaryPhoto(photos: PhotoLike[]): PhotoLike | null {
  const images = photos.filter(
    (photo) =>
      photo.moderationStatus === 'APPROVED' && !isDatingVideoObjectKey(photo.objectKey),
  );
  return (
    images.find((photo) => photo.isPrimary) ??
    images.slice().sort((a, b) => a.sortOrder - b.sortOrder)[0] ??
    null
  );
}

function displayedAge(profile: {
  birthDate: Date | null;
  statedAge?: number | null;
}): number | null {
  if (profile.statedAge != null) return profile.statedAge;
  if (profile.birthDate) return ageFromBirthDate(profile.birthDate);
  return null;
}

type NarrativeSource = {
  id: string;
  displayName: string;
  birthDate: Date | null;
  statedAge?: number | null;
  gender: string;
  city: string;
  state: string;
  country: string;
  verificationStatus: string;
  datingIntention: string;
  consumptionHabits: string[];
  favoriteMethods: string[];
  cannabisExperienceLevel: string;
  favoriteStrains: string[];
  lifestyleInterests: string[];
  bio: string | null;
  profilePrompts: Prisma.JsonValue | null;
  isAgeHidden: boolean;
  isDistanceHidden: boolean;
  latitudeFuzzy: number | null;
  longitudeFuzzy: number | null;
  photos: PhotoLike[];
  membershipTier?: string | null;
  membershipExpiresAt?: Date | string | null;
} & Partial<DetailSource>;

type DetailSource = {
  genderIdentity: string | null;
  genderSelfDescription: string | null;
  pronouns: string[];
  heightCm: number | null;
  ethnicity: string[];
  sexuality: string | null;
  connectionTypes: string[];
  cannabisVibes: string[];
  schoolStartYear: number | null;
  schoolEndYear: number | null;
  educationLevel: string | null;
  workplace: string | null;
  jobTitle: string | null;
  hometownCity: string | null;
  hometownState: string | null;
  hometownCountry: string | null;
  childrenStatus: string | null;
  familyPlans: string | null;
  religion: string | null;
  politics: string | null;
  fieldVisibility: Prisma.JsonValue | null;
};

function visibleFields(
  value: Prisma.JsonValue | null | undefined,
): Record<string, boolean> {
  const map: Record<string, boolean> = { ...DATING_VISIBILITY_DEFAULTS };
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, flag] of Object.entries(value)) {
      if (key in map && typeof flag === 'boolean') map[key] = flag;
    }
  }
  return map;
}

/** Optional onboarding details, filtered by the owner's "Show this on my profile?" choices. */
export function presentDetails(profile: Partial<DetailSource>) {
  const show = visibleFields(profile.fieldVisibility);
  const pick = <T>(key: string, value: T | null | undefined): T | null =>
    show[key] && value != null && !(Array.isArray(value) && value.length === 0)
      ? value
      : null;
  const years =
    profile.schoolStartYear || profile.schoolEndYear
      ? [profile.schoolStartYear, profile.schoolEndYear].filter(Boolean).join(' – ')
      : null;
  const hometown = [profile.hometownCity, profile.hometownState, profile.hometownCountry]
    .filter(Boolean)
    .join(', ');
  return {
    genderIdentity: pick(
      'genderIdentity',
      profile.genderIdentity === 'SELF_DESCRIBE'
        ? profile.genderSelfDescription
        : profile.genderIdentity,
    ),
    pronouns: pick('pronouns', profile.pronouns),
    heightCm: pick('height', profile.heightCm),
    ethnicity: pick('ethnicity', profile.ethnicity),
    sexuality: pick('sexuality', profile.sexuality),
    schoolYears: pick('schoolYears', years),
    educationLevel: pick('educationLevel', profile.educationLevel),
    workplace: pick('workplace', profile.workplace),
    jobTitle: pick('jobTitle', profile.jobTitle),
    hometown: pick('hometown', hometown || null),
    children: pick('children', profile.childrenStatus),
    familyPlans: pick('familyPlans', profile.familyPlans),
    religion: pick('religion', profile.religion),
    politics: pick('politics', profile.politics),
  };
}

export async function presentNarrative(
  profile: NarrativeSource,
  options: {
    viewer: {
      city: string;
      latitudeFuzzy: number | null;
      longitudeFuzzy: number | null;
    } | null;
    revealAge: boolean;
    revealDistance: boolean;
    sign: (objectKey: string) => Promise<string | null>;
    includeUnapprovedPhotos: boolean;
  },
) {
  const age = options.revealAge ? displayedAge(profile) : null;
  let distanceMilesValue: number | null = null;
  let distanceLabel: string | null = null;
  const viewer = options.viewer;
  if (
    viewer &&
    options.revealDistance &&
    viewer.latitudeFuzzy != null &&
    viewer.longitudeFuzzy != null &&
    profile.latitudeFuzzy != null &&
    profile.longitudeFuzzy != null
  ) {
    distanceMilesValue = distanceMiles(
      viewer.latitudeFuzzy,
      viewer.longitudeFuzzy,
      profile.latitudeFuzzy,
      profile.longitudeFuzzy,
    );
  } else if (viewer && !options.revealDistance) {
    distanceLabel =
      viewer.city.trim().toLowerCase() === profile.city.trim().toLowerCase()
        ? 'Same City'
        : 'Nearby';
  }

  return {
    id: profile.id,
    vitals: {
      displayName: profile.displayName,
      age,
      gender: profile.gender,
      city: profile.city,
      state: profile.state,
      country: profile.country,
      distanceMiles: distanceMilesValue,
      distanceLabel,
      verificationStatus: profile.verificationStatus,
    },
    photos: await presentPhotos(
      profile.photos,
      options.sign,
      options.includeUnapprovedPhotos,
    ),
    prompts: readPrompts(profile.profilePrompts),
    cannabisVitals: {
      consumptionHabits: profile.consumptionHabits,
      favoriteMethods: profile.favoriteMethods,
      cannabisExperienceLevel: profile.cannabisExperienceLevel,
      favoriteStrains: profile.favoriteStrains,
      vibes: profile.cannabisVibes ?? [],
    },
    lifestyle: {
      datingIntention: profile.datingIntention,
      lifestyleInterests: profile.lifestyleInterests,
      bio: profile.bio,
      connectionTypes: profile.connectionTypes ?? [],
    },
    details: presentDetails(profile),
    foundingMember: effectiveDatingTier(profile) !== 'FREE',
  };
}

const SECRET_KEYS = new Set([
  'birthdate',
  'statedage',
  'latitude',
  'longitude',
  'latitudefuzzy',
  'longitudefuzzy',
  'verificationphotokey',
  'voiceintroobjectkey',
  'email',
  'phone',
  'phonenumber',
  'passwordhash',
  'objectkey',
  'moderationstatus',
  'resolutionnotes',
  'reviewedbyid',
  'reviewedat',
  'accountstatus',
  'lastname',
  'sexcharacteristics',
  'phonee164',
  'fieldvisibility',
  'selfieobjectkey',
  'clipobjectkey',
]);

const PUBLIC_ONLY_SECRET_KEYS = new Set(['userid', 'status', 'isincognito']);

function rejectSecret(value: unknown, scope: 'public' | 'owner'): void {
  if (Array.isArray(value)) {
    for (const item of value) rejectSecret(item, scope);
    return;
  }
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && value.includes('dating-verification/')) {
      throw new Error('Dating payload leaked a verification photo');
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const norm = key.toLowerCase();
    if (
      SECRET_KEYS.has(norm) ||
      (scope === 'public' && PUBLIC_ONLY_SECRET_KEYS.has(norm))
    ) {
      throw new Error(`Dating payload leaked ${key}`);
    }
    rejectSecret(child, scope);
  }
}

/** Public cards hide account, coordinate, verification, and moderation fields. Owner payloads may include userId and status. */
export function assertPublicProfileHasNoSecrets(
  payload: unknown,
  scope: 'public' | 'owner' = 'public',
): void {
  rejectSecret(payload, scope);
}
