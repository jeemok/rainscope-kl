import { expect, test, type Page } from '@playwright/test';
import { encode } from 'fast-png';

const HOUR = 3600;
/** 2:05 pm in Malaysia. The browser itself runs on New York time. */
const NOW = Date.parse('2026-12-30T14:05:00+08:00');

function tile(paint?: (x: number, y: number) => number[] | null): Buffer {
  const data = new Uint8Array(256 * 256 * 4);
  if (paint) for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const c = paint(x, y); if (c) data.set(c, (y * 256 + x) * 4); }
  return Buffer.from(encode({ width: 256, height: 256, data, channels: 4, depth: 8 }));
}
const HEAVY = [0xd9, 0x1b, 0, 255];
const EMPTY = tile();
/** Kuala Lumpur is pixel 39,226 of tile 100/62. */
const rainAt = (cx: number, cy: number) => tile((x, y) => (Math.abs(x - cx) < 3 && Math.abs(y - cy) < 3 ? HEAVY : null));

type Fail = 'radar' | 'forecast' | 'warnings' | 'search';
interface Options { radarTile?: Buffer; noCoverage?: boolean; mask?: Buffer; wetFrom?: number; fail?: Fail[]; warnings?: object[]; country?: string }

async function open(page: Page, o: Options = {}, path = '') {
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
const headline = (page: Page) => page.locator('#headline');

test('dry: says until when, in Malaysian time', async ({ page }) => {
  await open(page);
  await expect(headline(page)).toHaveText('Dry now, likely until 6 pm');
  await expect(page.locator('#answer')).toHaveAttribute('data-tone', 'dry');
  await expect(page.locator('#dots .hour').first()).toHaveText('2pm');
});

test('raining: radar overrules dry models', async ({ page }) => {
  await open(page, { radarTile: rainAt(39, 226) });
  await expect(headline(page)).toHaveText('It’s raining here now');
  await expect(page.locator('#detail')).toContainText('heavy rain overhead at 2 pm');
});

test('rain nearby: gives distance and direction', async ({ page }) => {
  await open(page, { radarTile: rainAt(31, 226) });
  await expect(headline(page)).toHaveText(/rain is \d km away/);
  await expect(page.locator('#detail')).toContainText('to the west');
});

test('rain later: names the hour', async ({ page }) => {
  await open(page, { wetFrom: 3 });
  await expect(headline(page)).toHaveText('Dry now, rain likely 4–5 pm');
});

test('no radar coverage is not reported as dry now', async ({ page }) => {
  await open(page, { noCoverage: true });
  await expect(headline(page)).toHaveText('Probably dry until 6 pm');
  await expect(page.locator('#bars')).toContainText('doesn’t reach');
});

test('a gap in coverage nearby is admitted', async ({ page }) => {
  await open(page, { mask: tile((x) => (x > 55 ? [0, 0, 0, 255] : null)) });
  await expect(page.locator('#detail')).toContainText('doesn’t cover the whole area');
});

test('an old warnings answer is never shown as a fresh all-clear', async ({ page }) => {
  await page.addInitScript((at) => localStorage.setItem('rainscope:warnings', JSON.stringify({ at, raw: [] })), NOW - 10 * 60_000);
  await open(page, { fail: ['warnings'] });
  await expect(page.locator('#warnings')).toHaveText('We couldn’t refresh the warnings. There were none at 1:55 pm, but that may have changed.');
});

test('changing place fetches fresh radar', async ({ page }) => {
  const requests = await open(page);
  await page.locator('#map').click({ position: { x: 100, y: 200 } });
  await expect(page.locator('#place')).toHaveText('Cheras');
  await expect.poll(() => requests.filter((u) => u.includes('weather-maps.json')).length).toBe(2);
});

test('icon, manifest and summary links resolve', async ({ page, request }) => {
  await page.route(/^https:/, (r) => r.abort());
  await page.goto('./');
  const links = await page.locator('link[rel=icon], link[rel=manifest], link[rel=alternate]').evaluateAll((l) => l.map((x) => (x as HTMLLinkElement).href));
  expect(links).toHaveLength(3);
  for (const link of links) {
    const response = await request.get(link);
    expect(link).toContain('/rainscope-kl/');
    expect(response.headers()['content-type'], link).not.toContain('text/html');
  }
});

test.describe('each source can fail alone', () => {
  test('radar', async ({ page }) => {
    await open(page, { fail: ['radar'] });
    await expect(page.locator('#detail')).toContainText('forecast only');
    await expect(page.locator('#play')).toBeDisabled();
  });
  test('forecast', async ({ page }) => {
    await open(page, { fail: ['forecast'] });
    await expect(headline(page)).toHaveText('Dry here now');
    await expect(page.locator('#dots')).toContainText('didn’t load');
  });
  test('warnings never read as all-clear', async ({ page }) => {
    await open(page, { fail: ['warnings'] });
    await expect(page.locator('#warnings')).toContainText('couldn’t check');
  });
  test('radar and forecast together', async ({ page }) => {
    await open(page, { fail: ['radar', 'forecast'] });
    await expect(headline(page)).toHaveText('Can’t tell right now');
  });
  test('search', async ({ page }) => {
    await open(page, { fail: ['search'] });
    await page.getByLabel('Town, venue or postcode').fill('Bangsar');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.locator('#results')).toContainText('isn’t responding');
  });
});

