import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const RUNS_DIR = 'tests/fixtures/oneshots/runs';
const MANIFESTS = readdirSync(RUNS_DIR).filter((d) => existsSync(path.join(RUNS_DIR, d, 'run.toml')));

const MOVED = new Set((JSON.parse(readFileSync('tests/fixtures/games/games.json', 'utf8')) as { games: { slug: string }[] }).games.map((g) => g.slug));
const LISTED = MANIFESTS.filter((m) => !MOVED.has(m));

// WHY: Chromium reports CSP-blocked requests even when they never leave the browser.
function offsite(page: Page) {
  const attempted = new Set<string>();
  const stoppedByCsp = new Set<string>();
  const isOffsite = (url: string) => {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== 'localhost';
  };
  page.on('request', (req) => { if (isOffsite(req.url())) attempted.add(req.url()); });
  page.on('requestfailed', (req) => { if (isOffsite(req.url()) && req.failure()?.errorText === 'csp') stoppedByCsp.add(req.url()); });
  return {
    attempted: () => [...attempted].sort(),
    stopped: () => [...stoppedByCsp].sort(),
    left: () => [...attempted].filter((u) => !stoppedByCsp.has(u)).sort(),
  };
}

const frameFor = (page: Page, slug: string) => page.frames().find((f) => f.url().includes(`/oneshots/${slug}/files/`));

test.describe('Oneshots index', () => {
  test('the Autonomy plot precedes the run figures and filters', async ({ page }) => {
    await page.goto('/oneshots/');
    const plot = page.locator('#plot');
    await expect(plot).toBeVisible();
    const order = await plot.evaluate((el) => {
      const cards = document.querySelector('.runs')!;
      const filters = document.querySelector('[data-run-filters]')!;
      return {
        beforeCards: Boolean(el.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING),
        beforeFilters: Boolean(el.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING),
        bottom: el.getBoundingClientRect().bottom,
        cardsTop: cards.getBoundingClientRect().top,
      };
    });
    expect(order.beforeCards).toBe(true);
    expect(order.beforeFilters).toBe(true);
    expect(order.bottom).toBeLessThan(order.cardsTop);
  });

  test('one card per manifest, every figure loaded or a placeholder plate', async ({ page }) => {
    await page.goto('/oneshots/');
    const cards = page.locator('.runs .run');
    await expect(cards).toHaveCount(LISTED.length);
    for (const img of await page.locator('.runs .run img').all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThanOrEqual(300);
    }
    await expect(page.locator('.run[data-runnable] .placeholder')).toHaveCount(1);
  });

  test('headline numbers come from the manifests', async ({ page }) => {
    await page.goto('/oneshots/');
    const tile = (label: string) => page.locator('.tile', { has: page.locator('.label', { hasText: label }) }).locator('.v');
    await expect(tile('Runs')).toHaveText(String(MANIFESTS.length));
    await expect(tile('Median human turns')).toHaveText('1');
    await expect(tile('Longest run')).toHaveText('10 h');
    await expect(page.locator('#plot .pt')).toHaveCount(3);
  });

  test('hovering a plot point shows a tooltip beside it, and leaving hides it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/oneshots/');
    const tip = page.locator('.plot-tip');
    await expect(tip).toBeHidden();
    await expect(page.locator('.chart-cap')).not.toContainText('Hover a point');
    for (const pt of await page.locator('#plot .pt').all()) {
      const dot = pt.locator('circle.dot');
      await dot.hover();
      await expect(tip).toBeVisible();
      await expect(tip).toContainText((await pt.getAttribute('data-title'))!);
      await expect(tip).toContainText(/human turns?/);
      const d = (await dot.boundingBox())!, t = (await tip.boundingBox())!;
      const gap = Math.max(t.x - (d.x + d.width), d.x - (t.x + t.width), t.y - (d.y + d.height), d.y - (t.y + t.height));
      expect(gap).toBeLessThanOrEqual(16);
      const w = (await page.locator('#plot').locator('xpath=..').boundingBox())!;
      expect(t.x).toBeGreaterThanOrEqual(w.x);
      expect(t.x + t.width).toBeLessThanOrEqual(w.x + w.width + 1);
    }
    await page.mouse.move(5, 5);
    await expect(tip).toBeHidden();
  });

  test('filters narrow the cards, and "Runs here" shows the runnable ones', async ({ page }) => {
    await page.goto('/oneshots/');
    await page.getByRole('button', { name: 'Runs here' }).click();
    await expect(page.locator('.runs .run:visible')).toHaveCount(3);
    await page.getByRole('button', { name: 'Long-horizon' }).click();
    await expect(page.locator('.runs .run:visible')).toHaveCount(2);
  });

  test('has no horizontal page scroll at 390 px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const url of ['/oneshots/', '/oneshots/fixture-demo/', '/oneshots/fixture-film/']) {
      await page.goto(url);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), url).toBeLessThanOrEqual(0);
    }
  });

  test('at 390 px the autonomy plot keeps readable labels and scrolls inside its own box', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/oneshots/');
    const plot = page.locator('#plot');
    const heights = await plot.locator('text').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    expect(heights.length).toBeGreaterThan(0);
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(9);
    const wrap = plot.locator('xpath=..');
    const fit = await wrap.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, overflow: getComputedStyle(el).overflowX }));
    expect(fit.scroll).toBeGreaterThan(fit.client);
    expect(fit.overflow).toBe('auto');
  });
});

