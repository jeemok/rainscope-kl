import { expect, test } from '@playwright/test';
import { headline, open } from './stubs';

const SITE = 'https://jeemok.github.io/rainscope-kl/';
const pages = [['', SITE], ['when-does-it-rain-in-malaysia/', `${SITE}when-does-it-rain-in-malaysia/`]] as const;

for (const [path, url] of pages)
  test(`search engines can read /${path} without JavaScript`, async ({ browser, baseURL }) => {
    const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
    await page.goto(baseURL + path);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toContainText(/rain/i);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', url);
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
