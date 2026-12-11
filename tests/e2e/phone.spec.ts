import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const telemetry = readFileSync('tests/fixtures/telemetry/ok.json', 'utf8');

test.use({ viewport: { width: 390, height: 844 } });

const serveTelemetry = (page: Page) =>
  page.route('**/telemetry.json', (route) => route.fulfill({ contentType: 'application/json', body: telemetry }));

const fits = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) => els.map((el) => el.scrollWidth - el.clientWidth));

test.describe('phone layout', () => {
  test('tables stack instead of clipping', async ({ page }) => {
    for (const [path, selector] of [['/writing/', '.essay-cards'], ['/now/', '.reg-wrap'], ['/workshop/', '.spec-wrap']] as const) {
      await page.goto(path);
      const overflows = await fits(page, selector);
      expect(overflows.length, `${selector} on ${path}`).toBeGreaterThan(0);
      for (const overflow of overflows) expect(overflow, `${selector} on ${path}`).toBeLessThanOrEqual(0);
    }
  });

  test('the featured essay card stacks its readout under the text in two columns', async ({ page }) => {
    await page.goto('/writing/');
    const card = page.locator('.essay-card.featured');
    const body = (await card.locator('.essay-card-body').boundingBox())!;
    const readout = card.locator('.essay-readout');
    const box = (await readout.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(body.y + body.height);
    const tops = await readout.locator('dt').evaluateAll((dts) => dts.map((dt) => Math.round(dt.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(2);
  });

  test('the masthead drops the palette key and keeps every nav link', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-open-palette]')).toBeHidden();
    await expect(page.locator('.nav a')).toHaveCount(4);
    for (const link of await page.locator('.nav a').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(38);
  });

  test('Home keeps both bio paragraphs and OLED readout without height jump across tabs', async ({ page }) => {
    await serveTelemetry(page);
    await page.goto('/');
    await expect(page.locator('.hero > div > p:not(.sub)')).toHaveCount(2);
    for (const p of await page.locator('.hero > div > p:not(.sub)').all()) await expect(p).toBeVisible();
    const h0 = Math.round((await page.locator('.oled-screen').boundingBox())!.height);
    for (const tab of ['fleet', 'weekly', 'github']) {
      await page.locator(`[data-oled-tab="${tab}"]`).click();
      const h = Math.round((await page.locator('.oled-screen').boundingBox())!.height);
      expect(h).toBe(h0);
    }
  });

  test('the footer keeps title, revision, theme and icon links in a short block', async ({ page }) => {
    await page.goto('/');
    const block = page.locator('.titleblock');
    await expect(block.locator('.rev')).toBeVisible();
    await expect(block.locator('#theme-btn')).toBeVisible();
    await expect(block.locator('.links a')).toHaveCount(6);
    expect((await block.boundingBox())!.height).toBeLessThanOrEqual(220);
  });

  test('the Workshop schematics scroll sideways one plate at a time', async ({ page }) => {
    await page.goto('/workshop/');
    const plates = page.locator('.plates');
    const [scroll, client] = await plates.evaluate((el) => [el.scrollWidth, el.clientWidth]);
    expect(scroll).toBeGreaterThan(client * 3);
    expect(await plates.evaluate((el) => getComputedStyle(el).scrollSnapType)).toContain('x');
    const first = (await page.locator('.plate').first().boundingBox())!;
    expect(first.width).toBeGreaterThanOrEqual(280);
    expect(first.width).toBeLessThan(390);
  });
});

test.describe('touch screens', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('schematics run without a hover and nothing asks for one', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/workshop/');
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
    const running = () => page.evaluate(() => document.querySelectorAll('.plate .flow').length && document.getAnimations().filter((a) => a.playState === 'running' && (a as CSSAnimation).animationName === 'dash').length);
    await expect.poll(running).toBeGreaterThan(0);
    const section = page.locator('section[aria-labelledby="h-schematics"]');
    expect(await section.innerText()).not.toMatch(/hover/i);
  });
});
