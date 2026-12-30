import { randomUUID } from 'node:crypto';
import {
  CannabisExperienceLevel,
  DatingGender,
  DatingIntention,
  DatingProfileStatus,
  DatingVerificationStatus,
  Prisma,
} from '@prisma/client';
import { DatingPrompt } from '../services/dating-view.js';
import { datingCol, hydrateDatingProfile } from './dating-mongo.js';

export type DatingProfileRecord = import('./dating-mongo.js').DatingProfileDoc;

export type DatingPreferencesWrite = {
  minAge: number;
  maxAge: number;
  ageDealbreaker: boolean;
  maxDistanceMiles: number;
  distanceDealbreaker: boolean;
  targetGenders: string[];
  genderDealbreaker: boolean;
  cannabisHabitsFilter: string[];
  cannabisHabitsDealbreaker: boolean;
  intentionsFilter: string[];
  intentionsDealbreaker: boolean;
  verifiedOnly: boolean;
  signalsFilter: string[];
};

export type DatingProfileWrite = {
  accountId: string;
  displayName: string;
  birthDate: Date | null;
  statedAge: number | null;
  gender: DatingGender;
  interestedIn: string[];
  bio: string | null;
  datingIntention: DatingIntention;
  consumptionHabits: string[];
  favoriteStrains: string[];
  cannabisExperienceLevel: CannabisExperienceLevel;
  favoriteMethods: string[];
  lifestyleInterests: string[];
  city: string;
  state: string;
  country: string;
  latitudeFuzzy: number | null;
  longitudeFuzzy: number | null;
  profilePrompts: DatingPrompt[];
  isIncognito: boolean;
  isDistanceHidden: boolean;
  isAgeHidden: boolean;
  preferences: DatingPreferencesWrite;
  details?: DatingProfileDetails;
};

export type DatingProfileDetails = {
  firstName?: string | null;
  lastName?: string | null;
  genderIdentity?: string | null;
  genderSelfDescription?: string | null;
  sexCharacteristics?: string | null;
  pronouns?: string[];
  heightCm?: number | null;
  ethnicity?: string[];
  sexuality?: string | null;
  connectionTypes?: string[];
  cannabisVibes?: string[];
  schoolStartYear?: number | null;
  schoolEndYear?: number | null;
  educationLevel?: string | null;
  workplace?: string | null;
  jobTitle?: string | null;
  hometownCity?: string | null;
  hometownState?: string | null;
  hometownCountry?: string | null;
  childrenStatus?: string | null;
  familyPlans?: string | null;
  religion?: string | null;
  politics?: string | null;
  fieldVisibility?: Prisma.InputJsonValue;
};

const preferenceFields = [
  'minAge',
  'maxAge',
  'ageDealbreaker',
  'maxDistanceMiles',
  'distanceDealbreaker',
  'targetGenders',
  'genderDealbreaker',
  'cannabisHabitsFilter',
  'cannabisHabitsDealbreaker',
  'intentionsFilter',
  'intentionsDealbreaker',
  'verifiedOnly',
  'signalsFilter',
] as const;

export class DatingProfileRepository {
  static async findByUserId(accountId: string): Promise<DatingProfileRecord | null> {
    const row = await (await datingCol('dating_profiles')).findOne({ accountId });
    return row ? hydrateDatingProfile(String(row._id)) : null;
  }

  static async findById(id: string): Promise<DatingProfileRecord | null> {
    return hydrateDatingProfile(id);
  }

  static async create(data: DatingProfileWrite): Promise<DatingProfileRecord> {
    const now = new Date();
    const id = randomUUID();
    await (
      await datingCol('dating_profiles')
    ).insertOne({
      _id: id,
      accountId: data.accountId,
      userId: null,
      displayName: data.displayName,
      birthDate: data.birthDate,
      statedAge: data.statedAge,
      gender: data.gender,
      interestedIn: data.interestedIn,
      bio: data.bio,
      datingIntention: data.datingIntention,
      consumptionHabits: data.consumptionHabits,
      favoriteStrains: data.favoriteStrains,
      cannabisExperienceLevel: data.cannabisExperienceLevel,
      favoriteMethods: data.favoriteMethods,
      lifestyleInterests: data.lifestyleInterests,
      city: data.city,
      state: data.state,
      country: data.country,
      latitudeFuzzy: data.latitudeFuzzy,
      longitudeFuzzy: data.longitudeFuzzy,
      profilePrompts: data.profilePrompts,
      isIncognito: data.isIncognito,
      isDistanceHidden: data.isDistanceHidden,
      isAgeHidden: data.isAgeHidden,
      verificationStatus: DatingVerificationStatus.UNVERIFIED,
      status: DatingProfileStatus.DRAFT,
      ...(data.details ?? {}),
      createdAt: now,
      updatedAt: now,
    });
    await (
      await datingCol('dating_preferences')
    ).insertOne({
      _id: randomUUID(),
      profileId: id,
      ...data.preferences,
      createdAt: now,
      updatedAt: now,
    });
    return (await hydrateDatingProfile(id))!;
  }

  static async update(
    id: string,
    data: Prisma.DatingProfileUpdateInput | Record<string, unknown>,
  ): Promise<DatingProfileRecord> {
    const patch = Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(
        ([, value]) => value !== undefined,
      ),
    );
    await (
      await datingCol('dating_profiles')
    ).updateOne({ _id: id }, { $set: { ...patch, updatedAt: new Date() } });
    return (await hydrateDatingProfile(id))!;
  }

  static async updatePreferences(
    profileId: string,
    data: Partial<DatingPreferencesWrite>,
  ): Promise<DatingProfileRecord> {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    for (const field of preferenceFields) {
      if (data[field] !== undefined) patch[field] = data[field];
    }
    await (
      await datingCol('dating_preferences')
    ).updateOne({ profileId }, { $set: patch });
    return (await hydrateDatingProfile(profileId))!;
  }

  static async deleteById(id: string): Promise<void> {
    await (await datingCol('dating_photos')).deleteMany({ profileId: id });
    await (await datingCol('dating_preferences')).deleteMany({ profileId: id });
    await (await datingCol('dating_profiles')).deleteOne({ _id: id });
  }

  static async updateStatus(
    id: string,
    status: DatingProfileStatus,
  ): Promise<DatingProfileRecord> {
    return this.update(id, { status });
  }

  static async updateVerification(
    id: string,
    verificationStatus: DatingVerificationStatus,
    verificationPhotoKey?: string | null,
  ): Promise<DatingProfileRecord> {
    return this.update(id, {
      verificationStatus,
      ...(verificationPhotoKey !== undefined ? { verificationPhotoKey } : {}),
    });
  }
}
