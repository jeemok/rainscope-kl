import { expect, test, type Page } from '@playwright/test';
import { headline, open } from './stubs';

test.use({ baseURL: 'http://localhost:4174/rainscope-kl/', permissions: ['geolocation'], geolocation: { latitude: 3.13912, longitude: 101.68691 } });

/** Counting is off in automated browsers, so pretend to be a person. */
async function person(page: Page, extra: Record<string, unknown> = {}, fail = false) {
  const counts: string[] = [];
  await page.addInitScript((props) => { for (const [k, v] of Object.entries(props)) Object.defineProperty(Navigator.prototype, k, { get: () => v, configurable: true }); }, { webdriver: false, ...extra });
  const go = page.goto.bind(page);
  page.goto = async (...args) => {
    await page.route('https://helper.test/**', (r) => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' };
      const path = new URL(r.request().url()).pathname;
      if (path === '/count') { counts.push(`${r.request().method()} ${r.request().postData()}`); return fail ? r.abort() : r.fulfill({ status: 204, headers }); }
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      return r.fulfill({ status: path === '/reports' ? 201 : 200, headers, json: { gauges: [], airports: [], reports: [] } });
    });
    return go(...args);
  };
  return counts;
}

test('counts each action once, and never what was typed', async ({ page }) => {
  const counts = await person(page);
  await open(page);
  await expect.poll(() => counts).toEqual(['POST open-en']);
  await page.getByLabel('Town, venue or postcode').fill('50450');
  await page.keyboard.press('Enter');
  await expect(page.locator('#place')).toHaveText('50450');
  await page.getByRole('button', { name: 'Play last 2 hours' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Yes, raining' }).click();
  await expect(page.locator('#toast')).toContainText('Thanks');
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.locator('#place')).toHaveText('Cheras');
  await expect.poll(() => [...counts].sort()).toEqual(['POST locate', 'POST open-en', 'POST play', 'POST report', 'POST search', 'POST state:Kuala Lumpur']);
});

test('the Malay page is counted separately', async ({ page }) => {
  const counts = await person(page);
  await open(page, {}, 'ms/');
  await expect.poll(() => counts).toEqual(['POST open-ms']);
});

test('a failing counter never affects the page', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const counts = await person(page, {}, true);
  await open(page);
  await expect(headline(page)).toHaveText('Dry now, likely until 6 pm');
  await expect.poll(() => counts.length).toBe(1);
  expect(errors).toEqual([]);
});

for (const [who, extra] of [['asks not to be tracked', { doNotTrack: '1' }], ['sends a privacy signal', { globalPrivacyControl: true }], ['is automated', { webdriver: true }]] as const)
  test(`nobody is counted when the browser ${who}`, async ({ page }) => {
    const counts = await person(page, extra);
    await open(page);
    await expect(headline(page)).toHaveText('Dry now, likely until 6 pm');
    expect(counts).toEqual([]);
  });
