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
  { n: 1, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Arjun Mehta', age: 28, city: 'Mumbai', state: 'Maharashtra', country: 'India', lat: 19.076, lng: 72.8777, hobbies: ['Golf', 'Music'], habit: 'Weekends', vibe: 'SOCIAL_SESSIONS', prompt: 'Sunset fairways and a mellow playlist.' },
  { n: 2, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Leo Carter', age: 26, city: 'Austin', state: 'Texas', country: 'USA', lat: 30.2672, lng: -97.7431, hobbies: ['Tennis', 'Hiking'], habit: 'Socially', vibe: 'NATURE_OUTDOORS', prompt: 'Clay courts in the morning, trails after.' },
  { n: 3, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Rohan Kapoor', age: 31, city: 'Bengaluru', state: 'Karnataka', country: 'India', lat: 12.9716, lng: 77.5946, hobbies: ['Photography', 'Mountain Travel'], habit: 'Evenings', vibe: 'CREATIVITY', prompt: 'I chase ridgelines and golden hour.' },
  { n: 4, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Noah Bennett', age: 24, city: 'Denver', state: 'Colorado', country: 'USA', lat: 39.7392, lng: -104.9903, hobbies: ['Hiking', 'Beaches'], habit: 'Occasional', vibe: 'EXPLORING', prompt: 'Give me a trail map and a free Saturday.' },
  { n: 5, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Kabir Singh', age: 29, city: 'Delhi', state: 'Delhi', country: 'India', lat: 28.6139, lng: 77.209, hobbies: ['Music', 'Golf'], habit: 'Regularly', vibe: 'RELAXATION', prompt: 'Vinyl nights and a quiet 9 holes.' },
  { n: 6, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Mateo Alvarez', age: 27, city: 'San Diego', state: 'California', country: 'USA', lat: 32.7157, lng: -117.1611, hobbies: ['Beaches', 'Tennis'], habit: 'Weekends', vibe: 'SOCIAL_SESSIONS', prompt: 'Dawn patrol, then a mixed doubles match.' },
  { n: 7, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Vihaan Rao', age: 33, city: 'Goa', state: 'Goa', country: 'India', lat: 15.2993, lng: 74.124, hobbies: ['Beaches', 'Photography'], habit: 'Socially', vibe: 'NATURE_OUTDOORS', prompt: 'Film cameras, tide pools, no rush.' },
  { n: 8, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Ethan Brooks', age: 25, city: 'Portland', state: 'Oregon', country: 'USA', lat: 45.5152, lng: -122.6784, hobbies: ['Music', 'Hiking'], habit: 'Evenings', vibe: 'CREATIVITY', prompt: 'Open mics and mossy forest loops.' },
  { n: 9, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Ishaan Verma', age: 30, city: 'Pune', state: 'Maharashtra', country: 'India', lat: 18.5204, lng: 73.8567, hobbies: ['Tennis', 'Mountain Travel'], habit: 'Occasional', vibe: 'EXPLORING', prompt: 'Weekend ghats and a decent backhand.' },
  { n: 10, gender: 'MAN', interestedIn: 'WOMAN', displayName: 'Caleb Nguyen', age: 32, city: 'Seattle', state: 'Washington', country: 'USA', lat: 47.6062, lng: -122.3321, hobbies: ['Photography', 'Golf'], habit: 'Medical Only', vibe: 'RELAXATION', prompt: 'Fog, fairways, and a slow morning.' },
  { n: 11, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Ananya Iyer', age: 27, city: 'Chennai', state: 'Tamil Nadu', country: 'India', lat: 13.0827, lng: 80.2707, hobbies: ['Music', 'Beaches'], habit: 'Weekends', vibe: 'SOCIAL_SESSIONS', prompt: 'Marina walks and a shared aux cord.' },
  { n: 12, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Maya Thompson', age: 25, city: 'Brooklyn', state: 'New York', country: 'USA', lat: 40.6782, lng: -73.9442, hobbies: ['Photography', 'Music'], habit: 'Socially', vibe: 'CREATIVITY', prompt: 'Street portraits and tiny venue shows.' },
  { n: 13, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Diya Sharma', age: 29, city: 'Jaipur', state: 'Rajasthan', country: 'India', lat: 26.9124, lng: 75.7873, hobbies: ['Hiking', 'Photography'], habit: 'Evenings', vibe: 'NATURE_OUTDOORS', prompt: 'Fort trails at sunrise with a camera.' },
  { n: 14, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Sofia Ramirez', age: 26, city: 'Los Angeles', state: 'California', country: 'USA', lat: 34.0522, lng: -118.2437, hobbies: ['Tennis', 'Beaches'], habit: 'Occasional', vibe: 'EXPLORING', prompt: 'Canyon courts and late ocean air.' },
  { n: 15, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Meera Nair', age: 31, city: 'Kochi', state: 'Kerala', country: 'India', lat: 9.9312, lng: 76.2673, hobbies: ['Beaches', 'Mountain Travel'], habit: 'Regularly', vibe: 'RELAXATION', prompt: 'Backwaters one week, hills the next.' },
  { n: 16, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Harper Quinn', age: 23, city: 'Boulder', state: 'Colorado', country: 'USA', lat: 40.015, lng: -105.2705, hobbies: ['Hiking', 'Golf'], habit: 'Weekends', vibe: 'NATURE_OUTDOORS', prompt: 'Flatirons first, then a twilight nine.' },
  { n: 17, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Zara Khan', age: 28, city: 'Hyderabad', state: 'Telangana', country: 'India', lat: 17.385, lng: 78.4867, hobbies: ['Music', 'Tennis'], habit: 'Socially', vibe: 'SOCIAL_SESSIONS', prompt: 'Indie sets and a competitive rally.' },
  { n: 18, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Chloe Adams', age: 34, city: 'Chicago', state: 'Illinois', country: 'USA', lat: 41.8781, lng: -87.6298, hobbies: ['Golf', 'Photography'], habit: 'Evenings', vibe: 'CREATIVITY', prompt: 'Lakefront light and a patient caddie.' },
  { n: 19, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Riya Desai', age: 24, city: 'Ahmedabad', state: 'Gujarat', country: 'India', lat: 23.0225, lng: 72.5714, hobbies: ['Mountain Travel', 'Music'], habit: 'Occasional', vibe: 'EXPLORING', prompt: 'Road playlists and high camps.' },
  { n: 20, gender: 'WOMAN', interestedIn: 'MAN', displayName: 'Elena Rossi', age: 30, city: 'Miami', state: 'Florida', country: 'USA', lat: 25.7617, lng: -80.1918, hobbies: ['Beaches', 'Tennis'], habit: 'Weekends', vibe: 'RELAXATION', prompt: 'Salt air, baseline rallies, no agenda.' },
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
        state: 'Colorado',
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
    console.log(
      JSON.stringify({
        ok: true,
        db: dbName,
        created,
        updated,
        total: PEOPLE.length + extras.length,
        usa: 'usauser@hippiemates.test',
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
