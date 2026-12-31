import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAgreement, type HourAgreement } from '../../src/lib/models';
import { canonicalState, placeFromUrl, placeToUrl } from '../../src/lib/places';
import { decodeTile, levelOf, nearestRain, overheadLevel, project, type Level, type RadarReading } from '../../src/lib/radar';
import { fmtRange, fmtTime, fmtWhen, parseMyt } from '../../src/lib/time';
import { decide } from '../../src/lib/verdict';
import { namesState, parseWarnings } from '../../src/lib/warnings';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
const at = (iso: string) => Date.parse(`${iso}+08:00`);

describe('time', () => {
  it('reads Malaysian timestamps whatever the machine timezone', () => {
    expect(parseMyt('2026-12-30T21:00:00')).toBe(Date.UTC(2026, 11, 30, 13));
    expect(fmtTime(at('2026-12-30T15:10:00'))).toBe('3:10 pm');
    expect(fmtRange(at('2026-12-30T15:00:00'), at('2026-12-30T16:00:00'))).toBe('3–4 pm');
    expect(fmtRange(at('2026-12-30T11:00:00'), at('2026-12-30T12:00:00'))).toBe('11 am–noon');
    expect(fmtRange(at('2026-12-30T23:00:00'), at('2026-12-31T00:00:00'))).toBe('11 pm–midnight');
    expect(fmtWhen(at('2026-12-31T00:00:00'), at('2026-12-30T23:00:00'))).toBe('midnight tonight');
    expect(fmtWhen(at('2027-01-01T09:00:00'), at('2026-12-30T23:00:00'))).toBe('9 am, 1 Jan');
  });
});

describe('models', () => {
  const s = (iso: string) => at(iso) / 1000;
  it('treats a value as the hour before its timestamp and skips finished hours', () => {
    const data = { hourly: { time: [s('2026-12-30T23:00:00'), s('2026-12-31T00:00:00'), s('2026-12-31T01:00:00')], precipitation_icon_seamless: [9, 0.9, 0], precipitation_gfs_seamless: [9, 0, null] } };
    expect(parseAgreement(data as never, at('2026-12-30T23:09:00'))).toEqual([
      { start: at('2026-12-30T23:00:00'), end: at('2026-12-31T00:00:00'), wet: 1, total: 2 },
      { start: at('2026-12-31T00:00:00'), end: at('2026-12-31T01:00:00'), wet: 0, total: 1 },
    ]);
  });
  it('parses a real response across midnight', () => {
    const data = JSON.parse(fixture('models.json').toString());
    const hours = parseAgreement(data, data.hourly.time[0] * 1000 + 60_000);
    expect(hours).toHaveLength(8);
    expect(hours.every((h) => h.total === 8)).toBe(true);
  });
  it('fails instead of pretending when nothing is left', () => {
    expect(() => parseAgreement({ hourly: { time: [1] } } as never, Date.now())).toThrow();
  });
});

describe('radar', () => {
  it('agrees with every colour in RainViewer’s published table', () => {
    const rows = fixture('rainviewer-colors.csv').toString().trim().split('\n').slice(1, 129).map((r) => r.split(','));
    for (const row of rows) {
      const dbz = Number(row[0]);
      if (dbz < -9 || dbz > 74) continue;
      const [r, g, b, a] = [1, 3, 5, 7].map((i) => parseInt(row[3]!.slice(i, i + 2), 16));
      const want = dbz < 15 ? 1 : dbz < 30 ? 2 : dbz < 45 ? 3 : 4;
      expect(levelOf(r!, g!, b!, a!), `${dbz} dBZ ${row[3]}`).toBe(want);
    }
    expect(levelOf(0, 0, 0, 0)).toBe(0);
  });
  it('decodes a real tile and finds KL inside it', () => {
    const tile = decodeTile(fixture('radar-7-100-62.png'));
    expect(tile.data).toHaveLength(256 * 256 * 4);
    expect(project(3.139, 101.6869)).toEqual({ x: 100 * 256 + 39, y: 62 * 256 + 226 });
  });
  it('sees the coverage mask', () => {
    const tile = decodeTile(fixture('coverage-7-101-62.png'));
    const alphas = new Set(Array.from({ length: 65536 }, (_, i) => tile.data[i * 4 + 3]));
    expect(alphas).toEqual(new Set([0, 255]));
  });
  const grid = (cells: Record<string, Level>) => (x: number, y: number): Level => cells[`${x},${y}`] ?? 0;
  it('finds the nearest rain and its direction', () => {
    expect(nearestRain(grid({ '-10,0': 3, '-11,0': 3, '0,20': 4, '1,20': 4 }), 0, 0, 1)).toEqual({ km: 10, direction: 'west', level: 3 });
    expect(nearestRain(grid({ '0,-8': 2, '1,-8': 2 }), 0, 0, 1)?.direction).toBe('north');
    expect(nearestRain(grid({}), 0, 0, 1)).toBeNull();
  });
  it('ignores single-pixel clutter', () => {
    expect(nearestRain(grid({ '5,5': 4 }), 0, 0, 1)).toBeNull();
    expect(overheadLevel(grid({ '0,0': 4 }), 0, 0)).toBe(1);
    expect(overheadLevel(grid({ '0,0': 4, '1,0': 2 }), 0, 0)).toBe(4);
  });
});

