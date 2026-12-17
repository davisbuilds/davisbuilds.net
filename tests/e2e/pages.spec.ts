import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { REVISIONS } from '../../src/data/now';

const RUNS_DIR = 'tests/fixtures/oneshots/runs';
const MANIFESTS = readdirSync(RUNS_DIR).filter((d) => existsSync(join(RUNS_DIR, d, 'run.toml')));
const MOVED = new Set((JSON.parse(readFileSync('tests/fixtures/games/games.json', 'utf8')) as { games: { slug: string }[] }).games.map((g) => g.slug));
const LISTED = MANIFESTS.filter((m) => !MOVED.has(m));

test.describe('Home', () => {
  test('readouts say "unavailable" until telemetry is published, never a number', async ({ page }) => {
    await page.goto('/');
    const readouts = page.locator('[data-readout]');
    expect(await readouts.count()).toBeGreaterThanOrEqual(6);
    for (const r of await readouts.all()) {
      await expect(r).toContainText('unavailable');
    }
    for (const v of await page.locator('[data-readout] [data-value]').all()) await expect(v).not.toHaveText(/\d/);
  });

  test('the workshop patchbay, oneshots cartridge bay, and writing card come from site data', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.system .lane .part')).toHaveCount(6);
    await page.locator('[data-pad-name="agentmonitor"]').click();
    await expect(page.locator('[data-pad-spec]')).toContainText('agentmonitor');

    const hrefs = await page.locator('[data-vp]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs).toEqual(['/oneshots/fixture-demo/', '/oneshots/fixture-hostile/', '/oneshots/fixture-film/', '/oneshots/fixture-plain/']);
    await page.locator('[data-cart-tab="3"]').click();
    await expect(page.locator('[data-vp="3"] .placeholder')).toHaveText('No figure recorded');

    await expect(page.locator('.essay-box')).toContainText('Calibrating a Bench Scale');
    await expect(page.locator('.essay-box .essay-readout dt')).toHaveText(['Words', 'Read', 'Importance', 'Updated']);
    await expect(page.locator('.essay-box')).not.toContainText(/written by/i);
    const [writing, now] = await Promise.all(['h-writing', 'h-now'].map(async (id) => (await page.locator(`[aria-labelledby="${id}"]`).boundingBox())!));
    expect(Math.abs(writing.width - now.width)).toBeLessThan(2);
  });

  for (const width of [950, 1100, 1280, 390]) {
    test(`the Home essay readout fits every field in its column at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      const fields = page.locator('.essay-box .essay-readout > div');
      expect(await fields.count()).toBe(4);
      const overflow = await fields.evaluateAll((divs) => divs.map((d) => d.querySelector('dd')!.scrollWidth - d.clientWidth));
      for (const o of overflow) expect(o).toBeLessThanOrEqual(0);
    });
  }

  test('control: with motion allowed, the wires on the harness bus pulse', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const flows = await page.evaluate(() => document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'flow' && a.playState === 'running').length);
    expect(flows).toBe(2);
  });
});

test.describe('Now', () => {
  test('the Writing row names the latest published essay, and the history lists every revision', async ({ page }) => {
    await page.goto('/now/');
    await expect(page.locator('.now-grid .kv-row', { hasText: 'Writing' }).locator('a')).toHaveText('Calibrating a Bench Scale');
    await expect(page.locator('.register tbody tr td.m:first-child')).toHaveText(REVISIONS.map((r) => r.rev));
  });
});

test.describe('llms.txt', () => {
  test('follows the format and lists exactly the published essay and every run', async ({ request }) => {
    const res = await request.get('/llms.txt');
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toMatch(/^# Davis Gee\n\n> \S/);
    for (const h of ['## Writing', '## Guides', '## Oneshots', '## Games', '## Workshop', '## Pages']) expect(body).toContain(`\n${h}\n`);
    const essayLinks = body.match(/\]\(https:\/\/davisbuilds\.net\/writing\/[^)]+\.md\)/g) ?? [];
    expect(essayLinks).toEqual(['](https://davisbuilds.net/writing/published-essay.md)']);
    const runLinks = body.match(/\]\(https:\/\/davisbuilds\.net\/oneshots\/[\w-]+\/\)/g) ?? [];
    expect(runLinks.length).toBe(LISTED.length);
    expect(body).not.toContain('UNPUBLISHED-FIXTURE-MARKER');
    expect(body).not.toContain('Unpublished Fixture');
  });

  test('manifest text is escaped, so a summary cannot add a link or markup', async ({ request }) => {
    const body = await (await request.get('/llms.txt')).text();
    const line = body.split('\n').find((l) => l.includes('/oneshots/fixture-hostile/'))!;
    expect(line).toContain('carries \\[a link\\]\\(https://example.com/phish\\) and \\*emphasis\\*.');
    expect(body).not.toContain('](https://example.com/phish)');
  });

  test('each published essay is served as Markdown, and the unpublished one is not', async ({ request }) => {
    const md = await request.get('/writing/published-essay.md');
    expect(md.status()).toBe(200);
    const text = await md.text();
    expect(text).toMatch(/^# Calibrating a Bench Scale\n/);
    expect(text).toContain('- Published: 2026-02-20');
    expect(text).toContain('- Canonical: https://davisbuilds.net/writing/published-essay/');
    expect(text).not.toContain('- Written:');
    expect(text).toContain('A bench scale reads a load cell, converts the signal, and shows a number.');
    expect((await request.get('/writing/unpublished-essay.md')).status()).toBe(404);
  });
});
