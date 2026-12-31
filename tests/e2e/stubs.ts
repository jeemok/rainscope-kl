import { expect, type Page } from '@playwright/test';
import { encode } from 'fast-png';

const HOUR = 3600;
/** 2:05 pm in Malaysia. The browser itself runs on New York time. */
export const NOW = Date.parse('2026-12-30T14:05:00+08:00');

export function tile(paint?: (x: number, y: number) => number[] | null): Buffer {
  const data = new Uint8Array(256 * 256 * 4);
  if (paint) for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const c = paint(x, y); if (c) data.set(c, (y * 256 + x) * 4); }
  return Buffer.from(encode({ width: 256, height: 256, data, channels: 4, depth: 8 }));
}
const HEAVY = [0xd9, 0x1b, 0, 255];
const EMPTY = tile();
/** Kuala Lumpur is pixel 39,226 of tile 100/62. */
export const rainAt = (cx: number, cy: number) => tile((x, y) => (Math.abs(x - cx) < 3 && Math.abs(y - cy) < 3 ? HEAVY : null));

type Fail = 'radar' | 'forecast' | 'warnings' | 'search';
interface Options { radarTile?: Buffer; noCoverage?: boolean; mask?: Buffer; wetFrom?: number; fail?: Fail[]; warnings?: object[]; country?: string }

export async function open(page: Page, o: Options = {}, path = '') {
  const cors = { 'access-control-allow-origin': '*' };
  const blocked = (f: Fail) => o.fail?.includes(f);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.clock.setFixedTime(NOW);
  await page.route(/^https:/, (r) => r.abort());
  await page.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: EMPTY, headers: cors }));
  await page.route('https://api.rainviewer.com/**', (r) => blocked('radar') ? r.abort() : r.fulfill({ headers: cors, json: {
    host: 'https://tilecache.rainviewer.com',
    radar: { past: Array.from({ length: 13 }, (_, i) => ({ time: NOW / 1000 - 300 - (12 - i) * 600, path: `/v2/radar/f${i}` })) },
  } }));
  await page.route('https://tilecache.rainviewer.com/**', (r) => {
    const url = r.request().url();
    const body = url.includes('/coverage/') ? (o.noCoverage ? tile(() => [0, 0, 0, 255]) : o.mask ?? EMPTY) : url.includes('/7/100/62/') ? o.radarTile ?? EMPTY : EMPTY;
    return r.fulfill({ contentType: 'image/png', body, headers: cors });
  });
  await page.route('https://api.open-meteo.com/**', (r) => {
    if (blocked('forecast')) return r.fulfill({ status: 503, headers: cors });
    const time = Array.from({ length: 10 }, (_, i) => Math.floor(NOW / 1000 / HOUR) * HOUR + i * HOUR);
    const models = new URL(r.request().url()).searchParams.get('models')!.split(',');
    return r.fulfill({ headers: cors, json: { hourly: { time, ...Object.fromEntries(models.map((m) => [`precipitation_${m}`, time.map((_, i) => (i >= (o.wetFrom ?? 99) ? 2 : 0))])) } } });
  });
  await page.route('https://api.data.gov.my/**', (r) => blocked('warnings') ? r.abort() : r.fulfill({ headers: cors, json: o.warnings ?? [] }));
  await page.route('https://geocoding-api.open-meteo.com/**', (r) => blocked('search') ? r.abort() : r.fulfill({ headers: cors, json: { results: [
    { name: 'Bangsar', latitude: 3.13, longitude: 101.67, admin1: 'Kuala Lumpur' }, { name: 'Bangsar South', latitude: 3.11, longitude: 101.66, admin1: 'Kuala Lumpur' }] } }));
  await page.route('https://nominatim.openstreetmap.org/**', (r) => {
    if (blocked('search')) return r.abort();
    const place = { lat: '3.1572', lon: '101.7173', name: '50450', display_name: '50450, Kuala Lumpur, Malaysia', address: { country_code: o.country ?? 'my', 'ISO3166-2-lvl4': 'MY-14' } };
    return r.fulfill({ headers: cors, json: r.request().url().includes('/reverse') ? { ...place, name: 'Cheras' } : [place] });
  });
  await page.goto('./' + path);
  await expect(page.locator('#answer')).not.toHaveAttribute('data-tone', 'loading');
  return requests;
}
export const headline = (page: Page) => page.locator('#headline');

