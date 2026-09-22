import type { City } from './engine';
import { kvGetJson, kvSetJson } from './services/db';

export const EXTRA_CITIES_KEY = '@mausam/extra_cities';

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

let lastSearched = '';
let lastSearchAt = 0;

async function searchOpenMeteo(q: string): Promise<City | null> {
  const name = q.trim();
  if (!name) return null;
  const url =
    'https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&format=json&name=' +
    encodeURIComponent(name);
  const res = await fetch(url);
  if (!res.ok) return null;
  const body: { results?: Array<{ name?: string; latitude?: number; longitude?: number; country_code?: string; admin1?: string; admin2?: string }> } =
    await res.json();
  const results = body.results;
  if (!results || !results.length) return null;
  const hit = results.find((r) => (r.country_code || '').toUpperCase() === 'IN') ?? results[0];
  if (typeof hit.latitude !== 'number' || typeof hit.longitude !== 'number' || !hit.name) return null;
  const { sunrise, sunset } = computeSunTimes(hit.latitude, hit.longitude, new Date());
  const state = hit.admin1 || hit.admin2 || '';
  const display = hit.name.trim();
  return {
    key: slugify(display),
    name: display,
    nameHi: display,
    state,
    coastal: false,
    farm: false,
    lat: hit.latitude,
    lon: hit.longitude,
    defaultScenario: 'clear',
    sunrise,
    sunset,
  };
}

/** Look up any city (curated list first, then live geocoding). */
export async function resolveCity(raw: string): Promise<City | null> {
  const name = (raw || '').trim();
  if (!name) return null;
  const now = Date.now();
  if (lastSearched !== name || now - lastSearchAt > 120000) {
    lastSearched = name;
    lastSearchAt = now;
  } else {
    return null;
  }
  try {
    return await searchOpenMeteo(name);
  } catch {
    return null;
  }
}

/** Best-effort reverse geocode for GPS position far from any curated city. */
export async function resolveReverseCity(lat: number, lon: number): Promise<City | null> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=en`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'MausamDemo/2.0' } });
    if (!res.ok) return null;
    const body: { name?: string; display_name?: string; address?: { city?: string; town?: string; village?: string; state?: string; country?: string } } =
      await res.json();
    const address = body.address || {};
    const name = address.city || address.town || address.village || body.name;
    if (!name) return null;
    const { sunrise, sunset } = computeSunTimes(lat, lon, new Date());
    const state = (address.state || '').replace(' India', '');
    const display = name.trim();
    return {
      key: slugify(display),
      name: display,
      nameHi: display,
      state,
      coastal: false,
      farm: false,
      lat,
      lon,
      defaultScenario: 'clear',
      sunrise,
      sunset,
    };
  } catch {
    return null;
  }
}

export function slugify(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '') || 'city';
}

/** Approximate solar sunrise/sunset (NOAA), returned in IST (UTC+5:30). */
export function computeSunTimes(lat: number, lon: number, date: Date): { sunrise: string; sunset: string } {
  const fallback: { sunrise: string; sunset: string } = { sunrise: '06:30', sunset: '18:30' };
  const rad = Math.PI / 180;
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const n = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - start) / 86400000);
  const lngHour = lon / 15;
  const ist = 5.5;
  const compute = (hours: number): string => {
    const t = n + (hours - lngHour) / 24;
    const M = (0.9856 * t - 3.289) * rad;
    const L = ((282.634 + M / rad + 1.916 * Math.sin(M) + 0.020 * Math.sin(2 * M)) % 360 + 360) % 360;
    let RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad;
    RA = (RA + (Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90)) / 15;
    const sinDec = 0.39782 * Math.sin(L * rad);
    const cosDec = Math.cos(Math.asin(sinDec));
    const cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
    if (cosH > 1) return ''; // polar night
    if (cosH < -1) return ''; // midnight sun
    const H = (360 - Math.acos(cosH) / rad) / 15;
    let local = H + RA - 0.06571 * t - 6.622;
    let ut = local - lngHour + ist;
    if (ut < 0) ut += 24;
    if (ut >= 24) ut -= 24;
    const h = Math.floor(ut);
    return `${pad(h)}:${pad(Math.round((ut - h) * 60) % 60)}`;
  };
  const sunrise = compute(6);
  const sunset = compute(18);
  return {
    sunrise: sunrise || fallback.sunrise,
    sunset: sunset || fallback.sunset,
  };
}

/** Hydrate runtime cities from persistent storage (call before building a homepage). */
export async function loadRuntimeCities(): Promise<void> {
  try {
    const stored = await kvGetJson<City[]>(EXTRA_CITIES_KEY);
    if (Array.isArray(stored)) {
      const { registerCities } = await import('./engine');
      registerCities(stored);
    }
  } catch { /* ignore */ }
}

/** Persist a runtime city so it also works on the next launch / in background. */
export async function saveRuntimeCity(city: City): Promise<void> {
  try {
    const stored = (await kvGetJson<City[]>(EXTRA_CITIES_KEY)) ?? [];
    const next = stored.filter((c) => c.key !== city.key);
    next.push(city);
    await kvSetJson(EXTRA_CITIES_KEY, next);
  } catch { /* ignore */ }
}