describe('verdict', () => {
  const now = at('2026-12-30T14:05:00');
  const hours = (...wet: number[]): HourAgreement[] => wet.map((w, i) => ({ start: at('2026-12-30T14:00:00') + i * 3.6e6, end: at('2026-12-30T15:00:00') + i * 3.6e6, wet: w, total: 8 }));
  const radar = (over: Partial<Extract<RadarReading, { status: 'ok' }>> = {}): RadarReading => ({ status: 'ok', time: at('2026-12-30T14:00:00'), overhead: 0, nearby: null, partial: false, history: [], ...over });

  it.each([
    ['clear', radar(), hours(0, 0, 1, 0), 'dry', 'Dry now, likely until 6 pm'],
    ['raining', radar({ overhead: 3 }), hours(6, 2, 0, 0), 'rain', 'Radar shows rain here'],
    ['raining though models are dry', radar({ overhead: 2 }), hours(0, 0, 0, 0), 'rain', 'Radar shows rain here'],
    ['faint echo only', radar({ overhead: 1 }), hours(0, 0, 0, 0), 'dry', 'Dry now, likely until 6 pm'],
    ['rain later', radar(), hours(0, 1, 6, 8), 'later', 'Dry now, rain likely 4–5 pm'],
    ['rain this hour', radar(), hours(7, 0, 0, 0), 'later', 'Dry now, rain likely soon'],
    ['models split', radar(), hours(0, 3, 4, 0), 'unsure', 'Dry now, might rain 4–5 pm'],
    ['rain nearby', radar({ nearby: { km: 6, direction: 'west', level: 3 } }), hours(0, 0, 0, 0), 'unsure', 'Dry here, but rain is 6 km away'],
    ['storm within an hour’s travel', radar({ nearby: { km: 19, direction: 'north-east', level: 4 } }), hours(0, 0, 0, 0), 'unsure', 'Dry here, but rain is 19 km away'],
    ['rain far off', radar({ nearby: { km: 30, direction: 'west', level: 3 } }), hours(0, 0, 0, 0), 'dry', 'Dry now, likely until 6 pm'],
    ['no forecast', radar(), null, 'unsure', 'Dry here now'],
    ['no coverage', { status: 'no-coverage' } as const, hours(0, 0, 0, 0), 'dry', 'Probably dry until 6 pm'],
    ['stale radar', { status: 'stale', time: 0 } as const, hours(0, 8, 0, 0), 'later', 'Rain likely 3–4 pm'],
    ['nothing works', { status: 'error' } as const, null, 'unknown', 'Can’t tell right now'],
  ])('%s', (_name, r, h, tone, headline) => {
    expect(decide(r, h, now)).toMatchObject({ tone, headline });
  });
  it('lets a witness confirm, question or add to the radar', () => {
    const by = (raining: number, dry: number, age = 0) => ({ gauges: [], airport: null, reports: Array.from({ length: raining + dry }, (_, i) => ({ lat: 3, lon: 101, km: 1, raining: i < raining, time: now - age * 60_000 })) });
    const wet = radar({ overhead: 3 });
    expect(decide(wet, hours(0, 0, 0, 0), now, by(1, 0)).headline).toBe('It’s raining here now');
    expect(decide(wet, hours(0, 0, 0, 0), now, by(0, 2))).toMatchObject({ tone: 'unsure', headline: 'Radar shows rain, but it may be dry' });
    expect(decide(wet, hours(0, 0, 0, 0), now, by(1, 1)).headline).toBe('Radar shows rain here');
    expect(decide(radar(), hours(0, 0, 0, 0), now, by(1, 0))).toMatchObject({ tone: 'unsure', headline: 'Rain reported near here' });
    expect(decide(radar(), hours(0, 0, 0, 0), now, by(0, 1)).headline).toBe('Dry now, likely until 6 pm');
    // Older than the radar picture by more than 15 minutes.
    expect(decide(wet, hours(0, 0, 0, 0), now, by(0, 2, 25)).headline).toBe('Radar shows rain here');
    // The forecast still counts.
    expect(decide(radar(), hours(0, 7, 0, 0), now, by(1, 0))).toMatchObject({ tone: 'rain', headline: 'Rain reported near here' });
    expect(decide(radar(), hours(0, 7, 0, 0), now, by(1, 0)).detail).toContain('7 of 8 forecast models show rain 3–4 pm');
  });
  it('trusts an airport only when it is close, recent and raining', () => {
    const airport = (km: number, raining: boolean, age = 5) => ({ gauges: [], reports: [], airport: { name: 'Subang airport', lat: 3, lon: 101, km, raining, time: now - age * 60_000 } });
    const wet = radar({ overhead: 3 });
    expect(decide(wet, hours(0, 0, 0, 0), now, airport(4, true)).headline).toBe('It’s raining here now');
    expect(decide(wet, hours(0, 0, 0, 0), now, airport(8, true)).headline).toBe('Radar shows rain here');
    expect(decide(wet, hours(0, 0, 0, 0), now, airport(4, true, 60)).headline).toBe('Radar shows rain here');
    expect(decide(wet, hours(0, 0, 0, 0), now, airport(1, false)).headline).toBe('Radar shows rain here');
  });
  it('admits when radar misses part of the area', () => {
    expect(decide(radar({ partial: true }), hours(0, 0, 0, 0), now).detail).toContain('doesn’t cover the whole area');
  });
  it('never claims dry weather now without radar', () => {
    for (const r of [{ status: 'error' }, { status: 'no-coverage' }, { status: 'stale', time: 0 }] as RadarReading[])
      expect(decide(r, hours(0, 0, 0, 0), now).headline).not.toMatch(/now/);
  });
});

