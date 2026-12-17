import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const FIXTURES = JSON.parse(readFileSync('tests/fixtures/games/games.json', 'utf8')) as { games: { slug: string; repo: string; play: string; length: string; tagline: string }[] };
const GAME = FIXTURES.games[0];

const frameFor = (page: Page, slug: string) => page.frames().find((f) => f.url().includes(`/games/${slug}/files/`));

test.describe('Games index', () => {
  test('one card per game: a looping clip of play, its tagline and facts, and links to play and source', async ({ page }) => {
    await page.goto('/games/');
    await expect(page.locator('.masthead .nav a[aria-current="page"]')).toHaveText('Games');
    const card = page.locator('.games .game');
    await expect(card).toHaveCount(FIXTURES.games.length);
    const video = card.locator('video');
    await expect(video).toHaveAttribute('src', `/games/${GAME.slug}/clip.mp4`);
    for (const attr of ['muted', 'loop', 'playsinline']) await expect(video).toHaveAttribute(attr, '');
    await expect(video).toHaveAttribute('poster', /\.(webp|jpg|png)$/);
    await expect(video).not.toHaveAttribute('controls');
    await expect(card.locator('.body > p')).toHaveText(GAME.tagline);
    await expect(card.locator('dd')).toContainText([GAME.play, GAME.length, '2026-12-12']);
    await expect(card.getByRole('link', { name: 'Play →' })).toHaveAttribute('href', `/games/${GAME.slug}/`);
    await expect(card.getByRole('link', { name: /Source/ })).toHaveAttribute('href', GAME.repo);
  });

  test('the clip plays while on screen', async ({ page }) => {
    await page.goto('/games/');
    await expect.poll(() => page.locator('.game video').evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0)).toBe(true);
  });

  test('with reduced motion the clip stays on its poster', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/games/');
    await page.waitForTimeout(800);
    expect(await page.locator('.game video').evaluate((v: HTMLVideoElement) => v.paused && v.currentTime === 0)).toBe(true);
  });
});

test.describe('Game page', () => {
  test('is the game itself: its subtitle, details and sandboxed play area, and nothing from the run', async ({ page }) => {
    await page.goto(`/games/${GAME.slug}/`);
    await expect(page.getByRole('link', { name: '← Games' })).toHaveAttribute('href', '/games/');
    await expect(page.locator('.doc-head .dek')).toHaveText(GAME.tagline);
    await expect(page.locator('.run-page > section')).toHaveCount(1);
    const play = page.locator('.run-page > section');
    await expect(play.locator('.folder-path')).toHaveText(`~/games/${GAME.slug}/play`);
    await expect(play.getByRole('link', { name: 'Full screen ↗', exact: true })).toHaveAttribute('href', `/games/${GAME.slug}/play/`);
    await expect(page.getByRole('link', { name: 'Open full screen ↗' })).toHaveAttribute('href', `/games/${GAME.slug}/play/`);
    await page.getByRole('link', { name: '▶ Run it' }).click();
    await expect.poll(() => frameFor(page, GAME.slug)?.url() ?? '').toContain(`/games/${GAME.slug}/files/index.html`);
    await expect(page.locator(`iframe[src="/games/${GAME.slug}/files/index.html"]`)).toHaveAttribute('sandbox', 'allow-scripts');
    await expect(page.locator('main')).not.toContainText('Claude Fable 5.2');
  });

  test('the full-screen page runs the game and links back to its page', async ({ page }) => {
    await page.goto(`/games/${GAME.slug}/play/`);
    await expect(page.getByRole('link', { name: /Fixture Game/ })).toHaveAttribute('href', `/games/${GAME.slug}/`);
    await expect.poll(() => frameFor(page, GAME.slug)?.url() ?? '').toContain(`/games/${GAME.slug}/files/index.html`);
  });
});

test.describe('a run that moved to Games', () => {
  test('leaves the oneshots list but keeps its plot point, which links to the game', async ({ page }) => {
    await page.goto('/oneshots/');
    await expect(page.locator(`.runs .run a[href="/oneshots/${GAME.slug}/"]`)).toHaveCount(0);
    await expect(page.locator('.runs-note a[href="/games/"]')).toBeVisible();
    await expect(page.locator(`#plot .pt[data-title="Fixture Game"]`)).toHaveCount(1);
    const links = await page.locator('#plot a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(links).toContain(`/games/${GAME.slug}/`);
    expect(links.filter((h) => h !== `/games/${GAME.slug}/`).every((h) => /^\/oneshots\/[\w-]+\/$/.test(h ?? ''))).toBe(true);
  });

  test('every plot point opens its page, by pointer or keyboard', async ({ page }) => {
    await page.goto('/oneshots/');
    const point = page.locator('#plot a', { has: page.locator('[data-title="Fixture Game"]') });
    await point.focus();
    await expect(page.locator('#plot-tip')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/games/${GAME.slug}/$`));
  });

  for (const from of [`/oneshots/${GAME.slug}/`, `/oneshots/${GAME.slug}/play/`]) {
    test(`${from} redirects to the game page`, async ({ page }) => {
      await page.goto(from);
      await expect(page).toHaveURL(new RegExp(`/games/${GAME.slug}/$`));
    });
  }

  test('the old oneshot demo files are not published', async ({ request }) => {
    expect((await request.get(`/oneshots/${GAME.slug}/files/index.html`)).status()).toBe(404);
    expect((await request.get(`/games/${GAME.slug}/files/index.html`)).status()).toBe(200);
  });

  test('the palette and llms.txt point to the game page', async ({ page, request }) => {
    const body = await (await request.get('/llms.txt')).text();
    expect(body).toContain('\n## Games\n');
    expect(body).toContain(`(https://davisbuilds.net/games/${GAME.slug}/)`);
    expect(body).not.toContain(`/oneshots/${GAME.slug}/`);
    await page.goto('/404');
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('#pal-q').fill('Fixture Game');
    await expect(page.locator('#pal-list [role="option"]').first()).toContainText('Fixture Game');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/games/${GAME.slug}/$`));
  });
});

test('the masthead lists Games between Oneshots and Now', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.masthead .nav a')).toHaveText(['Writing', 'Guides', 'Workshop', 'Oneshots', 'Games', 'Now']);
});
