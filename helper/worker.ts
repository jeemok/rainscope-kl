/**
 * RainScope helper, a Cloudflare Worker.
 *
 * Collects readings that browsers cannot fetch themselves, on a schedule, and
 * serves them as one JSON document. A visitor never triggers a request to a
 * source. Each source can be switched off in the SOURCES setting.
 */
import { CAPS } from './counts';
import { AIRPORTS_URL, rainUrl, STATES, UA } from './sources';
import { locate, parseAirports, parseRainTable, type Stations } from './parse';
import stations from './stations.json';

interface Statement { bind(...values: unknown[]): Statement; run(): Promise<unknown>; all<T>(): Promise<{ results: T[] }>; first<T>(): Promise<T | null> }
interface Database { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> }
export interface Env { DB: Database; SOURCES: string; SITE: string; SALT?: string }

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REPORT_LIFE = HOUR;
const REPORT_GAP = 10 * MINUTE;

const enabled = (env: Env, source: string) => env.SOURCES.split(',').map((s) => s.trim()).includes(source);

/** At most one job a minute, everything within 20 minutes. The free plan allows 10 ms of processing per run, which fits one state's page but not sixteen. */
export function jobFor(minute: number): string | null {
  return [...STATES, 'airports'][minute % 20] ?? null;
}

async function load(url: string): Promise<Response> {
  const response = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${new URL(url).host} returned ${response.status}`);
  return response;
}

export async function collect(job: string, env: Env, now: number): Promise<void> {
  let kind: string;
  let items: unknown[];
  if (job === 'airports') {
    if (!enabled(env, 'airports')) return;
    kind = 'airports';
    items = parseAirports(await (await load(AIRPORTS_URL)).json());
  } else {
    if (!enabled(env, 'gauges')) return;
    kind = 'gauges';
    items = locate(job, parseRainTable(await (await load(rainUrl(job))).text()), stations as unknown as Stations);
  }
  // Stored without its brackets, so serving is string joining rather than parsing.
  const body = JSON.stringify(items).slice(1, -1);
  await env.DB.prepare('INSERT INTO readings (id, kind, body, fetched) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (id) DO UPDATE SET body = ?3, fetched = ?4').bind(job, kind, body, now).run();
}

const headers = (env: Env, extra: Record<string, string> = {}) => ({
  'access-control-allow-origin': env.SITE, 'content-type': 'application/json; charset=utf-8', vary: 'Origin', ...extra,
});

async function serve(env: Env, now: number): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT kind, body FROM readings WHERE fetched > ?1').bind(now - 2 * HOUR).all<{ kind: string; body: string }>();
  const join = (kind: string) => (enabled(env, kind) ? results.filter((r) => r.kind === kind && r.body).map((r) => r.body).join(',') : '');
  const reports = enabled(env, 'reports')
    ? (await env.DB.prepare('SELECT lat, lon, raining, time FROM reports WHERE time > ?1').bind(now - REPORT_LIFE).all<{ lat: number; lon: number; raining: number; time: number }>()).results
    : [];
  const body = `{"gauges":[${join('gauges')}],"airports":[${join('airports')}],"reports":${JSON.stringify(reports.map((r) => ({ ...r, raining: !!r.raining })))}}`;
  return new Response(body, { headers: headers(env, { 'cache-control': 'public, max-age=60' }) });
}

/** Lets us limit repeat reports without keeping an address. The value changes daily and is deleted with the report. */
async function senderKey(request: Request, env: Env, now: number): Promise<string> {
  const input = `${request.headers.get('cf-connecting-ip')}|${Math.floor(now / (24 * HOUR))}|${env.SALT}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function report(request: Request, env: Env, now: number): Promise<Response> {
  const reply = (status: number, message: string) => new Response(JSON.stringify({ message }), { status, headers: headers(env) });
  if (!enabled(env, 'reports') || !env.SALT) return reply(503, 'Reports are switched off');
  if (request.headers.get('origin') !== env.SITE) return reply(403, 'Not allowed from this site');
  const raw = await request.text();
  if (raw.length > 200) return reply(400, 'Too long');
  let data: { lat?: unknown; lon?: unknown; raining?: unknown };
  try { data = JSON.parse(raw); } catch { return reply(400, 'Not JSON'); }
  const { lat, lon, raining } = data ?? {};
  if (typeof lat !== 'number' || typeof lon !== 'number' || typeof raining !== 'boolean' || !(lat > 0.75 && lat < 7.55 && lon > 99.45 && lon < 119.75)) return reply(400, 'Needs a place in Malaysia');
  const sender = await senderKey(request, env, now);
  const recent = await env.DB.prepare('SELECT time FROM reports WHERE sender = ?1 AND time > ?2').bind(sender, now - REPORT_GAP).first();
  if (recent) return reply(429, 'One report every 10 minutes');
  const round = (n: number) => Math.round(n * 100) / 100; // about 1 km
  await env.DB.prepare('INSERT INTO reports (sender, lat, lon, raining, time) VALUES (?1, ?2, ?3, ?4, ?5)').bind(sender, round(lat), round(lon), raining ? 1 : 0, now).run();
  return reply(201, 'Saved');
}

/** Adds one to a daily total. Nothing about the sender is read or kept. The origin can be faked, so the daily cap is the real protection. */
async function count(request: Request, env: Env, now: number): Promise<Response> {
  const reply = (status: number) => new Response(null, { status, headers: headers(env) });
  if (!enabled(env, 'counts')) return reply(503);
  if (request.headers.get('origin') !== env.SITE) return reply(403);
  if (Number(request.headers.get('content-length') ?? 0) > 40) return reply(400);
  const name = await request.text();
  const cap = CAPS.get(name);
  if (!cap) return reply(400);
  const day = new Date(now + 8 * HOUR).toISOString().slice(0, 10); // Malaysian date
  await env.DB.prepare('INSERT INTO counts (day, name, n) VALUES (?1, ?2, 1) ON CONFLICT (day, name) DO UPDATE SET n = n + 1 WHERE n < ?3').bind(day, name, cap).run();
  return reply(204);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(env, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' }) });
    if (request.method === 'GET' && pathname === '/data') return serve(env, Date.now());
    if (request.method === 'POST' && pathname === '/reports') return report(request, env, Date.now());
    if (request.method === 'POST' && pathname === '/count') return count(request, env, Date.now());
    return new Response('Not found', { status: 404 });
  },
  async scheduled(event: { scheduledTime: number }, env: Env): Promise<void> {
    const now = event.scheduledTime;
    await env.DB.prepare('DELETE FROM reports WHERE time < ?1').bind(now - REPORT_LIFE).run();
    const job = jobFor(Math.floor(now / MINUTE));
    if (job) await collect(job, env, now);
  },
};