describe('warnings', () => {
  const raw = JSON.parse(fixture('warnings.json').toString());
  const live = parseWarnings(raw, at('2026-12-30T23:10:00'));
  it('drops expired entries and "No Advisory"', () => {
    expect(live.some((w) => /^No/.test(w.title))).toBe(false);
    expect(parseWarnings(raw, at('2026-12-31T02:00:00'))).toEqual([]);
  });
  it('keeps the latest end time when a notice is repeated', () => {
    const sea = live.filter((w) => w.kind === 'sea');
    expect(sea).toHaveLength(1);
    expect(sea[0]!.until).toBe(at('2026-12-31T01:00:00'));
  });
  it('treats a notice covering both states and waters as a land warning', () => {
    const both = parseWarnings([{ warning_issue: { title_en: 'Thunderstorms Warning' }, valid_to: '2026-12-31T00:00:00', text_en: 'Expected over the states of Perak and over the waters of Penang' }], at('2026-12-30T23:00:00'));
    expect(namesState(both[0]!, 'Perak')).toBe(true);
  });
  it('does not mistake a state’s waters for the state', () => {
    const named = live.filter((w) => namesState(w, 'Selangor'));
    expect(named.map((w) => w.title)).toEqual(['Thunderstorms Warning']);
    expect(live.filter((w) => namesState(w, 'Penang'))).toEqual([]);
    expect(live.filter((w) => namesState(w, 'Kuala Lumpur'))).toHaveLength(1);
  });
});

describe('places', () => {
  it('round-trips a shared link and rejects junk', () => {
    const p = { name: 'Bukit Jalil', lat: 3.0533, lon: 101.6803, state: 'Kuala Lumpur' };
    expect(placeFromUrl(placeToUrl(p))).toEqual(p);
    expect(placeFromUrl('?lat=51&lon=0')).toBeNull();
    expect(placeFromUrl('')).toBeNull();
    expect(canonicalState('Pulau Pinang')).toBe('Penang');
  });
});
