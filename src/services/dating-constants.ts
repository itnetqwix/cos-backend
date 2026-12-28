/** Engineering defaults chosen from the 420 Dating blueprint. */
export const DATING_LIKE_LIMIT_PER_DAY = 100;
export const DATING_MESSAGE_LIMIT_PER_MINUTE = 30;
export const DATING_REPORT_LIMIT_PER_DAY = 5;
export const DATING_PHOTO_PRESIGN_LIMIT_PER_HOUR = 10;
export const DATING_MAX_PHOTOS = 6;
export const DATING_MAX_PROMPTS = 3;
export const DATING_MESSAGE_MAX = 2000;
export const DATING_COMMENT_MAX = 500;
export const DATING_BIO_MAX = 1000;
export const DATING_CAPTION_MAX = 140;
export const DATING_DISPLAY_NAME_MAX = 40;
export const DATING_AUTO_PAUSE_REPORTS = 3;
export const DATING_AUTO_BAN_SOLICITATIONS = 3;

export const DATING_CONSUMPTION_HABITS = [
  'Daily',
  'Weekends',
  'Occasional',
  'Medical Only',
  'Socially',
  'Edibles Only',
  'Evenings',
  'Regularly',
  'Always',
] as const;

export const DATING_METHODS = [
  'Joint',
  'Blunt',
  'Bong',
  'Pipe',
  'Dab Rig',
  'Vaporizer',
  'Edibles',
  'Beverage',
  'Other',
] as const;

/** Onboarding option catalogs. The frontend mirrors these in features/dating/lib/onboarding-options.ts. */
export const DATING_GENDER_IDENTITIES = [
  'AGENDER',
  'BIGENDER',
  'GENDERFLUID',
  'GENDERQUEER',
  'GENDER_NONCONFORMING',
  'TRANS_MAN',
  'TRANS_WOMAN',
  'TRANSFEMININE',
  'TRANSMASCULINE',
  'TWO_SPIRIT',
  'QUESTIONING',
  'SELF_DESCRIBE',
] as const;

export const DATING_SEX_CHARACTERISTICS = [
  'INTERSEX',
  'NOT_INTERSEX',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_PRONOUNS = [
  'HE_HIM',
  'SHE_HER',
  'THEY_THEM',
  'OTHER',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_ETHNICITIES = [
  'WHITE_CAUCASIAN',
  'BLACK_AFRICAN_DESCENT',
  'EAST_ASIAN',
  'HISPANIC_LATINO',
  'MIDDLE_EASTERN',
  'NATIVE_AMERICAN',
  'PACIFIC_ISLANDER',
  'SOUTH_ASIAN',
  'SOUTHEAST_ASIAN',
  'SELF_DESCRIBE',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_SEXUALITIES = [
  'STRAIGHT',
  'GAY',
  'LESBIAN',
  'BISEXUAL',
  'PANSEXUAL',
  'QUEER',
  'ASEXUAL',
  'DEMISEXUAL',
  'QUESTIONING',
  'SELF_DESCRIBE',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_CONNECTION_TYPES = [
  'MONOGAMY',
  'ETHICAL_NON_MONOGAMY',
  'OPEN_RELATIONSHIP',
  'POLYAMORY',
  'FIGURING_IT_OUT',
] as const;

export const DATING_EDUCATION_LEVELS = [
  'HIGH_SCHOOL',
  'TRADE_SCHOOL',
  'IN_COLLEGE',
  'UNDERGRADUATE',
  'IN_GRAD_SCHOOL',
  'POSTGRADUATE',
  'DOCTORATE',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_CHILDREN_STATUSES = [
  'HAS_CHILDREN',
  'NO_CHILDREN',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_FAMILY_PLANS = [
  'WANT_CHILDREN',
  'DONT_WANT_CHILDREN',
  'OPEN_TO_CHILDREN',
  'NOT_SURE',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_RELIGIONS = [
  'AGNOSTIC',
  'ATHEIST',
  'BUDDHIST',
  'CATHOLIC',
  'CHRISTIAN',
  'HINDU',
  'JEWISH',
  'MUSLIM',
  'SIKH',
  'SPIRITUAL',
  'OTHER',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_POLITICS = [
  'LIBERAL',
  'MODERATE',
  'CONSERVATIVE',
  'NOT_POLITICAL',
  'OTHER',
  'PREFER_NOT_TO_SAY',
] as const;

export const DATING_CANNABIS_VIBES = [
  'RELAXATION',
  'CREATIVITY',
  'SOCIAL_SESSIONS',
  'NATURE_OUTDOORS',
  'EXPLORING',
] as const;

/**
 * Keys of DatingProfile.fieldVisibility. Missing keys fall back to DATING_VISIBILITY_DEFAULTS.
 * Sex characteristics and last name are private and have no visibility key.
 */
export const DATING_VISIBILITY_KEYS = [
  'genderIdentity',
  'pronouns',
  'height',
  'ethnicity',
  'sexuality',
  'schoolYears',
  'educationLevel',
  'workplace',
  'jobTitle',
  'hometown',
  'children',
  'familyPlans',
  'religion',
  'politics',
] as const;

export type DatingVisibilityKey = (typeof DATING_VISIBILITY_KEYS)[number];

export const DATING_VISIBILITY_DEFAULTS: Record<DatingVisibilityKey, boolean> = {
  genderIdentity: true,
  pronouns: true,
  height: true,
  ethnicity: true,
  sexuality: true,
  schoolYears: true,
  educationLevel: true,
  workplace: true,
  jobTitle: true,
  hometown: true,
  children: true,
  familyPlans: true,
  religion: true,
  politics: true,
};

export const DATING_HEIGHT_MIN_CM = 90;
export const DATING_HEIGHT_MAX_CM = 250;
export const DATING_SHORT_TEXT_MAX = 60;

export const DATING_PROMPT_CATALOG = [
  { promptId: 'highest-thought', question: "The highest thought I've ever had..." },
  { promptId: 'ideal-420-date', question: 'Our ideal 4/20 date would be...' },
  { promptId: 'munchies', question: 'My ultimate munchies snack combo is...' },
  { promptId: 'sesh-soundtrack', question: 'The soundtrack to our first sesh is...' },
  { promptId: 'green-flag', question: 'A green flag I look for is...' },
] as const;

export const DATING_POLICY_REJECTION =
  'Your text contains prohibited terms. Ripskis strictly prohibits commercial drug sales, pricing, or off-platform handles.';
