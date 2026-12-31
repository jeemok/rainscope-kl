import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NearbyEvidence } from '../../src/lib/evidence';
import type { HourAgreement } from '../../src/lib/models';
import type { RadarReading } from '../../src/lib/radar';
import { useLanguage } from '../../src/lib/text';
import { fmtHour, fmtRange, fmtTime, fmtWhen } from '../../src/lib/time';
import { decide } from '../../src/lib/verdict';
import { namesState, parseWarnings } from '../../src/lib/warnings';

const at = (s: string) => Date.parse(`${s}+08:00`);
const now = at('2026-12-30T14:05:00');
const hours = (...wet: number[]): HourAgreement[] => wet.map((w, i) => ({ start: at('2026-12-30T14:00:00') + i * 3_600_000, end: at('2026-12-30T15:00:00') + i * 3_600_000, wet: w, total: 8 }));
const ok = (over: object = {}): RadarReading => ({ status: 'ok', time: at('2026-12-30T14:00:00'), overhead: 0, nearby: null, partial: false, history: [], ...over }) as RadarReading;
const near = { km: 6, direction: 'north-east', level: 3 };
const said = (raining: boolean): NearbyEvidence => ({ gauges: [], airport: null, reports: [{ lat: 0, lon: 0, km: 1, raining, time: now }] });

beforeAll(() => useLanguage('ms'));
afterAll(() => useLanguage('en'));

describe('Malay', () => {
  it('names the time of day', () => {
    const t = (h: string) => fmtTime(at(`2026-12-30T${h}:00`));
    expect(['00:00', '00:30', '11:40', '12:00', '13:00', '14:00', '18:59', '19:00', '23:00'].map(t)).toEqual(
      ['12 tengah malam', '12:30 pagi', '11:40 pagi', '12 tengah hari', '1 tengah hari', '2 petang', '6:59 petang', '7 malam', '11 malam']);
    const r = (a: string, b: string) => fmtRange(at(a), at(b));
    expect(r('2026-12-30T14:00:00', '2026-12-30T15:00:00')).toBe('2–3 petang');
    expect(r('2026-12-30T13:00:00', '2026-12-30T14:00:00')).toBe('1 tengah hari–2 petang');
    expect(r('2026-12-30T23:00:00', '2026-12-31T00:00:00')).toBe('11 malam–12 tengah malam');
    expect(fmtHour(at('2026-12-30T13:00:00'))).toBe('1\ntgh');
    expect(fmtWhen(at('2026-12-31T00:00:00'), at('2026-12-30T23:00:00'))).toBe('tengah malam ini');
    expect(fmtWhen(at('2027-01-01T09:00:00'), now)).toMatch(/^9 pagi, 1 Jan/);
  });

  it.each<[string, RadarReading, HourAgreement[] | null, NearbyEvidence | null]>([
    ['Kini kering, dijangka hingga 6 petang', ok(), hours(0, 0, 0, 0), null],
    ['Kini kering, hujan dijangka 4–5 petang', ok(), hours(0, 0, 7, 0), null],
    ['Kini kering, hujan dijangka sebentar lagi', ok(), hours(7, 0, 0, 0), null],
    ['Kini kering, mungkin hujan 4–5 petang', ok(), hours(0, 0, 4, 0), null],
    ['Kini kering, mungkin hujan sebentar lagi', ok(), hours(4, 0, 0, 0), null],
    ['Kering di sini, tetapi hujan 6 km dari sini', ok({ nearby: near }), hours(0, 0, 0, 0), null],
    ['Kini kering di sini', ok({ partial: true }), null, null],
    ['Radar menunjukkan hujan di sini', ok({ overhead: 4 }), hours(8, 8, 8, 8), null],
    ['Sedang hujan di sini', ok({ overhead: 4 }), hours(0, 0, 0, 0), said(true)],
    ['Radar menunjukkan hujan, tetapi mungkin kering', ok({ overhead: 4 }), null, said(false)],
    ['Hujan dilaporkan berdekatan', ok(), hours(0, 7, 0, 0), said(true)],
    ['Hujan dijangka 4–5 petang', { status: 'error' }, hours(0, 0, 7, 0), null],
    ['Mungkin hujan 4–5 petang', { status: 'no-coverage' }, hours(0, 0, 4, 0), null],
    ['Dijangka kering hingga 6 petang', { status: 'stale', time: 0 }, hours(0, 0, 0, 0), null],
    ['Belum dapat dipastikan', { status: 'error' }, null, null],
  ])('says "%s"', (headline, radar, ahead, nearby) => {
    const verdict = decide(radar, ahead, now, nearby);
    expect(verdict.headline).toBe(headline);
    expect(verdict.detail).not.toMatch(/undefined|\b(the|rain|and|at|is|radar showed|models?\s+show)\b/i);
  });

  it('shows MET’s Malay text but matches states on the English', () => {
    const [w] = parseWarnings([{ warning_issue: { title_en: 'Thunderstorms Warning', title_bm: 'Amaran Ribut Petir' }, valid_to: '2026-12-31T00:00:00', text_en: 'Expected over the states of Penang', text_bm: 'Dijangka di negeri Pulau Pinang' }], now);
    expect(w!.ms).toEqual({ title: 'Amaran Ribut Petir', text: 'Dijangka di negeri Pulau Pinang' });
    expect(namesState(w!, 'Penang')).toBe(true);
  });
});
