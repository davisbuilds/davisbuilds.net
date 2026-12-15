import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const ESSAY = '/writing/published-essay/';
const MARKER = 'UNPUBLISHED-FIXTURE-MARKER';

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

test.describe('essay page', () => {
  test('shows the metadata block', async ({ page }) => {
    await page.goto(ESSAY);
    const meta = page.locator('dl.meta');
    for (const [dt, dd] of [
      ['Created', '2026-01-12'], ['Published', '2026-02-20'], ['Updated', '2026-03-04'], ['Status', 'draft'], ['Confidence', 'likely'],
      ['Importance', '6 / 10'], ['Length', /^[\d,]+ words · \d+ min$/], ['Also on', 'example.com'],
    ] as const) {
      await expect(meta.locator('div', { has: page.locator('dt', { hasText: dt }) }).locator('dd')).toHaveText(dd);
    }
    await expect(meta.locator('dt', { hasText: 'Written' })).toHaveCount(0);
    const alsoOn = meta.locator('div', { has: page.locator('dt', { hasText: 'Also on' }) });
    expect((await alsoOn.boundingBox())!.width).toBeGreaterThan((await meta.boundingBox())!.width * 0.9);
    await expect(page.locator('.doc-head')).not.toContainText(/Doc W-\d+|by hand/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://davisbuilds.net/writing/published-essay/');
  });

  test('margin notes sit beside their paragraph on wide screens and light up from their marker', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(ESSAY);
    const ref = page.locator('a.ref[href="#sn-drift"]');
    const note = page.locator('aside#sn-drift');
    await expect(note).toContainText('Two scales that agree');
    await expect(page.locator('section[data-footnotes]')).toHaveCount(0);
    const para = page.locator('#prose > p', { has: ref });
    const [p, n] = [await para.boundingBox(), await note.boundingBox()];
    expect(n!.x).toBeGreaterThan(p!.x + p!.width);
    expect(Math.abs(n!.y - p!.y)).toBeLessThan(p!.height);
    await ref.hover();
    await expect(note).toHaveClass(/\blit\b/);
  });

  test('a note cited only from inside another note follows it, and its marker lights it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(ESSAY);
    const nested = page.locator('aside#sn-mounting');
    await expect(nested).toContainText('cited only from inside another note');
    await expect(page.locator('aside#sn-hysteresis + aside#sn-mounting')).toHaveCount(1);
    const ref = page.locator('aside#sn-hysteresis a.ref[href="#sn-mounting"]');
    await expect(ref).toHaveCount(1);
    await expect(page.locator('[href^="#user-content-fn"]')).toHaveCount(0);
    await ref.hover();
    await expect(nested).toHaveClass(/\blit\b/);
  });

  test('below the breakpoint, margin notes become inline after their paragraph', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ESSAY);
    const para = page.locator('#prose > p', { has: page.locator('a.ref[href="#sn-drift"]') });
    const [p, n] = [await para.boundingBox(), await page.locator('aside#sn-drift').boundingBox()];
    expect(n!.y).toBeGreaterThanOrEqual(p!.y + p!.height);
    expect(Math.abs(n!.x - p!.x)).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test('the reading ruler tracks scroll through the essay body', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(ESSAY);
    const ruler = page.locator('#ruler');
    await expect(ruler).toBeVisible();
    await expect(ruler).toHaveAttribute('data-progress', '0.000');
    await page.evaluate(() => {
      const r = document.getElementById('prose')!.getBoundingClientRect();
      scrollTo(0, scrollY + r.top + r.height / 2 - innerHeight / 2);
    });
    await expect.poll(async () => Number(await ruler.getAttribute('data-progress'))).toBeGreaterThanOrEqual(0.4);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(ruler).toHaveAttribute('data-progress', '1.000');
    await expect(page.locator('#ruler-pos')).toHaveText(/^([\d,]+) \/ \1 words$/);
  });

  test('the palette lists the published essay', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('/');
    await page.locator('#pal-q').fill('bench');
    await expect(page.locator('#pal-list')).toContainText('Calibrating a Bench Scale');
  });
});

