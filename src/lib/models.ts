import { get } from './http';
import { HOUR } from './time';

/** Independent global models that Open-Meteo serves for Malaysia. */
export const MODELS = [
  'ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'jma_seamless',
  'ukmo_seamless', 'meteofrance_seamless', 'gem_seamless', 'cma_grapes_global',
] as const;

/**
 * A model counts as "showing rain" at 0.5 mm or more in the hour. Global models
 * smear drizzle over large grid cells, so a lower bar marks almost every
 * tropical hour as wet. This is a judgement call, not a calibrated threshold.
 */
export const WET_MM = 0.5;

export interface HourAgreement { start: number; end: number; wet: number; total: number }

interface ForecastResponse { hourly?: { time?: number[] } & Record<string, (number | null)[] | undefined> }

/**
 * Hourly precipitation is the sum of the PRECEDING hour, so the value stamped
 * 15:00 covers 14:00–15:00. Hours that have already ended are dropped.
 */
export function parseAgreement(data: ForecastResponse, now: number, hours = 8): HourAgreement[] {
  const times = data.hourly?.time;
  if (!Array.isArray(times)) throw new Error('Forecast has no hourly data');
  const out: HourAgreement[] = [];
  times.forEach((seconds, i) => {
    const end = seconds * 1000;
    if (end <= now || out.length >= hours) return;
    let wet = 0;
    let total = 0;
    for (const model of MODELS) {
      const mm = data.hourly?.[`precipitation_${model}`]?.[i];
      if (typeof mm !== 'number') continue; // missing is not dry
      total++;
      if (mm >= WET_MM) wet++;
    }
    if (total) out.push({ start: end - HOUR, end, wet, total });
  });
  if (!out.length) throw new Error('Forecast has no upcoming hours');
  return out;
}

export async function fetchAgreement(lat: number, lon: number, signal?: AbortSignal): Promise<HourAgreement[]> {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4), hourly: 'precipitation',
    forecast_hours: '10', timeformat: 'unixtime', timezone: 'Asia/Kuala_Lumpur', models: MODELS.join(','),
  });
  const response = await get(`https://api.open-meteo.com/v1/forecast?${params}`, signal);
  return parseAgreement(await response.json(), Date.now());
}
