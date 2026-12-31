import { expect, test } from '@playwright/test';
import { headline, open } from './stubs';

const SITE = 'https://jeemok.github.io/rainscope-kl/';
const pages = [['', SITE], ['when-does-it-rain-in-malaysia/', `${SITE}when-does-it-rain-in-malaysia/`], ['ms/', `${SITE}ms/`], ['ms/bila-musim-hujan-di-malaysia/', `${SITE}ms/bila-musim-hujan-di-malaysia/`]] as const;

for (const [path, url] of pages)
  test(`search engines can read /${path} without JavaScript`, async ({ browser, baseURL }) => {
    const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
    await page.goto(baseURL + path);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toContainText(/rain|hujan/i);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', url);
    const other = Object.fromEntries(await page.locator('link[hreflang]').evaluateAll((links) => links.filter((l) => l.tagName === 'LINK').map((l) => [(l as HTMLLinkElement).hreflang, (l as HTMLLinkElement).href])));
    const guide = /rain-in|musim/.test(path);
    const en = SITE + (guide ? 'when-does-it-rain-in-malaysia/' : '');
    expect(other).toEqual({ en, ms: `${SITE}ms/${guide ? 'bila-musim-hujan-di-malaysia/' : ''}`, 'x-default': en });
    expect(await page.locator('html').getAttribute('lang')).toBe(path.startsWith('ms/') ? 'ms' : 'en-MY');
    expect(await page.locator('meta[name=description]').getAttribute('content')).toMatch(/.{80,}/);
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
    expect(data['@context']).toBe('https://schema.org');
    const image = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect((await page.request.get(image!.replace(SITE, baseURL!))).headers()['content-type']).toBe('image/png');
  });

test('the sitemap lists exactly the public pages', async ({ request, baseURL }) => {
  const xml = await (await request.get(baseURL + 'sitemap.xml')).text();
  expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual(pages.map(([, url]) => url));
});

test('live answers stay out of titles and snippets', async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle('Will it rain soon? Malaysia rain radar and forecast | RainScope');
  await expect(page.locator('[data-nosnippet]').filter({ has: headline(page) })).toHaveCount(1);
  await open(page, {}, '?place=Ipoh&lat=4.5975&lon=101.0901&state=Perak');
  await expect(page).toHaveTitle('Ipoh: will it rain soon? | RainScope');
});

test('the guide links to a live check for a city', async ({ page, baseURL }) => {
  await page.goto(baseURL + 'when-does-it-rain-in-malaysia/');
  await expect(page.getByRole('link', { name: 'Kuching' })).toHaveAttribute('href', /\/rainscope-kl\/\?place=Kuching&lat=1\.5533/);
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('both guides have the same numbers', async ({ page, baseURL }) => {
  const numbers = async (path: string) => { await page.goto(baseURL + path); return page.locator('td').evaluateAll((cells) => cells.map((c) => c.textContent!.match(/[\d,]+/)![0] + c.className)); };
  const english = await numbers('when-does-it-rain-in-malaysia/');
  expect(english.length).toBe(15 * 3 + 2 * 15 * 13);
  expect(await numbers('ms/bila-musim-hujan-di-malaysia/')).toEqual(english);
  await expect(page.getByRole('link', { name: 'Kuching' })).toHaveAttribute('href', /^\/rainscope-kl\/ms\/\?place=Kuching/);
});
