import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isRaining, locate, parseAirports, parseRainTable, type Stations } from '../../helper/parse';
import { STATES } from '../../helper/sources';
import stations from '../../helper/stations.json';
import { CAPS, COUNTED_STATES } from '../../helper/counts';
import worker, { collect, jobFor, type Env } from '../../helper/worker';
import { pickCameras } from '../../src/lib/cameras';
import { STATE_NAMES } from '../../src/lib/places';
import { around, distanceKm, groundPoints } from '../../src/lib/evidence';

const page = readFileSync(new URL('../fixtures/jps-wlh.html', import.meta.url), 'utf8');
const metar = JSON.parse(readFileSync(new URL('../fixtures/metar.json', import.meta.url), 'utf8'));
const places = stations as unknown as Stations;
const at = (iso: string) => Date.parse(`${iso}+08:00`);

describe('JPS rain table', () => {
  it('reads the last hour, not an old daily total', () => {
    const rows = parseRainTable(page);
    expect(rows.length).toBeGreaterThan(55);
    // On the page: 0.5, 12.0, 2.0 … are days last week. The final column is the past hour.
    const cells = page.slice(page.indexOf('Genting Sempah')).split(/<td\b[^>]*>/).slice(1, 11).map((c) => c.replace(/<[\s\S]*/, '').trim());
    const row = rows.find((r) => r.name === 'Genting Sempah')!;
    expect(row.time).toBe(at('2026-12-30T23:15:00'));
    expect(row.mm).toBe(Number(cells[9]));
  });
  it('refuses a layout it does not know', () => {
    expect(() => parseRainTable('<html>Maintenance</html>')).toThrow('no header');
    expect(() => parseRainTable(page.replace('Total 1 Hour', 'Something else'))).toThrow('no column');
  });
  const table = (hour: string) => `<thead><tr><th rowspan='2'>No.</th><th rowspan='2'>Station ID</th><th rowspan='2'>Station</th><th rowspan='2'>District</th><th rowspan='2'>Last Updated</th><th colspan='2'>Daily Rainfall</th><th rowspan='2'>Rainfall from Midnight</th><th rowspan='2'>Total 1 Hour<br>(Now)</th><tr><th>1</th><th>2</th></tr></thead><tbody>${['1', 'A1', 'Kg. A', 'X', '31/12/2026 00:15:00', '9', '9', '0.5', hour].map((c) => `<td>${c}</td>`).join('')}`;
  it('keeps an hour that crosses midnight and drops filler values', () => {
    expect(parseRainTable(table('6.0'))).toEqual([{ code: 'A1', name: 'Kg. A', district: 'X', time: at('2026-12-31T00:15:00'), mm: 6 }]);
    expect(parseRainTable(table('-9999'))).toEqual([]);
    expect(parseRainTable(table(''))).toEqual([]);
  });
  it('places stations inside Malaysia', () => {
    expect(locate('WLH', parseRainTable(page), places).length).toBeGreaterThan(20);
    expect(Object.keys(places).length).toBeGreaterThan(500);
    for (const [lat, lon] of Object.values(places)) expect(lat > 0.8 && lat < 7.6 && lon > 99.5 && lon < 119.6).toBe(true);
  });
});

describe('airports', () => {
  it('counts rain at the field only', () => {
    for (const wx of ['-RA', '+TSRA', 'SHRA', 'DZ', 'VCSH -RA', '-SHRA BR']) expect(isRaining(wx), wx).toBe(true);
    for (const wx of ['', 'VCSH', 'VCTS', 'TS', 'RERA', 'HZ', 'BR']) expect(isRaining(wx), wx).toBe(false);
  });
  it('keeps Malaysian airports', () => {
    const list = parseAirports([...metar, { icaoId: 'WBSB', name: 'Brunei Intl, BN', lat: 4.94, lon: 114.93, obsTime: 1 }]);
    expect(list.length).toBe(3);
    expect(list.filter((a) => a.raining)).toHaveLength(1);
    expect(list.every((a) => / airport$/.test(a.name))).toBe(true);
  });
});

describe('evidence near a spot', () => {
  const now = at('2026-12-31T10:20:00');
  const gauge = (km: number, mm: number, minutes: number) => ({ name: 'G', lat: 3 + km / 111.2, lon: 101, mm, time: now - minutes * 60_000 });
  it('draws every current source on the map and labels visitors as unverified', () => {
    const t = now - 5 * 60_000;
    const points = groundPoints({ gauges: [gauge(1, 0.2, 5), gauge(1, 9, 300)], airports: [{ name: 'X airport', lat: 3, lon: 101, raining: true, time: t }], reports: [{ lat: 3, lon: 101, raining: false, time: t }] }, now);
    expect(points.map((p) => p.wet)).toEqual([false, true, false]);
    expect(points[2]!.label).toBe('A visitor said it was dry at 10:15 am (not verified)');
  });
  it('ignores what is old or far, and sorts by distance', () => {
    expect(distanceKm(3, 101, 4, 101)).toBeCloseTo(111.2, 0);
    const found = around({ gauges: [gauge(8, 1, 20), gauge(2, 0, 20), gauge(1, 9, 300), gauge(15, 9, 5)], airports: [], reports: [{ lat: 3, lon: 101, raining: true, time: now - 45 * 60_000 }] }, 3, 101, now);
    expect(found.gauges.map((g) => Math.round(g.km))).toEqual([2, 8]);
    expect(found.reports).toEqual([]);
  });
});

