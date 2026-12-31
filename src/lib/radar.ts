import { decode } from 'fast-png';
import { get } from './http';
import { MINUTE } from './time';

/** RainViewer serves nothing useful past zoom 7: it answers 200 with a "not supported" picture. */
export const RADAR_ZOOM = 7;
const TILE = 256;
const WORLD = TILE * 2 ** RADAR_ZOOM;
const COVERAGE = 'https://tilecache.rainviewer.com/v2/coverage/0';

/** Echo strength, in words only. Reflectivity is not a rainfall measurement. */
export const LEVELS = ['none', 'faint', 'light', 'moderate', 'heavy'] as const;
export type Level = 0 | 1 | 2 | 3 | 4;
/** Weakest echo treated as rain (15 dBZ). Anything fainter often never reaches the ground. */
export const RAIN_LEVEL = 2;

export interface Frame { time: number; path: string }
export interface Nearby { km: number; direction: string; level: Level }
export type RadarReading =
  | { status: 'ok'; time: number; overhead: Level; nearby: Nearby | null; /** More than a tenth of the search circle has no radar coverage. */ partial: boolean; history: { time: number; level: Level | null }[] }
  | { status: 'stale'; time: number }
  | { status: 'no-coverage' }
  | { status: 'error' };

const STALE_AFTER = 30 * MINUTE;
export const SEARCH_KM = 40;

/**
 * Classifies a pixel of RainViewer's "Universal Blue" scheme using the band
 * edges of their published colour table: translucent sand below 15 dBZ, blues
 * 15–34 (darker from 30), yellow to orange 35–44, then reds, pinks and white.
 */
export function levelOf(r: number, g: number, b: number, a: number): Level {
  if (a === 0) return 0;
  if (a < 255) return 1;
  if (b > r) return g <= 0x55 ? 3 : 2;
  if (r === 0xff && b === 0 && g >= 0x81) return 3;
  return 4;
}

export interface Tile { data: ArrayLike<number>; channels: number }

/** Decoded without a canvas, so browsers that scramble canvas reads still get true colours. */
export function decodeTile(bytes: ArrayBuffer | Uint8Array): Tile {
  const png = decode(bytes);
  if (png.width !== TILE || png.height !== TILE || png.channels !== 4) throw new Error('Unexpected radar tile format');
  return { data: png.data, channels: png.channels };
}

/** Pixel position in the whole-world image at the radar zoom. */
export function project(lat: number, lon: number): { x: number; y: number } {
  const phi = (lat * Math.PI) / 180;
  return {
    x: Math.floor(((lon + 180) / 360) * WORLD),
    y: Math.floor(((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * WORLD),
  };
}

export const kmPerPixel = (lat: number) => (40_075.017 * Math.cos((lat * Math.PI) / 180)) / WORLD;

export type LevelAt = (x: number, y: number) => Level;

/** A lone bright pixel is usually clutter, so rain needs a wet neighbour. */
function isRain(at: LevelAt, x: number, y: number): boolean {
  if (at(x, y) < RAIN_LEVEL) return false;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(x + dx, y + dy) >= RAIN_LEVEL) return true;
  return false;
}

/** Strongest echo in the 3×3 pixels (roughly 3.5 km) around the spot. */
export function overheadLevel(at: LevelAt, x: number, y: number): Level {
  let best: Level = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const level = at(x + dx, y + dy);
      const counted = level >= RAIN_LEVEL && !isRain(at, x + dx, y + dy) ? 1 : level;
      if (counted > best) best = counted;
    }
  return best;
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

export function nearestRain(at: LevelAt, x: number, y: number, kmPerPx: number, maxKm = SEARCH_KM): Nearby | null {
  const reach = Math.ceil(maxKm / kmPerPx);
  let best: { d: number; dx: number; dy: number } | null = null;
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const d = Math.hypot(dx, dy);
      if (d * kmPerPx > maxKm || (best && d >= best.d) || !isRain(at, x + dx, y + dy)) continue;
      best = { d, dx, dy };
    }
  if (!best) return null;
  const octant = Math.round(Math.atan2(best.dx, -best.dy) / (Math.PI / 4));
  return {
    km: Math.max(1, Math.round(best.d * kmPerPx)),
    direction: COMPASS[(octant + 8) % 8]!,
    level: at(x + best.dx, y + best.dy),
  };
}