test.describe('writing cards', () => {
  test('status filters show matching essays and an empty state', async ({ page }) => {
    await page.goto('/writing/');
    const rows = page.locator('#reg-all > .essay-card');
    await expect(rows).toHaveCount(1);
    await page.getByRole('button', { name: 'notes', exact: true }).click();
    await expect(rows.first()).toBeHidden();
    await expect(page.locator('#reg-empty')).toBeVisible();
    await page.getByRole('button', { name: 'draft', exact: true }).click();
    await expect(rows.first()).toBeVisible();
    await expect(page.locator('#reg-empty')).toBeHidden();
    await expect(page.getByRole('button', { name: 'draft', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`a selected filter keeps its label readable in ${colorScheme} mode, hovered or not`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('/writing/');
      const contrast = (name: string) =>
        page.getByRole('button', { name, exact: true }).evaluate((el) => {
          const rgb = (c: string) => c.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
          const lum = (c: string) =>
            rgb(c).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
          const s = getComputedStyle(el);
          const [hi, lo] = [lum(s.color), lum(s.backgroundColor)].sort((a, b) => b - a);
          return (hi + 0.05) / (lo + 0.05);
        });
      for (const name of ['All', 'draft']) {
        const button = page.getByRole('button', { name, exact: true });
        await button.click();
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        expect(await contrast(name), `${name} pressed and hovered`).toBeGreaterThanOrEqual(4.5);
        await page.mouse.move(0, 0);
        expect(await contrast(name), `${name} pressed`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  test('the latest essay is a featured card with a readout and opens on click', async ({ page }) => {
    await page.goto('/writing/');
    const card = page.locator('#reg-all > .essay-card').first();
    await expect(card).toHaveClass(/featured/);
    await expect(card).not.toContainText(/W-\d+/);
    await expect(card.locator('.essay-readout dt')).toHaveText(['Words', 'Read', 'Importance', 'Updated']);
    await expect(card).not.toContainText(/written by/i);
    const meta = (await card.locator('.essay-card-meta').boundingBox())!;
    await page.mouse.click(meta.x + meta.width / 2, meta.y + meta.height / 2);
    await expect(page).toHaveURL(/\/writing\/[^/]+\/$/);
  });

  test('the status chip sits on the meta row, below the title', async ({ page }) => {
    await page.goto('/writing/');
    const card = page.locator('#reg-all > .essay-card').first();
    const chip = (await card.locator('.essay-card-meta .chip').boundingBox())!;
    const time = (await card.locator('.essay-card-meta time').boundingBox())!;
    const title = (await card.locator('h3').boundingBox())!;
    expect(chip.y).toBeGreaterThan(title.y + title.height);
    expect(Math.abs(chip.y + chip.height / 2 - (time.y + time.height / 2))).toBeLessThanOrEqual(2);
  });

  test('the intro fits on two lines at laptop width', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/writing/');
    const lines = await page.locator('.page-intro').evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    });
    expect(lines).toBe(2);
  });

  test('has no horizontal page scroll at 390 px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/writing/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the cards list every essay and the essay is complete', async ({ page }) => {
    await page.goto('/writing/');
    await expect(page.locator('[data-filters]')).toBeHidden();
    const cards = page.locator('#reg-all > .essay-card');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toBeVisible();
    await expect(cards.first().locator('.essay-card-meta time')).toHaveText('2026-02-20');
    await page.goto(ESSAY);
    await expect(page.locator('#prose')).toContainText('That is the end of the fixture essay.');
    await expect(page.locator('aside#sn-hysteresis')).toBeVisible();
    await expect(page.locator('#ruler')).toBeHidden();
  });
});

test.describe('feeds and unpublished essays (asserted on dist/)', () => {
  const dist = join(process.cwd(), 'dist');

  test('control: the marker is in the unpublished fixture, so its absence below means something', () => {
    expect(readFileSync('tests/fixtures/writing/unpublished-essay.md', 'utf8')).toContain(MARKER);
  });

  test('the unpublished essay produces no page, feed item, or sitemap URL', () => {
    const all = files(dist);
    expect(all.some((f) => f.includes('unpublished-essay'))).toBe(false);
    const hits = all.filter((f) => /\.(html|xml|txt|json|js|md)$/.test(f) && readFileSync(f, 'utf8').includes(MARKER));
    expect(hits).toEqual([]);
    expect(readFileSync(join(dist, 'sitemap-0.xml'), 'utf8')).not.toContain('unpublished');
  });

  test('neither the essay page nor its Markdown copy carries an HTML comment', () => {
    const page = readFileSync(join(dist, 'writing/published-essay/index.html'), 'utf8');
    const prose = page.slice(page.indexOf('id="prose"'));
    expect(prose).toContain('That is the end of the fixture essay.');
    expect(prose).not.toContain('<!--');
    expect(readFileSync(join(dist, 'writing/published-essay.md'), 'utf8')).not.toContain('<!--');
  });

  test('the RSS feed has exactly the published essay', () => {
    const rss = readFileSync(join(dist, 'rss.xml'), 'utf8');
    expect(rss.match(/<item>/g)).toHaveLength(1);
    expect(rss).toContain('<link>https://davisbuilds.net/writing/published-essay/</link>');
    expect(rss).not.toContain('Unpublished Fixture');
    expect(rss).toContain('<pubDate>Fri, 20 Feb 2026 00:00:00 GMT</pubDate>');
  });

  test('the sitemap lists the essay and robots.txt points at the sitemap', () => {
    expect(readFileSync(join(dist, 'sitemap-0.xml'), 'utf8')).toContain('https://davisbuilds.net/writing/published-essay/');
    expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).toContain('Sitemap: https://davisbuilds.net/sitemap-index.xml');
  });

  test('every page advertises the feed', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('href', '/rss.xml');
  });
});

test.describe('subscribe line', () => {
  for (const [where, path, after] of [['the end of an essay', ESSAY, '#prose'], ['Writing, after the metadata', '/writing/', '.legend-grid']] as const) {
    test(`sits at ${where} and links Substack's signup page and the feed`, async ({ page }) => {
      await page.goto(path);
      const line = page.locator('aside.subscribe');
      await expect(line).toHaveCount(1);
      await expect(line.locator('a', { hasText: 'Subscribe on Substack' })).toHaveAttribute('href', 'https://davisbuilds.substack.com/subscribe');
      await expect(line.locator('a', { hasText: 'Subscribe on Substack' })).toHaveAttribute('target', '_blank');
      await expect(line.locator('a', { hasText: 'RSS' })).toHaveAttribute('href', '/rss.xml');
      const below = await page.evaluate((sel) => {
        const a = document.querySelector(sel)!.getBoundingClientRect();
        const b = document.querySelector('aside.subscribe')!.getBoundingClientRect();
        return b.top >= a.bottom;
      }, after);
      expect(below).toBe(true);
    });
  }
});
