import { expect, test } from '@playwright/test';
import { headline, NOW, open, rainAt, tile } from './stubs';

test('dry: says until when, in Malaysian time', async ({ page }) => {
  await open(page);
  await expect(headline(page)).toHaveText('Dry now, likely until 6 pm');
  await expect(page.locator('main')).toHaveAttribute('data-tone', 'dry');
  await expect(page.locator('#dots .hour').first()).toHaveText('2pm');
});

test('raining: radar overrules dry models', async ({ page }) => {
  await open(page, { radarTile: rainAt(39, 226) });
  await expect(headline(page)).toHaveText('Radar shows rain here');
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
  const links = await page.locator('link[rel=icon], link[rel=manifest], link[rel=alternate]:not([hreflang])').evaluateAll((l) => l.map((x) => (x as HTMLLinkElement).href));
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

test('Johor Bahru shows causeway cameras, Kuala Lumpur asks for none', async ({ page }) => {
  const requests = await open(page);
  expect(requests.some((u) => u.includes('data.gov.sg'))).toBe(false);
  await page.route('https://images.data.gov.sg/**', (r) => r.fulfill({ contentType: 'image/png', body: tile() }));
  await page.route('https://api.data.gov.sg/**', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { items: [{ cameras: [{ camera_id: '2701', image: 'https://images.data.gov.sg/a.jpg', timestamp: new Date(NOW - 120_000).toISOString() }] }] } }));
  await page.goto('./?place=Johor%20Bahru&lat=1.4927&lon=103.7414&state=Johor');
  await expect(page.locator('#cameras figcaption')).toHaveText('Johor Causeway, 6 km away, at 2:03 pm');
  await expect(page.locator('#camera-credit')).toBeVisible();
});

test('a phone shows the map before the ground checks, without much scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.locator('#past-note')).toHaveText('No rain seen here in the past 2 hours.');
  expect((await page.locator('#map').boundingBox())!.y).toBeLessThan(844);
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
