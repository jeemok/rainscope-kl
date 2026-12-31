import { expect, test, type Page } from '@playwright/test';

const LIVE = 'https://jeemok.github.io';
const PAGES = ['', 'ms/', 'when-does-it-rain-in-malaysia/', 'ms/bila-musim-hujan-di-malaysia/'];

/** Serves the built site at its live address, with Cloudflare and every other outside service stubbed. */
async function visit(page: Page, path: string, extra: Record<string, unknown> = {}, host = LIVE) {
  const loads: string[] = [];
  await page.addInitScript((props) => { for (const [k, v] of Object.entries(props)) Object.defineProperty(Navigator.prototype, k, { get: () => v, configurable: true }); }, { webdriver: false, ...extra });
  await page.route(/^https:/, (r) => r.abort());
  await page.route(`${LIVE}/**`, async (r) => r.fulfill({ response: await r.fetch({ url: r.request().url().replace(LIVE, 'http://localhost:4173') }) }));
  await page.route('https://static.cloudflareinsights.com/**', (r) => { loads.push(r.request().url()); return r.fulfill({ contentType: 'text/javascript', body: '' }); });
  await page.goto(`${host}/rainscope-kl/${path}`, { waitUntil: 'networkidle' });
  return loads;
}

for (const path of PAGES)
  test(`Cloudflare is loaded once on /${path}`, async ({ page }) => {
    expect(await visit(page, path)).toHaveLength(1);
    const script = page.locator('script[data-cf-beacon]');
    await expect(script).toHaveAttribute('type', 'module');
    expect(JSON.parse((await script.getAttribute('data-cf-beacon'))!)).toEqual({ token: expect.stringMatching(/^[0-9a-f]{32}$/), spa: false });
    await expect(page.locator('footer')).toContainText('Cloudflare Web Analytics');
  });

for (const [who, extra] of [['asks not to be tracked', { doNotTrack: '1' }], ['sends a privacy signal', { globalPrivacyControl: true }], ['is automated', { webdriver: true }]] as const)
  test(`Cloudflare is never loaded when the browser ${who}`, async ({ page }) => {
    for (const path of ['', 'when-does-it-rain-in-malaysia/']) {
      expect(await visit(page, path, extra)).toEqual([]);
      await expect(page.locator('script[data-cf-beacon]')).toHaveCount(0);
    }
  });

test('Cloudflare is never loaded away from the live site', async ({ page }) => {
  expect(await visit(page, '', {}, 'http://localhost:4173')).toEqual([]);
});
