import type { Airport, Gauge } from '../../helper/parse';
import { get } from './http';
import { fmtTime, MINUTE } from './time';

export type { Airport, Gauge };
export interface Report { lat: number; lon: number; raining: boolean; time: number }
export interface Evidence { gauges: Gauge[]; airports: Airport[]; reports: Report[] }

/** What was found around one spot. Distances are in km. */
export interface NearbyEvidence {
  gauges: (Gauge & { km: number })[];
  airport: (Airport & { km: number }) | null;
  reports: (Report & { km: number })[];
}

/** Address of the helper service. Without it the site works from radar and forecasts alone. */
export const HELPER: string = (import.meta.env?.VITE_HELPER_URL ?? '').replace(/\/$/, '');

export const GAUGE_MAX_AGE = 75 * MINUTE;
const AIRPORT_MAX_AGE = 75 * MINUTE;
const REPORT_MAX_AGE = 30 * MINUTE;
export const GAUGE_KM = 10;
const AIRPORT_KM = 10;
const REPORT_KM = 3;
/** Smallest hourly total treated as rain. Many gauges only count in steps of 0.5 mm. */
export const GAUGE_WET_MM = 0.5;

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(x));
}

const fresh = (time: number, now: number, maxAge: number) => time <= now + 5 * MINUTE && now - time <= maxAge;

export const freshGauges = (evidence: Evidence, now: number) => evidence.gauges.filter((g) => fresh(g.time, now, GAUGE_MAX_AGE));

export interface GroundPoint { lat: number; lon: number; wet: boolean; label: string }

/** Everything current enough to draw on the map, whatever its source. */
export function groundPoints(evidence: Evidence, now: number): GroundPoint[] {
  const at = ({ lat, lon }: { lat: number; lon: number }) => ({ lat, lon });
  return [
    ...freshGauges(evidence, now).map((g) => ({ ...at(g), wet: g.mm >= GAUGE_WET_MM, label: `Rain gauge at ${g.name}: ${g.mm ? `${g.mm} mm` : 'no rain'} in the hour to ${fmtTime(g.time)}` })),
    ...evidence.airports.filter((a) => fresh(a.time, now, AIRPORT_MAX_AGE)).map((a) => ({ ...at(a), wet: a.raining, label: `${a.name}: ${a.raining ? 'rain' : 'no rain'} at ${fmtTime(a.time)}` })),
    ...evidence.reports.filter((r) => fresh(r.time, now, REPORT_MAX_AGE)).map((r) => ({ ...at(r), wet: r.raining, label: `A visitor said ${r.raining ? 'it was raining' : 'it was dry'} at ${fmtTime(r.time)} (not verified)` })),
  ];
}

export function around(evidence: Evidence, lat: number, lon: number, now: number): NearbyEvidence {
  const near = <T extends { lat: number; lon: number; time: number }>(items: T[], km: number, age: number) =>
    items.filter((i) => fresh(i.time, now, age)).map((i) => ({ ...i, km: distanceKm(lat, lon, i.lat, i.lon) })).filter((i) => i.km <= km).sort((a, b) => a.km - b.km);
  return {
    gauges: near(evidence.gauges, GAUGE_KM, GAUGE_MAX_AGE).slice(0, 2),
    airport: near(evidence.airports, AIRPORT_KM, AIRPORT_MAX_AGE)[0] ?? null,
    reports: near(evidence.reports, REPORT_KM, REPORT_MAX_AGE),
  };
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? value : []);

export async function fetchEvidence(reload = false): Promise<Evidence> {
  const data = await (await get(`${HELPER}/data${reload ? `?t=${Date.now()}` : ''}`)).json();
  return { gauges: list(data.gauges), airports: list(data.airports), reports: list(data.reports) };
}

export async function sendReport(lat: number, lon: number, raining: boolean): Promise<'saved' | 'too-soon'> {
  const response = await fetch(`${HELPER}/reports`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({ lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100, raining }),
  });
  if (response.status === 429) return 'too-soon';
  if (!response.ok) throw new Error(`Report returned ${response.status}`);
  return 'saved';
}