const tileCache = new Map<string, Promise<Tile>>();

function loadTile(url: string): Promise<Tile> {
  let tile = tileCache.get(url);
  if (!tile) {
    tile = get(url).then((r) => r.arrayBuffer()).then(decodeTile);
    tile.catch(() => tileCache.delete(url));
    tileCache.set(url, tile);
    if (tileCache.size > 120) tileCache.delete(tileCache.keys().next().value!);
  }
  return tile;
}

/** Loads every tile touching a square of `reach` pixels and returns a lookup across them. */
async function lookup(base: string, suffix: string, x: number, y: number, reach: number): Promise<(x: number, y: number) => number[]> {
  const tiles = new Map<string, Tile>();
  const jobs: Promise<unknown>[] = [];
  for (let ty = Math.floor((y - reach) / TILE); ty <= Math.floor((y + reach) / TILE); ty++)
    for (let tx = Math.floor((x - reach) / TILE); tx <= Math.floor((x + reach) / TILE); tx++)
      jobs.push(loadTile(`${base}/${TILE}/${RADAR_ZOOM}/${tx}/${ty}/${suffix}`).then((t) => tiles.set(`${tx}/${ty}`, t)));
  await Promise.all(jobs);
  return (px, py) => {
    const tile = tiles.get(`${Math.floor(px / TILE)}/${Math.floor(py / TILE)}`);
    if (!tile) return [0, 0, 0, 0];
    const i = ((py % TILE) * TILE + (px % TILE)) * 4;
    return [tile.data[i]!, tile.data[i + 1]!, tile.data[i + 2]!, tile.data[i + 3]!];
  };
}

const asLevels = (pixel: (x: number, y: number) => number[]): LevelAt => (x, y) => {
  const [r, g, b, a] = pixel(x, y);
  return levelOf(r!, g!, b!, a!);
};

export interface RadarIndex { host: string; frames: Frame[] }

export async function fetchRadarIndex(): Promise<RadarIndex> {
  const data = await (await get('https://api.rainviewer.com/public/weather-maps.json')).json();
  const frames = (data?.radar?.past ?? []).map((f: Frame) => ({ time: f.time * 1000, path: f.path }));
  if (!data?.host || !frames.length) throw new Error('No radar frames');
  return { host: data.host, frames };
}

export async function readRadar(index: RadarIndex, lat: number, lon: number, now = Date.now()): Promise<RadarReading> {
  const { x, y } = project(lat, lon);
  const latest = index.frames.at(-1)!;
  const kmpp = kmPerPixel(lat);
  const reach = Math.ceil(SEARCH_KM / kmpp) + 1;

  const mask = await lookup(COVERAGE, '0/0_0.png', x, y, reach);
  if (mask(x, y)[3]) return { status: 'no-coverage' };
  if (now - latest.time > STALE_AFTER) return { status: 'stale', time: latest.time };

  const current = asLevels(await lookup(index.host + latest.path, '2/0_0.png', x, y, reach));
  let inside = 0;
  let uncovered = 0;
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      if (Math.hypot(dx, dy) * kmpp > SEARCH_KM) continue;
      inside++;
      if (mask(x + dx, y + dy)[3]) uncovered++;
    }
  // Slivers are common near the coast and not worth a warning.
  const partial = uncovered / inside > 0.1;
  const history = await Promise.all(
    index.frames.map(async (frame) => {
      try {
        const at = asLevels(await lookup(index.host + frame.path, '2/0_0.png', x, y, 2));
        return { time: frame.time, level: overheadLevel(at, x, y) };
      } catch {
        return { time: frame.time, level: null };
      }
    }),
  );
  return { status: 'ok', time: latest.time, overhead: overheadLevel(current, x, y), nearby: nearestRain(current, x, y, kmpp), partial, history };
}
