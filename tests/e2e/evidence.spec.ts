import { expect, test, type Page } from '@playwright/test';
import { headline, NOW, open, rainAt } from './stubs';

/** A second build that has a helper service configured. */
test.use({ baseURL: 'http://localhost:4174/rainscope-kl/', permissions: ['geolocation'], geolocation: { latitude: 3.13912, longitude: 101.68691 } });

const MIN = 60_000;
const KL = { lat: 3.139, lon: 101.6869 };
interface Data { gauges?: object[]; airports?: object[]; reports?: object[] }

/** Added just before the page opens, so it takes priority over the "block everything" rule in open(). */
async function withHelper(page: Page, data: Data | null | 'hang') {
  const sent: string[] = [];
  const state: { data: Data | null | 'hang' } = { data };
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' };
  const original = page.goto.bind(page);
  page.goto = async (...args) => {
    await page.route('https://helper.test/**', async (r) => {
      if (state.data === 'hang') return;
      if (!state.data) return r.abort();
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      if (r.request().method() === 'POST') { sent.push(r.request().postData()!); return r.fulfill({ status: 201, headers, json: {} }); }
      return r.fulfill({ headers, json: { gauges: [], airports: [], reports: [], ...state.data } });
    });
    return original(...args);
  };
  return { sent, state };
}

test('gauges nearby are listed with amount and time', async ({ page }) => {
  await withHelper(page, { gauges: [{ name: 'Jalan A', lat: 3.16, lon: 101.6869, mm: 4, time: NOW - 5 * MIN }, { name: 'Old', ...KL, mm: 50, time: NOW - 300 * MIN }] });
  await open(page);
  await expect(page.locator('#ground')).toHaveText('Rain gauge at Jalan A, 2 km away: 4 mm in the hour to 2 pm.');
  await expect(headline(page)).toHaveText('Dry now, likely until 6 pm');
  await expect(page.locator('#gauge-key')).toBeVisible();
});

test('an airport confirms radar rain', async ({ page }) => {
  await withHelper(page, { airports: [{ name: 'Subang airport', lat: 3.13, lon: 101.65, raining: true, time: NOW - 5 * MIN }] });
  await open(page, { radarTile: rainAt(39, 226) });
  await expect(headline(page)).toHaveText('It’s raining here now');
});

test('visitors who say it is dry cast doubt on radar rain', async ({ page }) => {
  await withHelper(page, { reports: [{ ...KL, raining: false, time: NOW - 5 * MIN }] });
  await open(page, { radarTile: rainAt(39, 226) });
  await expect(headline(page)).toHaveText('Radar shows rain, but it may be dry');
  await expect(page.locator('main')).toHaveAttribute('data-tone', 'unsure');
});

test('sending a report rounds the location and updates the answer', async ({ page }) => {
  const { sent, state } = await withHelper(page, {});
  await open(page);
  state.data = { reports: [{ ...KL, raining: true, time: NOW }] };
  await page.getByRole('button', { name: 'Yes, raining' }).click();
  await expect(headline(page)).toHaveText('Rain reported near here');
  expect(JSON.parse(sent[0]!)).toEqual({ lat: 3.14, lon: 101.69, raining: true });
});

test('the site still answers when the helper is down', async ({ page }) => {
  await withHelper(page, null);
  await open(page);
  await expect(headline(page)).toHaveText('Dry now, likely until 6 pm');
  await expect(page.locator('#ground')).toContainText('didn’t load');
});

test('a helper that never answers does not delay the answer', async ({ page }) => {
  await withHelper(page, 'hang');
  await open(page);
  await expect(headline(page)).toHaveText('Dry now, likely until 6 pm', { timeout: 3000 });
  await expect(page.locator('#ground')).toHaveText('Loading ground readings…');
});

test('Waze appears on scroll without a click, follows the place, and survives a refresh', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await withHelper(page, {});
  const requests = await open(page, {}, '?place=Ipoh&lat=4.5975&lon=101.0901&state=Perak');
  const frame = page.locator('#waze iframe');
  await page.getByRole('button', { name: 'Use my location' }).waitFor();
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
  await expect(frame).toHaveCount(0);
  expect(requests.filter((u) => u.includes('waze.com'))).toEqual([]);
  // A place chosen before scrolling is the one that loads.
  await page.getByLabel('Town, venue or postcode').fill('Bangsar');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Bangsar\s*Kuala/ }).click();
  await page.locator('#waze').scrollIntoViewIfNeeded();
  await expect(frame).toHaveAttribute('src', /embed\.waze\.com\/iframe\?zoom=14&lat=3\.13&lon=101\.67/);
  await expect(frame).toHaveAttribute('allow', /geolocation/);
  await page.getByLabel('Town, venue or postcode').fill('50450');
  await page.keyboard.press('Enter');
  await expect(frame).toHaveAttribute('src', /lat=3\.1572&lon=101\.7173/);
  await expect(frame).toHaveCount(1);
  await frame.evaluate((f) => { f.dataset.same = 'yes'; });
  await page.clock.setFixedTime(NOW + 6 * MIN);
  const refreshed = page.waitForRequest(/weather-maps\.json/);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await refreshed;
  await expect(frame).toHaveAttribute('data-same', 'yes');
});

for (const width of [320, 375, 1440])
  test(`ground checks fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await withHelper(page, { gauges: [{ name: 'Sg. Klang di Jambatan Sulaiman', ...KL, mm: 0, time: NOW - 5 * MIN }], reports: [{ ...KL, raining: true, time: NOW }] });
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

test('ground readings are in Malay on the Malay page', async ({ page }) => {
  await withHelper(page, {
    gauges: [{ name: 'Leboh Pasar', lat: 3.15, lon: 101.69, mm: 2, time: NOW - 20 * MIN }],
    airports: [{ name: 'Malacca airport', lat: 3.12, lon: 101.68, raining: true, time: NOW - 5 * MIN }],
  });
  await open(page, {}, 'ms/');
  await expect(page.locator('#ground li')).toHaveText(['Lapangan Terbang Melaka, 2 km dari sini: hujan pada 2 petang.', 'Tolok hujan di Leboh Pasar, 1 km dari sini: 2 mm dalam sejam hingga 1:45 tengah hari.']);
  await expect(headline(page)).toHaveText('Hujan dilaporkan berdekatan');
});
