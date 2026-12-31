import { get } from './http';
import { T } from './text';

export interface Place { name: string; lat: number; lon: number; state: string | null }
export interface Result extends Place { context: string }

export const DEFAULT_PLACE: Place = { name: 'Kuala Lumpur', lat: 3.139, lon: 101.6869, state: 'Kuala Lumpur' };

/** Rough box for the map. It also contains Singapore and parts of Indonesia, so it never decides what is Malaysian. */
export const BOUNDS = { south: 0.75, west: 99.45, north: 7.55, east: 119.75 };
export const inBounds = (lat: number, lon: number) =>
  lat >= BOUNDS.south && lat <= BOUNDS.north && lon >= BOUNDS.west && lon <= BOUNDS.east;

/** ISO 3166-2:MY codes, because map data and forecasts spell states differently. */
const STATES: Record<string, string> = {
  'MY-01': 'Johor', 'MY-02': 'Kedah', 'MY-03': 'Kelantan', 'MY-04': 'Melaka', 'MY-05': 'Negeri Sembilan',
  'MY-06': 'Pahang', 'MY-07': 'Penang', 'MY-08': 'Perak', 'MY-09': 'Perlis', 'MY-10': 'Selangor',
  'MY-11': 'Terengganu', 'MY-12': 'Sabah', 'MY-13': 'Sarawak', 'MY-14': 'Kuala Lumpur', 'MY-15': 'Labuan', 'MY-16': 'Putrajaya',
};
export const STATE_NAMES = Object.values(STATES);
const ALIASES: Record<string, string> = { malacca: 'Melaka', 'pulau pinang': 'Penang' };

export function canonicalState(value: string | null | undefined): string | null {
  if (!value) return null;
  const low = value.toLowerCase();
  return ALIASES[low] ?? Object.values(STATES).find((s) => low.includes(s.toLowerCase())) ?? null;
}

interface OsmPlace { lat: string; lon: string; name?: string; display_name?: string; address?: Record<string, string> }

function fromOsm(item: OsmPlace): Result {
  const a = item.address ?? {};
  const first = item.name || a.suburb || a.neighbourhood || a.village || a.town || a.city || a.county || item.display_name?.split(',')[0] || 'Dropped pin';
  const context = (item.display_name ?? '').split(', ').filter((p) => p !== first && p !== 'Malaysia').slice(0, 3).join(', ');
  return { name: first, lat: Number(item.lat), lon: Number(item.lon), state: STATES[a['ISO3166-2-lvl4'] ?? ''] ?? canonicalState(a.state), context };
}

/** OpenStreetMap search. Runs only when someone submits a search, as its usage policy requires. */
async function searchOsm(query: string): Promise<Result[]> {
  const params = new URLSearchParams({ q: query, countrycodes: 'my', format: 'jsonv2', limit: '6', addressdetails: '1', 'accept-language': T.code === 'ms' ? 'ms,en' : 'en' });
  const items: OsmPlace[] = await (await get(`https://nominatim.openstreetmap.org/search?${params}`)).json();
  return items.map(fromOsm);
}

async function searchTowns(query: string): Promise<Result[]> {
  const params = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json', countryCode: 'MY' });
  const data = await (await get(`https://geocoding-api.open-meteo.com/v1/search?${params}`)).json();
  return (data.results ?? []).map((r: { name: string; latitude: number; longitude: number; admin1?: string; admin2?: string }) => ({
    name: r.name, lat: r.latitude, lon: r.longitude, state: canonicalState(r.admin1),
    context: [...new Set([r.admin2, r.admin1])].filter((v) => v && v !== r.name).join(', '),
  }));
}

/** Towns come from Open-Meteo. Postcodes, and anything it doesn't know such as venues, come from OpenStreetMap. */
export async function search(query: string): Promise<Result[]> {
  const q = query.trim();
  if (/^\d{5}$/.test(q)) return searchOsm(q);
  const towns = await searchTowns(q).catch(() => []);
  return towns.length ? towns : searchOsm(q);
}

/** Names a point on the map. Returns 'abroad' for spots outside Malaysia. */
export async function describe(lat: number, lon: number, signal?: AbortSignal): Promise<{ name: string; state: string | null } | 'abroad'> {
  const params = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), format: 'jsonv2', zoom: '14', 'accept-language': T.code === 'ms' ? 'ms,en' : 'en' });
  const item = await (await get(`https://nominatim.openstreetmap.org/reverse?${params}`, signal)).json();
  if (item.error) return { name: 'Dropped pin', state: null }; // open sea
  if (item.address?.country_code !== 'my') return 'abroad';
  const { name, state } = fromOsm(item);
  return { name, state };
}

export function placeFromUrl(query: string): Place | null {
  const p = new URLSearchParams(query);
  if (!p.get('lat') || !p.get('lon')) return null;
  const lat = Number(p.get('lat'));
  const lon = Number(p.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !inBounds(lat, lon)) return null;
  return { lat, lon, name: p.get('place')?.slice(0, 80) || 'Dropped pin', state: canonicalState(p.get('state')) };
}

export function placeToUrl(place: Place): string {
  const p = new URLSearchParams({ place: place.name, lat: place.lat.toFixed(4), lon: place.lon.toFixed(4) });
  if (place.state) p.set('state', place.state);
  return `?${p}`;
}

const KEY = 'rainscope:recent';

export function recentPlaces(): Place[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((p) => typeof p?.name === 'string' && inBounds(p.lat, p.lon)).slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function rememberPlace(place: Place): void {
  try {
    const rest = recentPlaces().filter((p) => p.name !== place.name);
    localStorage.setItem(KEY, JSON.stringify([place, ...rest].slice(0, 5)));
  } catch { /* storage is optional */ }
}