describe('cameras', () => {
  const now = at('2026-12-31T11:20:00');
  const feed = (time: string, image = 'https://images.data.gov.sg/a.jpg') => ({ items: [{ cameras: [{ camera_id: '2701', image, timestamp: time }] }] });
  it('shows current pictures near a crossing, and nothing else', () => {
    expect(pickCameras(feed('2026-12-31T11:16:28+08:00'), 1.4927, 103.7414, now)).toMatchObject([{ name: 'Johor Causeway' }]);
    expect(pickCameras(feed('2026-12-31T10:16:28+08:00'), 1.4927, 103.7414, now)).toEqual([]);
    expect(pickCameras(feed('2026-12-31T11:16:28+08:00', 'https://evil.test/a.jpg'), 1.4927, 103.7414, now)).toEqual([]);
    expect(pickCameras(feed('2026-12-31T11:16:28+08:00'), 3.139, 101.69, now)).toEqual([]);
    expect(pickCameras({}, 1.4927, 103.7414, now)).toEqual([]);
  });
});

describe('worker', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** Enough of a database for these tests. The real one is exercised with wrangler dev. */
  function fakeEnv(over: Partial<Env> = {}) {
    const saved: unknown[][] = [];
    const reports: { sender: string; time: number }[] = [];
    const DB = { batch: async () => {}, prepare: (sql: string) => {
      let args: unknown[] = [];
      const s = {
        bind: (...a: unknown[]) => { args = a; return s; },
        run: async () => { saved.push(args); if (sql.includes('INTO reports')) reports.push({ sender: args[0] as string, time: args[4] as number }); },
        all: async () => ({ results: [] }),
        first: async () => reports.find((r) => r.sender === args[0] && r.time > (args[1] as number)) ?? null,
      };
      return s;
    } };
    return { env: { DB, SOURCES: 'gauges,airports,reports,counts', SITE: 'https://site.test', SALT: 's', ...over } as unknown as Env, saved };
  }
  const post = (body: unknown, origin = 'https://site.test') => new Request('https://h.test/reports', { method: 'POST', headers: { origin, 'cf-connecting-ip': '1.2.3.4' }, body: JSON.stringify(body) });

  it('visits every source in each cycle', () => {
    expect(new Set(Array.from({ length: 20 }, (_, i) => jobFor(i)))).toEqual(new Set([...STATES, 'airports', null]));
  });
  it('does not contact a source that is switched off', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await collect('WLH', fakeEnv({ SOURCES: 'airports' }).env, 0);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('keeps the previous reading when a page is broken', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Maintenance</html>'));
    const { env, saved } = fakeEnv();
    await expect(collect('WLH', env, 0)).rejects.toThrow();
    expect(saved).toHaveLength(0);
  });
  it('accepts one report, rounds the place, and turns away the rest', async () => {
    const { env, saved } = fakeEnv();
    expect((await worker.fetch(post({ lat: 3.13912, lon: 101.68691, raining: true }), env)).status).toBe(201);
    expect(saved[0]!.slice(1, 4)).toEqual([3.14, 101.69, 1]);
    expect(JSON.stringify(saved)).not.toContain('1.2.3.4');
    expect((await worker.fetch(post({ lat: 3.1, lon: 101.6, raining: true }), env)).status).toBe(429);
    expect((await worker.fetch(post({ lat: 51, lon: 0, raining: true }), env)).status).toBe(400);
    expect((await worker.fetch(post(null), env)).status).toBe(400);
    expect((await worker.fetch(post({ lat: 3.1, lon: 101.6, raining: true }, 'https://evil.test'), env)).status).toBe(403);
    expect((await worker.fetch(post({ lat: 3.1, lon: 101.6, raining: true }), fakeEnv({ SALT: undefined }).env)).status).toBe(503);
  });

  const tally = (name: string, origin = 'https://site.test') => new Request('https://h.test/count', { method: 'POST', headers: { origin, 'cf-connecting-ip': '1.2.3.4' }, body: name });
  it('counts known names on the Malaysian date, and stores nothing about the sender', async () => {
    vi.useFakeTimers({ now: at('2027-01-01T00:30:00') }); // still 31 December in UTC
    const { env, saved } = fakeEnv();
    expect((await worker.fetch(tally('search'), env)).status).toBe(204);
    vi.useRealTimers();
    expect(saved).toEqual([['2027-01-01', 'search', 3000]]);
    expect((await worker.fetch(tally('audit:copy-run'), env)).status).toBe(204);
  });
  it('refuses anything it does not know', async () => {
    const { env, saved } = fakeEnv();
    for (const name of ['', 'toString', 'state:Jalan Ampang', '12 Jalan Ampang', 'x'.repeat(500)]) expect((await worker.fetch(tally(name), env)).status, name).toBe(400);
    expect((await worker.fetch(tally('search', 'https://evil.test'), env)).status).toBe(403);
    expect((await worker.fetch(tally('search'), fakeEnv({ SOURCES: 'gauges' }).env)).status).toBe(503);
    expect(saved).toHaveLength(0);
  });
  it('knows every state, and cannot use up the free database allowance', () => {
    expect([...COUNTED_STATES].sort()).toEqual([...STATE_NAMES, 'unknown'].sort());
    expect([...CAPS.values()].reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(61_000);
  });
});
