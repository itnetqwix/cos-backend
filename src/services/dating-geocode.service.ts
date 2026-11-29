import { env } from '../config/env.js';
import { AppError } from '../utils/response.js';

export interface PlaceSuggestion {
  id: string;
  label: string;
  city: string;
  state: string;
  country: string;
  countryCode: string;
  /** Rounded to 2 decimals (about 1 km) before it leaves the server. */
  latitude: number;
  longitude: number;
}

type NominatimAddress = Record<string, string | undefined>;
type NominatimResult = {
  place_id?: number | string;
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
  address?: NominatimAddress;
};

const CACHE_LIMIT = 200;
const MIN_INTERVAL_MS = 1100;
const cache = new Map<string, PlaceSuggestion[]>();
let lastRequestAt = 0;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function toPlaceSuggestion(row: NominatimResult): PlaceSuggestion | null {
  const address = row.address ?? {};
  const city =
    address.city ??
    address.town ??
    address.village ??
    address.hamlet ??
    address.municipality ??
    address.suburb ??
    address.county ??
    row.name;
  const country = address.country;
  const latitude = Number(row.lat);
  const longitude = Number(row.lon);
  if (!city || !country || !Number.isFinite(latitude) || !Number.isFinite(longitude))
    return null;
  const state =
    address.state ??
    address.region ??
    address.province ??
    address.state_district ??
    address.county ??
    '';
  return {
    id: String(row.place_id ?? `${latitude},${longitude}`),
    label: [city, state, country]
      .filter((part, index, all) => part && all.indexOf(part) === index)
      .join(', '),
    city,
    state,
    country,
    countryCode: (address.country_code ?? '').toUpperCase(),
    latitude: round(latitude),
    longitude: round(longitude),
  };
}

async function request(path: string, params: Record<string, string>): Promise<unknown> {
  const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
  const url = new URL(path, env.DATING_GEOCODER_URL.replace(/\/+$/, '') + '/');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': env.DATING_GEOCODER_USER_AGENT, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch {
    throw new AppError(
      'Address search is unavailable right now. Try again in a moment.',
      503,
    );
  }
}

function remember(key: string, value: PlaceSuggestion[]): PlaceSuggestion[] {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(key, value);
  return value;
}

function unique(rows: PlaceSuggestion[]): PlaceSuggestion[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = row.label.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export class DatingGeocodeService {
  static async search(query: string): Promise<PlaceSuggestion[]> {
    const key = `q:${query.trim().toLowerCase()}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const rows = await request('search', {
      q: query.trim(),
      format: 'jsonv2',
      addressdetails: '1',
      limit: '8',
    });
    const places = Array.isArray(rows)
      ? (rows as NominatimResult[])
          .map(toPlaceSuggestion)
          .filter((row): row is PlaceSuggestion => !!row)
      : [];
    return remember(key, unique(places).slice(0, 6));
  }

  static async reverse(
    latitude: number,
    longitude: number,
  ): Promise<PlaceSuggestion | null> {
    const key = `r:${round(latitude)},${round(longitude)}`;
    const cached = cache.get(key);
    if (cached) return cached[0] ?? null;
    const row = await request('reverse', {
      lat: String(round(latitude)),
      lon: String(round(longitude)),
      format: 'jsonv2',
      zoom: '10',
      addressdetails: '1',
    });
    const place =
      row && typeof row === 'object' ? toPlaceSuggestion(row as NominatimResult) : null;
    remember(key, place ? [place] : []);
    return place;
  }
}