test.describe('autonomy plot on a touch screen', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test('a tapped point keeps its tooltip after the finger lifts, and a tap elsewhere closes it', async ({ page }) => {
    await page.goto('/oneshots/');
    const pt = page.locator('#plot .pt').first();
    await pt.locator('circle.dot').scrollIntoViewIfNeeded();
    await pt.locator('circle.dot').tap();
    await page.waitForTimeout(300);
    await expect(page.locator('.plot-tip')).toBeVisible();
    await expect(page.locator('.plot-tip')).toContainText((await pt.getAttribute('data-title'))!);
    await page.locator('h1').tap();
    await expect(page.locator('.plot-tip')).toBeHidden();
  });
});

test.describe('runnable demos', () => {
  test('Run loads the demo in a scripts-only sandbox, with vendored d3, fonts and storage, and nothing offsite', async ({ page }) => {
    const hits = offsite(page);
    // WHY: The host's bot check blocks every request a sandboxed frame makes after
    // its page, so the page must be the only one.
    const fromFrame: string[] = [];
    page.on('request', (req) => { if (req.frame() !== page.mainFrame() && /^https?:/.test(req.url())) fromFrame.push(new URL(req.url()).pathname); });
    await page.goto('/oneshots/fixture-demo/');
    await expect(page.locator('.vendor-note')).toContainText('d3 7.8.5 (instead of cdnjs.cloudflare.com)');
    await page.getByRole('link', { name: '▶ Run it' }).click();
    const frame = page.locator('iframe.stage-frame');
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    await expect.poll(async () => (await frameFor(page, 'fixture-demo')?.locator('#status').textContent()) ?? '').toContain('{');
    const status = JSON.parse((await frameFor(page, 'fixture-demo')!.locator('#status').textContent())!);
    expect(status).toEqual({ d3: '7.8.5', doto: true, visits: '1' });
    expect(fromFrame).toEqual(['/oneshots/fixture-demo/files/index.html']);
    expect(hits.attempted()).toEqual([]);
  });

  test('a hostile demo cannot reach the page, the top window, a popup, or another host', async ({ page }) => {
    const hits = offsite(page);
    await page.goto('/oneshots/fixture-hostile/');
    const url = page.url();
    // WHY: The demo shows its results for half a second before it navigates its frame away, so read them from the console event, not by polling the frame.
    const marker = 'fixture-hostile results ';
    const reported = page.waitForEvent('console', { predicate: (m) => m.text().startsWith(marker), timeout: 10_000 });
    await page.getByRole('link', { name: '▶ Run it' }).click();
    const r = JSON.parse((await reported).text().slice(marker.length));
    expect(r.parentDom).toMatch(/^blocked/);
    expect(r.parentStorage).toMatch(/^blocked/);
    expect(r.popup).toBe('blocked');
    expect(r.fetch).toBe('blocked');
    expect(r.script).toBe('blocked');
    expect(r.image).toBe('blocked');
    // WHY: Allow both delayed navigation attempts to fire before checking that the embedding policy blocked them.
    await page.waitForTimeout(3_500);
    expect(page.frames().map((f) => f.url()).filter((u) => u.startsWith('http') && !u.includes('localhost'))).toEqual([]);
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => document.body.dataset.pwned)).toBeUndefined();
    expect(hits.stopped()).toEqual(expect.arrayContaining(['https://example.com/injected.js', 'https://example.com/pixel.png']));
    expect(hits.left()).toEqual([]);
  });

  test('on a phone, Run opens the full-screen page instead of the inline frame', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/oneshots/fixture-plain/');
    await page.getByRole('link', { name: '▶ Run it' }).click();
    await expect(page).toHaveURL(/\/oneshots\/fixture-plain\/play\/$/);
    const frame = page.locator('iframe');
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    const box = (await frame.boundingBox())!;
    expect(box.width).toBe(390);
    expect(box.height).toBeGreaterThan(844 * 0.85);
    await expect.poll(async () => (await frameFor(page, 'fixture-plain')?.locator('#hello').textContent()) ?? '').toBe('Plain fixture');
  });

  test('the full-screen page uses the same sandbox', async ({ page }) => {
    await page.goto('/oneshots/fixture-plain/play/');
    await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
    await expect.poll(async () => (await frameFor(page, 'fixture-plain')?.locator('#hello').textContent()) ?? '').toBe('Plain fixture');
  });

  test('the full-screen page has a main landmark holding the demo under a level-one heading', async ({ page }) => {
    await page.goto('/oneshots/fixture-plain/play/');
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('main').locator('iframe')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fixture Plain');
    await expect(page.getByRole('banner').getByRole('link', { name: /Fixture Plain/ })).toHaveAttribute('href', '/oneshots/fixture-plain/');
  });

  for (const [system, chosen] of [['light', 'dark'], ['dark', 'light']] as const) {
    test(`the full-screen page follows a ${chosen} theme chosen on the site over a ${system} system scheme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: system });
      await page.goto('/oneshots/fixture-plain/');
      const siteBg = async () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const systemBg = await siteBg();
      await page.locator('#theme-btn').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', chosen);
      const chosenBg = await siteBg();
      expect(chosenBg).not.toBe(systemBg);
      await page.goto('/oneshots/fixture-plain/play/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', chosen);
      expect(await siteBg()).toBe(chosenBg);
    });
  }

  test('the sandbox note claims only what the page\'s policy enforces', async ({ page }) => {
    await page.goto('/oneshots/fixture-plain/');
    await expect(page.locator('.stage-bar .label')).toHaveText('Runs in a sandbox: it can\'t touch this page, and its content policy blocks web requests to other sites.');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/oneshots/fixture-plain/play/');
    await expect(page.getByRole('banner')).toContainText('Sandboxed: no access to this page; web requests to other sites blocked');
    await expect(page.locator('body')).not.toContainText(/no network/i);
  });

  test('pipeline runs link published assets to the release and mark the rest unpublished', async ({ page }) => {
    await page.goto('/oneshots/fixture-film/');
    await expect(page.getByRole('link', { name: 'fixture_film.mp4' })).toHaveAttribute('href', 'https://example.com/oneshots/releases/download/run-fixture-film/fixture_film.mp4');
    await expect(page.locator('.assets li', { hasText: 'fixture_still.png' })).toContainText('not published yet');
    await page.goto('/oneshots/fixture-unreleased/');
    await expect(page.locator('section[aria-labelledby="h-outputs"] .folder-bar')).toContainText('not published yet');
  });

  test('a figure hugs its image and caption beside a taller neighbor', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/oneshots/fixture-film/');
    const figures = page.locator('.gallery figure');
    await expect(figures).toHaveCount(3);
    for (const img of await page.locator('.gallery img').all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    }
    const boxes = await figures.evaluateAll((els) => els.map((f) => ({
      top: f.getBoundingClientRect().top,
      height: f.getBoundingClientRect().height,
      image: f.querySelector('img')!.getBoundingClientRect().height,
      content: f.querySelector('figcaption')!.getBoundingClientRect().bottom - f.getBoundingClientRect().top,
    })));
    // WHY: A landscape hero beside a portrait close-up makes unintended height stretching observable.
    expect(boxes[0].top).toBe(boxes[1].top);
    expect(boxes[1].image).toBeGreaterThan(boxes[0].image + 100);
    for (const b of boxes) expect(b.height - b.content).toBeLessThanOrEqual(2);
  });

  test('an animated figure plays normally and holds a still frame with reduced motion', async ({ page }) => {
    const shown = async () => {
      await page.goto('/oneshots/fixture-unreleased/');
      const img = page.getByRole('img', { name: 'Fixture Unreleased: loop' });
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
      const src = await img.evaluate((el: HTMLImageElement) => el.currentSrc);
      return (await (await page.request.get(src)).body()).includes('ANMF');
    };
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    expect(await shown()).toBe(true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await shown()).toBe(false);
  });

  test('the brief stops at the after-delivery marker and says where the rest is', async ({ page }) => {
    await page.goto('/oneshots/fixture-film/');
    await expect(page.locator('pre.brief')).toContainText('Make a fixture film.');
    await expect(page.locator('pre.brief')).not.toContainText('Fixture follow-up');
    await expect(page.locator('.brief-later')).toContainText('full brief on GitHub');
    await expect(page.getByRole('link', { name: 'Brief on GitHub' })).toHaveAttribute('href', /\/runs\/fixture-film\/brief\.md$/);
    await page.goto('/oneshots/fixture-demo/');
    await expect(page.locator('pre.brief')).toBeVisible();
    await expect(page.locator('.brief-later')).toHaveCount(0);
  });

  test('briefs and curator notes render as text, never as markup', async ({ page }) => {
    await page.goto('/oneshots/fixture-film/');
    await expect(page.locator('pre.brief')).toContainText('<script>alert(1)</script> stays text.');
    await expect(page.locator('pre.brief script')).toHaveCount(0);
    await expect(page.locator('.curator')).toHaveText('A fixture curator note, shown as plain text.');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('every card shows, and Run links to the full-screen page', async ({ page }) => {
    await page.goto('/oneshots/');
    await expect(page.locator('[data-run-filters]')).toBeHidden();
    await expect(page.locator('.runs .run:visible')).toHaveCount(LISTED.length);
    await page.goto('/oneshots/fixture-demo/');
    await expect(page.getByRole('link', { name: '▶ Run it' })).toHaveAttribute('href', '/oneshots/fixture-demo/play/');
  });
});

// WHY: Link previews (X, Slack, iMessage) read these tags without running scripts,
// so they're checked in the served HTML, not the rendered page.
test.describe('link preview tags', () => {
  const meta = (html: string, attr: 'property' | 'name', key: string) =>
    html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1] ?? null;

  for (const path of ['/oneshots/fixture-demo/', '/oneshots/fixture-demo/play/', '/oneshots/fixture-film/']) {
    test(`${path} names its hero as a large card image that loads`, async ({ request }) => {
      const html = await (await request.get(path)).text();
      expect(meta(html, 'name', 'twitter:card')).toBe('summary_large_image');
      const image = meta(html, 'property', 'og:image');
      expect(image).toMatch(/^https:\/\/davisbuilds\.net\/_astro\/hero\.[^/]+\.jpg$/);
      expect(meta(html, 'property', 'og:image:width')).toBe('1200');
      expect(meta(html, 'property', 'og:image:height')).toBe('630');
      expect(meta(html, 'property', 'og:image:alt')).toBeTruthy();
      expect(meta(html, 'name', 'twitter:image:alt')).toBe(meta(html, 'property', 'og:image:alt'));
      expect(meta(html, 'property', 'og:title')).toBeTruthy();
      const res = await request.get(new URL(image!).pathname);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toBe('image/jpeg');
      expect((await res.body()).length).toBeLessThan(5 * 1024 * 1024);
    });
  }

  for (const path of ['/oneshots/fixture-plain/', '/now/']) {
    test(`${path} has no image, so it asks for the small card`, async ({ request }) => {
      const html = await (await request.get(path)).text();
      expect(meta(html, 'name', 'twitter:card')).toBe('summary');
      expect(meta(html, 'property', 'og:image')).toBeNull();
    });
  }
});
