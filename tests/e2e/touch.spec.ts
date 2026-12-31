import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { open } from './stubs';

/** The frozen test clock stops Leaflet removing old tiles, so look for the closest zoom on the page. */
const zoom = (page: Page) => page.locator('#map .base img').evaluateAll((tiles) => Math.max(...tiles.map((t) => Number((t as HTMLImageElement).src.split('/')[3]))));

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  let cdp: CDPSession;
  test.beforeEach(async ({ page }) => { cdp = await page.context().newCDPSession(page); });

  test('swiping on the map scrolls past it, and Waze appears', async ({ page }) => {
    await open(page);
    await page.evaluate(() => document.querySelector('#map')!.scrollIntoView({ block: 'center' }));
    const box = (await page.locator('#map').boundingBox())!;
    const before = await page.evaluate(() => scrollY);
    await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: box.y + 250, yDistance: -220, speed: 1500, gestureSourceType: 'touch' });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
    for (let i = 0; i < 8 && !(await page.locator('#waze iframe').count()); i++)
      await cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 600, yDistance: -400, speed: 1500, gestureSourceType: 'touch' });
    await expect(page.locator('#waze iframe')).toHaveCount(1);
  });

  test('a tap still picks a spot and two fingers still zoom', async ({ page }) => {
    await open(page);
    await page.evaluate(() => document.querySelector('#map')!.scrollIntoView({ block: 'center' }));
    await expect(page.getByText('Use two fingers to move the map.')).toBeVisible();
    const box = (await page.locator('#map').boundingBox())!;
    const before = await zoom(page);
    const y = box.y + 160;
    const fingers = (type: 'touchStart' | 'touchMove', spread: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: 195 - spread, y, id: 0 }, { x: 195 + spread, y, id: 1 }] });
    await fingers('touchStart', 20);
    for (let spread = 28; spread <= 100; spread += 8) { await fingers('touchMove', spread); await page.waitForTimeout(30); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => zoom(page)).toBeGreaterThan(before);
    await page.touchscreen.tap(230, box.y + 200);
    await expect(page.locator('#place')).toHaveText('Cheras');
  });
});

test('a mouse can still drag the map', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const pin = page.locator('.pin');
  const before = (await pin.boundingBox())!;
  await page.mouse.move(1000, 300);
  await page.mouse.down();
  await page.mouse.move(1080, 300, { steps: 5 });
  await page.mouse.up();
  expect((await pin.boundingBox())!.x).toBeGreaterThan(before.x + 40);
  await expect(page.getByText('Use two fingers to move the map.')).toBeHidden();
});
