/**
 * Idempotent Hippie Mates Discover seed.
 * Writes 20 verified ACTIVE profiles plus the USA tester
 * `usauser@hippiemates.test` into ripskis_staging. Does not touch Ripskis User rows.
 *
 *   npx tsx scripts/seed-hippiemates-test-users.ts
 */
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';
import { hashPassword } from '../src/utils/crypto.js';

dotenv.config();

type SeedPerson = {
  n: number;
  gender: 'MAN' | 'WOMAN';
  interestedIn: 'MAN' | 'WOMAN';
  displayName: string;
  age: number;
  city: string;
  state: string;
  country: string;
  lat: number;
  lng: number;
  hobbies: string[];
  habit: string;
  vibe: string;
  prompt: string;
};

const PEOPLE: SeedPerson[] = [
  { n: 1, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Leo Carter', age: 26, city: 'Austin', state: 'TX', country: 'United States', lat: 30.2672, lng: -97.7431, hobbies: ['Tennis', 'Hiking'], habit: 'Socially', vibe: 'NATURE_OUTDOORS', prompt: 'Clay courts in the morning, trails after.' },
  { n: 2, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Noah Bennett', age: 24, city: 'Denver', state: 'CO', country: 'United States', lat: 39.7392, lng: -104.9903, hobbies: ['Hiking', 'Mountain Travel'], habit: 'Occasional', vibe: 'EXPLORING', prompt: 'Give me a trail map and a free Saturday.' },
  { n: 3, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Mateo Alvarez', age: 27, city: 'Miami', state: 'FL', country: 'United States', lat: 25.7617, lng: -80.1918, hobbies: ['Beaches', 'Tennis'], habit: 'Weekends', vibe: 'SOCIAL_SESSIONS', prompt: 'Dawn patrol, then a mixed doubles match.' },
  { n: 4, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Julian Brooks', age: 29, city: 'Los Angeles', state: 'CA', country: 'United States', lat: 34.0522, lng: -118.2437, hobbies: ['Photography', 'Beaches'], habit: 'Evenings', vibe: 'CREATIVITY', prompt: 'Golden hour on the westside, then tacos.' },
  { n: 5, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Owen Walsh', age: 31, city: 'Brooklyn', state: 'NY', country: 'United States', lat: 40.6782, lng: -73.9442, hobbies: ['Music', 'Photography'], habit: 'Socially', vibe: 'CREATIVITY', prompt: 'Tiny venue shows and a late walk home.' },
  { n: 6, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Caleb Nguyen', age: 32, city: 'Seattle', state: 'WA', country: 'United States', lat: 47.6062, lng: -122.3321, hobbies: ['Photography', 'Golf'], habit: 'Medical Only', vibe: 'RELAXATION', prompt: 'Fog, fairways, and a slow morning.' },
  { n: 7, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Ethan Brooks', age: 25, city: 'Portland', state: 'OR', country: 'United States', lat: 45.5152, lng: -122.6784, hobbies: ['Music', 'Hiking'], habit: 'Evenings', vibe: 'CREATIVITY', prompt: 'Open mics and mossy forest loops.' },
  { n: 8, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Miles Harper', age: 28, city: 'Chicago', state: 'IL', country: 'United States', lat: 41.8781, lng: -87.6298, hobbies: ['Golf', 'Music'], habit: 'Weekends', vibe: 'SOCIAL_SESSIONS', prompt: 'Lakefront nine and a vinyl night.' },
  { n: 9, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Ryan Cole', age: 30, city: 'San Diego', state: 'CA', country: 'United States', lat: 32.7157, lng: -117.1611, hobbies: ['Beaches', 'Tennis'], habit: 'Occasional', vibe: 'EXPLORING', prompt: 'Sunset sets and a decent backhand.' },
  { n: 10, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Grant Ellis', age: 33, city: 'Nashville', state: 'TN', country: 'United States', lat: 36.1627, lng: -86.7816, hobbies: ['Music', 'Hiking'], habit: 'Regularly', vibe: 'RELAXATION', prompt: 'Songwriter rounds, then a ridge trail.' },
  { n: 11, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Maya Thompson', age: 25, city: 'Brooklyn', state: 'NY', country: 'United States', lat: 40.6782, lng: -73.9442, hobbies: ['Photography', 'Music'], habit: 'Socially', vibe: 'CREATIVITY', prompt: 'Street portraits and tiny venue shows.' },
  { n: 12, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Sofia Ramirez', age: 26, city: 'Los Angeles', state: 'CA', country: 'United States', lat: 34.0522, lng: -118.2437, hobbies: ['Tennis', 'Beaches'], habit: 'Occasional', vibe: 'EXPLORING', prompt: 'Canyon courts and late ocean air.' },
  { n: 13, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Harper Quinn', age: 23, city: 'Denver', state: 'CO', country: 'United States', lat: 39.7392, lng: -104.9903, hobbies: ['Hiking', 'Golf'], habit: 'Weekends', vibe: 'NATURE_OUTDOORS', prompt: 'Foothills first, then a twilight nine.' },
  { n: 14, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Chloe Adams', age: 34, city: 'Chicago', state: 'IL', country: 'United States', lat: 41.8781, lng: -87.6298, hobbies: ['Golf', 'Photography'], habit: 'Evenings', vibe: 'CREATIVITY', prompt: 'Lakefront light and a patient caddie.' },
  { n: 15, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Elena Rossi', age: 30, city: 'Miami', state: 'FL', country: 'United States', lat: 25.7617, lng: -80.1918, hobbies: ['Beaches', 'Tennis'], habit: 'Weekends', vibe: 'RELAXATION', prompt: 'Salt air, baseline rallies, no agenda.' },
  { n: 16, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Ava Mitchell', age: 27, city: 'Austin', state: 'TX', country: 'United States', lat: 30.2672, lng: -97.7431, hobbies: ['Music', 'Hiking'], habit: 'Socially', vibe: 'SOCIAL_SESSIONS', prompt: 'Live oaks, a patio set, easy conversation.' },
  { n: 17, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Nora Bennett', age: 29, city: 'Seattle', state: 'WA', country: 'United States', lat: 47.6062, lng: -122.3321, hobbies: ['Photography', 'Mountain Travel'], habit: 'Evenings', vibe: 'NATURE_OUTDOORS', prompt: 'Ferry light and a camera I actually use.' },
  { n: 18, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Lila Gomez', age: 24, city: 'Portland', state: 'OR', country: 'United States', lat: 45.5152, lng: -122.6784, hobbies: ['Hiking', 'Music'], habit: 'Occasional', vibe: 'EXPLORING', prompt: 'Forest loops and a shared playlist.' },
  { n: 19, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Isla Morgan', age: 28, city: 'San Diego', state: 'CA', country: 'United States', lat: 32.7157, lng: -117.1611, hobbies: ['Beaches', 'Photography'], habit: 'Weekends', vibe: 'RELAXATION', prompt: 'Tide pools, film photos, no rush.' },
  { n: 20, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Ruby Hayes', age: 31, city: 'Nashville', state: 'TN', country: 'United States', lat: 36.1627, lng: -86.7816, hobbies: ['Music', 'Golf'], habit: 'Socially', vibe: 'SOCIAL_SESSIONS', prompt: 'A writers round and a quiet back nine.' },
];

function requireEnv(name: 'MONGODB_URI' | 'MONGODB_DB_NAME'): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function upsertSeedPerson(
  db: ReturnType<MongoClient['db']>,
  now: Date,
  person: SeedPerson & { email: string; password: string; photoKey: string },
) {
  const passwordHash = await hashPassword(person.password);
  const accounts = db.collection('dating_accounts');
  const profiles = db.collection('dating_profiles');
  const prefs = db.collection('dating_preferences');
  const photos = db.collection('dating_photos');
  const existingAccount = await accounts.findOne({ email: person.email });
  const accountId = existingAccount ? String(existingAccount._id) : randomUUID();
  if (existingAccount) {
    await accounts.updateOne(
      { _id: existingAccount._id },
      { $set: { passwordHash, status: 'ACTIVE', updatedAt: now } },
    );
  } else {
    await accounts.insertOne({
      _id: accountId,
      email: person.email,
      passwordHash,
      role: 'MEMBER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
  }

  const existingProfile = await profiles.findOne({ accountId });
  const profileId = existingProfile ? String(existingProfile._id) : randomUUID();
  const profileDoc = {
    accountId,
    userId: null,
    displayName: person.displayName,
    birthDate: null,
    statedAge: person.age,
    gender: person.gender,
    interestedIn: [person.interestedIn],
    bio: `${person.displayName.split(' ')[0]} likes ${person.hobbies.join(', ').toLowerCase()} and easy conversation.`,
    datingIntention: 'LONG_TERM',
    consumptionHabits: [person.habit],
    favoriteStrains: [],
    cannabisExperienceLevel: 'CASUAL_PUFFER',
    favoriteMethods: ['Joint'],
    lifestyleInterests: person.hobbies,
    cannabisVibes: [person.vibe],
    city: person.city,
    state: person.state,
    country: person.country,
    latitudeFuzzy: person.lat,
    longitudeFuzzy: person.lng,
    profilePrompts: [
      {
        promptId: 'ideal-420-date',
        question: 'Our ideal 4/20 date would be...',
        answer: person.prompt,
      },
    ],
    isIncognito: false,
    isDistanceHidden: false,
    isAgeHidden: false,
    verificationStatus: 'VERIFIED',
    status: 'ACTIVE',
    membershipTier: 'FREE',
    membershipExpiresAt: null,
    updatedAt: now,
  };
  let created = 0;
  let updated = 0;
  if (existingProfile) {
    await profiles.updateOne({ _id: existingProfile._id }, { $set: profileDoc });
    updated = 1;
  } else {
    await profiles.insertOne({ _id: profileId, ...profileDoc, createdAt: now });
    created = 1;
  }

  await prefs.updateOne(
    { profileId },
    {
      $set: {
        minAge: 18,
        maxAge: 99,
        ageDealbreaker: false,
        maxDistanceMiles: 100,
        distanceDealbreaker: false,
        targetGenders: [person.interestedIn],
        genderDealbreaker: true,
        cannabisHabitsFilter: [],
        cannabisHabitsDealbreaker: false,
        intentionsFilter: [],
        intentionsDealbreaker: false,
        verifiedOnly: false,
        signalsFilter: [],
        updatedAt: now,
      },
      $setOnInsert: { _id: randomUUID(), profileId, createdAt: now },
    },
    { upsert: true },
  );

  await photos.updateOne(
    { profileId, isPrimary: true },
    {
      $set: {
        objectKey: person.photoKey,
        sortOrder: 0,
        isPrimary: true,
        caption: person.hobbies[0],
        moderationStatus: 'APPROVED',
        updatedAt: now,
      },
      $setOnInsert: { _id: randomUUID(), profileId, createdAt: now },
    },
    { upsert: true },
  );
  return { created, updated, email: person.email, country: person.country };
}

async function purgeTestAccounts(db: ReturnType<MongoClient['db']>) {
  const accounts = await db
    .collection('dating_accounts')
    .find({ email: { $regex: /@hippiemates\.test$/i } })
    .toArray();
  const accountIds = accounts.map((row) => String(row._id));
  if (accountIds.length === 0) {
    return { deletedAccounts: 0, deletedProfiles: 0, emails: [] as string[] };
  }
  const profiles = await db
    .collection('dating_profiles')
    .find({ accountId: { $in: accountIds } })
    .toArray();
  const profileIds = profiles.map((row) => String(row._id));
  const matchRows = profileIds.length
    ? await db
        .collection('dating_matches')
        .find({
          $or: [{ profileLowId: { $in: profileIds } }, { profileHighId: { $in: profileIds } }],
        })
        .toArray()
    : [];
  const matchIds = matchRows.map((row) => String(row._id));
  const conversations = matchIds.length
    ? await db.collection('dating_conversations').find({ matchId: { $in: matchIds } }).toArray()
    : [];
  const conversationIds = conversations.map((row) => String(row._id));

  if (conversationIds.length) {
    await db.collection('dating_messages').deleteMany({ conversationId: { $in: conversationIds } });
  }
  if (matchIds.length) {
    await db.collection('dating_conversations').deleteMany({ matchId: { $in: matchIds } });
    await db.collection('dating_matches').deleteMany({ _id: { $in: matchIds } });
  }
  if (profileIds.length) {
    await db.collection('dating_likes').deleteMany({
      $or: [{ senderProfileId: { $in: profileIds } }, { receiverProfileId: { $in: profileIds } }],
    });
    await db.collection('dating_photos').deleteMany({ profileId: { $in: profileIds } });
    await db.collection('dating_preferences').deleteMany({ profileId: { $in: profileIds } });
    await db.collection('dating_notifications').deleteMany({ profileId: { $in: profileIds } });
    await db.collection('dating_blocks').deleteMany({
      $or: [{ blockerProfileId: { $in: profileIds } }, { blockedProfileId: { $in: profileIds } }],
    });
    await db.collection('dating_reports').deleteMany({
      $or: [{ reporterProfileId: { $in: profileIds } }, { reportedProfileId: { $in: profileIds } }],
    });
    await db.collection('dating_usage').deleteMany({ profileId: { $in: profileIds } });
    await db.collection('dating_saves').deleteMany({
      $or: [{ profileId: { $in: profileIds } }, { savedProfileId: { $in: profileIds } }],
    });
    await db.collection('dating_onboarding').deleteMany({
      $or: [{ accountId: { $in: accountIds } }, { profileId: { $in: profileIds } }],
    });
    await db.collection('dating_profiles').deleteMany({ _id: { $in: profileIds } });
  }
  await db.collection('dating_sessions').deleteMany({ accountId: { $in: accountIds } });
  await db.collection('dating_accounts').deleteMany({ _id: { $in: accountIds } });
  return {
    deletedAccounts: accountIds.length,
    deletedProfiles: profileIds.length,
    emails: accounts.map((row) => String(row.email)).sort(),
  };
}

async function main() {
  const uri = requireEnv('MONGODB_URI');
  const dbName = requireEnv('MONGODB_DB_NAME');
  if (dbName === 'ripskis_production') {
    throw new Error('Refusing to seed ripskis_production');
  }
  if (dbName !== 'ripskis_staging') {
    throw new Error('Seed is limited to ripskis_staging');
  }
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  const now = new Date();
  let created = 0;
  let updated = 0;

  try {
    const purged = await purgeTestAccounts(db);
    const extras: Array<
      SeedPerson & { email: string; password: string; photoKey: string }
    > = [
      {
        n: 0,
        email: 'usauser@hippiemates.test',
        password: 'passusa',
        photoKey: 'https://i.pravatar.cc/600?u=hippiemates-usauser',
        gender: 'MAN',
        interestedIn: 'WOMAN',
        displayName: 'Jordan Hale',
        age: 29,
        city: 'Denver',
        state: 'CO',
        country: 'United States',
        lat: 39.7392,
        lng: -104.9903,
        hobbies: ['Hiking', 'Music'],
        habit: 'Socially',
        vibe: 'NATURE_OUTDOORS',
        prompt: 'Red Rocks at dusk, then a slow walk through RiNo.',
      },
    ];

    for (const person of PEOPLE) {
      const result = await upsertSeedPerson(db, now, {
        ...person,
        email: `user${person.n}@hippiemates.test`,
        password: `pass${person.n}`,
        photoKey: `https://i.pravatar.cc/600?u=hippiemates-user${person.n}`,
      });
      created += result.created;
      updated += result.updated;
    }
    for (const person of extras) {
      const result = await upsertSeedPerson(db, now, person);
      created += result.created;
      updated += result.updated;
    }
    const remaining = await db
      .collection('dating_accounts')
      .find({ email: { $regex: /@hippiemates\.test$/i } })
      .project({ email: 1 })
      .toArray();
    const profiles = await db
      .collection('dating_profiles')
      .find({
        accountId: {
          $in: remaining.map((row) => String(row._id)),
        },
      })
      .project({ displayName: 1, city: 1, country: 1, gender: 1 })
      .toArray();
    console.log(
      JSON.stringify({
        ok: true,
        db: dbName,
        purged,
        created,
        updated,
        total: PEOPLE.length + extras.length,
        usa: 'usauser@hippiemates.test',
        remainingEmails: remaining.map((row) => String(row.email)).sort(),
        remainingProfiles: profiles.map((row) => ({
          displayName: row.displayName,
          city: row.city,
          country: row.country,
          gender: row.gender,
        })),
      }),
    );
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