test('postcode search works and the radar stays visible afterwards', async ({ page }) => {
  const requests = await open(page, { radarTile: rainAt(39, 226) });
  await page.getByLabel('Town, venue or postcode').fill('50450');
  await page.keyboard.press('Enter');
  await expect(page.locator('#place')).toHaveText('50450');
  await expect(page).toHaveURL(/place=50450/);
  for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: 'Zoom in' }).click(); await page.waitForTimeout(350); }
  await expect(page.locator('#map .radar img.leaflet-tile-loaded').first()).toBeVisible();
  const zooms = requests.filter((u) => u.includes('/v2/radar/')).map((u) => Number(u.split('/256/')[1]!.split('/')[0]));
  expect(Math.max(...zooms)).toBe(7);
});

test('town search: pick from the list by keyboard, then find it under recent places', async ({ page }) => {
  await open(page);
  await page.getByLabel('Town, venue or postcode').fill('Bangsar');
  await page.keyboard.press('Enter');
  await expect(page.locator('#results button').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#place')).toHaveText('Bangsar');
  await page.locator('#map').click({ position: { x: 100, y: 200 } });
  await expect(page.locator('#place')).toHaveText('Cheras');
  await expect(page.locator('#recent')).toContainText('Bangsar');
});

test('a tap outside Malaysia is refused', async ({ page }) => {
  await open(page, { country: 'sg' });
  await page.locator('#map').click({ position: { x: 100, y: 200 } });
  await expect(page.locator('#toast')).toContainText('outside Malaysia');
  await expect(page.locator('#place')).toHaveText('Kuala Lumpur');
});

test('a shared link opens that place', async ({ page }) => {
  await open(page, {}, '?place=Ipoh&lat=4.5975&lon=101.0901&state=Perak');
  await expect(page.locator('#place')).toHaveText('Ipoh');
});

test('playback moves through the frames', async ({ page }) => {
  await open(page);
  await expect(page.locator('#frame')).toHaveText('Radar at 2 pm');
  await page.locator('#bars button').first().click();
  await expect(page.locator('#frame')).toHaveText('Radar at noon');
  await page.getByRole('button', { name: 'Play last 2 hours' }).click();
  await expect(page.locator('#frame')).toHaveText('Radar at 12:30 pm');
});

test('a warning naming your state is raised, one for its waters is not', async ({ page }) => {
  const span = { valid_from: '2026-12-30T12:00:00', valid_to: '2026-12-30T18:00:00' };
  await open(page, { warnings: [
    { warning_issue: { issued: '2026-12-30T12:00:00', title_en: 'Thunderstorms Warning' }, ...span, text_en: 'Expected over the states of W.P. Kuala Lumpur until 6:00 PM' },
    { warning_issue: { issued: '2026-12-30T12:00:00', title_en: 'Strong Winds and Rough Seas Warning' }, ...span, text_en: 'Expected over the waters of Kuala Lumpur' },
  ] });
  await expect(page.locator('#alert')).toHaveText('MET Malaysia warning naming Kuala Lumpur: thunderstorms. Read it');
  await expect(page.locator('#warnings details[open]')).toHaveCount(1);
});

test('reloading does not ask for warnings again', async ({ page }) => {
  const requests = await open(page);
  await expect(page.locator('#warnings')).toContainText('no weather warnings');
  await page.reload();
  await expect(page.locator('#warnings')).toContainText('no weather warnings');
  expect(requests.filter((u) => u.includes('data.gov.my'))).toHaveLength(1);
});

for (const width of [320, 375, 768, 960, 1440])
  test(`nothing overflows at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, { wetFrom: 3 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/w${width}.png` });
  });
