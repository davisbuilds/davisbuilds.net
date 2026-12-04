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
    for (const [path, selector] of [['/', '.reg-wrap'], ['/writing/', '.reg-wrap'], ['/now/', '.reg-wrap'], ['/systems/', '.spec-wrap']] as const) {
      await page.goto(path);
      for (const overflow of await fits(page, selector)) expect(overflow, `${selector} on ${path}`).toBeLessThanOrEqual(0);
    }
  });

  test('stacked writing rows label the numbers that lost their column headers', async ({ page }) => {
    await page.goto('/writing/');
    const row = page.locator('.register tbody tr').first();
    const labels = await row.locator('td[data-label]').evaluateAll((tds) => tds.map((td) => getComputedStyle(td, '::before').content));
    expect(labels).toEqual(['"Confidence "', '"Importance "', '"Words "']);
  });

  test('the masthead drops the palette key and keeps every nav link', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-open-palette]')).toBeHidden();
    await expect(page.locator('.nav a')).toHaveCount(5);
    for (const link of await page.locator('.nav a').all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  });

  test('Home keeps both bio paragraphs and two runs', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.hero > div > p:not(.sub)')).toHaveCount(2);
    for (const p of await page.locator('.hero > div > p:not(.sub)').all()) await expect(p).toBeVisible();
    await expect(page.locator('.hero > div > .label').first()).toBeHidden();
    await expect(page.locator('.strip > a:visible')).toHaveCount(2);
  });

  test('telemetry tiles are compact rows that still show source and age', async ({ page }) => {
    await serveTelemetry(page);
    await page.goto('/');
    const tiles = page.locator('.telemetry .tile');
    await expect(tiles.first().locator('[data-value]')).not.toHaveClass(/unavailable/);
    for (const tile of await tiles.all()) {
      expect((await tile.boundingBox())!.height).toBeLessThanOrEqual(110);
      await expect(tile.locator('.src').first()).toBeVisible();
      await expect(tile.locator('[data-read]')).toBeVisible();
      const [label, value] = [(await tile.locator('.label').boundingBox())!, (await tile.locator('[data-value]').boundingBox())!];
      expect(value.x).toBeGreaterThan(label.x + label.width / 2);
    }
  });

  test('the footer keeps title, revision, theme and links in a short block', async ({ page }) => {
    await page.goto('/');
    const block = page.locator('.titleblock');
    await expect(block.locator('.rev')).toBeVisible();
    await expect(block.locator('#theme-btn')).toBeVisible();
    await expect(block.locator('.links a')).toHaveCount(5);
    await expect(block.locator('.status-cell')).toBeHidden();
    expect((await block.boundingBox())!.height).toBeLessThanOrEqual(260);
  });

  test('the Systems drawings scroll sideways one plate at a time', async ({ page }) => {
    await page.goto('/systems/');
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

  test('drawings run without a hover and the hint does not ask for one', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/systems/');
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
    const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a as CSSAnimation).animationName === 'dash').length);
    await expect.poll(running).toBeGreaterThan(0);
    const head = page.locator('.sec-head', { has: page.getByRole('heading', { name: 'Drawings' }) });
    expect(await head.innerText()).not.toMatch(/hover/i);
  });
});
