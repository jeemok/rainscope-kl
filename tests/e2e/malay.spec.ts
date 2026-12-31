import { expect, test, type Page } from '@playwright/test';
import { headline, open, rainAt } from './stubs';

/** Common English words that should never show on a Malay page. */
const ENGLISH = /\b(the|rain|dry|show|radar at|loading|checked|search|weather|play|zoom in|zoom out|away|no rain|until|issued|models|location|share this|close|your|and|warnings?)\b/i;

const words = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const skip = (n: Element | null) => !!n?.closest('script, style, [lang="en"], .leaflet-control-attribution');
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (!skip(walk.currentNode.parentElement)) out.push(walk.currentNode.textContent!);
  for (const n of document.querySelectorAll('[title], [aria-label], [alt], [placeholder]'))
    if (!skip(n)) for (const a of ['title', 'aria-label', 'alt', 'placeholder']) out.push(n.getAttribute(a) ?? '');
  return out.map((t) => t.trim()).filter((t) => t && !/^(EN, English|Penyumbang OpenStreetMap)$/i.test(t));
});
const span = { valid_from: '2026-12-30T12:00:00', valid_to: '2026-12-30T18:00:00' };
const warnings = [{ warning_issue: { issued: '2026-12-30T12:00:00', title_en: 'Thunderstorms Warning', title_bm: 'Amaran Ribut Petir' }, ...span, text_en: 'Expected over the states of Penang', text_bm: 'Ribut petir dijangka di negeri Pulau Pinang' }];
const PENANG = 'ms/?place=Bayan+Lepas&lat=5.2946&lon=100.2659&state=Penang';

test('the whole page is in Malay', async ({ page }) => {
  await open(page, { wetFrom: 2, warnings }, PENANG);
  await expect(headline(page)).toHaveText('Kini kering, hujan dijangka 3–4 petang');
  await expect(page).toHaveTitle('Bayan Lepas: hujan akan turun? | RainScope');
  await expect(page.locator('#alert')).toContainText('Amaran MET Malaysia yang menyebut Pulau Pinang: ribut petir.');
  await expect(page.locator('#warnings')).toContainText('Ribut petir dijangka di negeri Pulau Pinang');
  expect((await words(page)).filter((t) => ENGLISH.test(t))).toEqual([]);
});

test('problems are explained in Malay', async ({ page }) => {
  await open(page, { fail: ['radar', 'forecast', 'warnings', 'search'] }, 'ms/');
  await expect(headline(page)).toHaveText('Belum dapat dipastikan');
  await expect(page.locator('#warnings')).toContainText('Kami tidak dapat menyemak amaran');
  await page.locator('#query').fill('Bangsar');
  await page.keyboard.press('Enter');
  await expect(page.locator('#results')).toContainText('Carian tidak berfungsi');
  expect((await words(page)).filter((t) => ENGLISH.test(t))).toEqual([]);
});

test('switching language keeps the place', async ({ page }) => {
  await open(page, { radarTile: rainAt(39, 226) });
  await page.getByLabel('Town, venue or postcode').fill('50450');
  await page.keyboard.press('Enter');
  await expect(page.locator('#place')).toHaveText('50450');
  await page.getByRole('link', { name: 'BM, Bahasa Melayu' }).click();
  await expect(page).toHaveURL(/\/rainscope-kl\/ms\/\?place=50450/);
  await expect(page.locator('#place')).toHaveText('50450');
  await expect(page.locator('h1')).toHaveText('50450: hujan akan turun?');
  await page.getByRole('link', { name: 'EN, English' }).click();
  await expect(page.locator('h1')).toHaveText('50450: will it rain soon?');
});

for (const path of ['ms/', 'ms/bila-musim-hujan-di-malaysia/'])
  test(`/${path} fits a narrow phone`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    if (path === 'ms/') {
      await open(page, { wetFrom: 0 }, path);
      const brand = (await page.locator('.brand a').boundingBox())!;
      const locate = (await page.locator('#locate').boundingBox())!;
      expect(brand.x + brand.width).toBeLessThanOrEqual(locate.x);
    } else await page.goto(baseURL + path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
