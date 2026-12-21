import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { contentControl, findPrivateNames, scanTargets } from '../../scripts/lib/private-names.mjs';
import { files } from '../../scripts/lib/release.mjs';
import { APPS, PARTS } from '../../src/data/parts';

const fixture = JSON.parse(readFileSync('tests/fixtures/github/repos.json', 'utf8')) as {
  read_at: string;
  repos: { name: string; private: boolean; created_at: string; pushed_at: string }[];
};
const repo = (name: string) => fixture.repos.find((r) => r.name === name)!;

test.describe('Workshop', () => {
  test('every part row carries its created and last-push dates from the GitHub read', async ({ page }) => {
    await page.goto('/workshop/');
    const rows = page.locator('table.spec tbody tr');
    expect(await rows.count()).toBe(PARTS.length);
    for (const row of await rows.all()) {
      const name = (await row.getAttribute('data-part'))!;
      await expect(row.locator('td').nth(4)).toHaveText(repo(name).created_at.slice(0, 10));
      await expect(row.locator('[data-last-signal]')).toHaveText(repo(name).pushed_at.slice(0, 10));
    }
    await expect(page.locator('[data-read-at]')).toContainText(`GitHub read ${fixture.read_at.slice(0, 10)}`);
  });

  test('freshness bars drain one per week without a push', async ({ page }) => {
    await page.goto('/workshop/');
    await expect(page.locator('tr[data-part="dojo"] .age i.on')).toHaveCount(8);
    await expect(page.locator('tr[data-part="mlsearch"] .age i.on')).toHaveCount(4);
  });

  test('applications offer live destinations and only curated public source links', async ({ page }) => {
    await page.goto('/workshop/');
    const apps = page.locator('#applications .part');
    await expect(apps).toHaveCount(APPS.length);
    const influence = apps.filter({ has: page.getByRole('heading', { name: 'Influence Index', exact: true }) });
    await expect(influence.getByRole('link', { name: 'Visit site' })).toHaveAttribute('href', 'https://davisbuilds-influence-index.vercel.app');
    await expect(influence.getByRole('link', { name: 'Source' })).toHaveAttribute('href', 'https://github.com/davisbuilds/influence-index');
    const postcards = apps.filter({ has: page.getByRole('heading', { name: 'Postcards', exact: true }) });
    await expect(postcards.getByRole('link', { name: 'Visit site' })).toHaveAttribute('href', 'https://davisbuilds-postcards.vercel.app');
    await expect(postcards.getByRole('link')).toHaveCount(1);
    await expect(apps.filter({ hasText: 'Habits AI' }).getByRole('link')).toHaveCount(0);
    await expect(apps.filter({ has: page.getByRole('heading', { name: 'podsave', exact: true }) }).getByRole('link', { name: 'Source' })).toHaveAttribute('href', 'https://github.com/davisbuilds/podsave');
  });

  test('Home features apps between Oneshots and Workshop, and llms.txt uses the live URLs', async ({ page, request }) => {
    await page.goto('/');
    const headings = await page.locator('main h2').allTextContents();
    expect(headings.indexOf('Apps & experiments')).toBe(headings.indexOf('Oneshots') + 1);
    expect(headings.indexOf('Workshop')).toBe(headings.indexOf('Apps & experiments') + 1);
    const section = page.locator('section', { has: page.getByRole('heading', { name: 'Apps & experiments' }) });
    await expect(section.locator('.part')).toHaveCount(3);
    await expect(section.getByRole('heading', { name: 'Habits AI', exact: true })).toBeVisible();
    await expect(section.getByRole('heading', { name: 'Influence Index', exact: true })).toBeVisible();
    await expect(section.getByRole('heading', { name: 'Postcards', exact: true })).toBeVisible();
    await expect(section.getByRole('link', { name: 'All applications' })).toHaveAttribute('href', '/workshop/#applications');
    for (const link of await section.getByRole('link', { name: 'Visit site' }).all()) {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener');
    }
    const body = await (await request.get('/llms.txt')).text();
    expect(body).toContain('[Influence Index](https://davisbuilds-influence-index.vercel.app)');
    expect(body).toContain('[Postcards](https://davisbuilds-postcards.vercel.app)');
    expect(body).toContain('Postcards from the places that stayed with me.');
    expect(body).toContain('[Source](https://github.com/davisbuilds/influence-index)');
  });

  test('the schematics name each part with its language and kind, and link it', async ({ page }) => {
    await page.goto('/workshop/');
    const section = page.locator('section[aria-labelledby="h-schematics"]');
    await expect(section.locator('.folder-bar')).toHaveText('~/workshop/schematics');
    const plates = section.locator('.plate');
    await expect(plates.locator('h3')).toHaveText(['engram', 'dojo', 'agentmonitor', 'openbench', 'skilleval', 'oneshots']);
    const skilleval = plates.nth(4);
    await expect(skilleval.locator('header .kind')).toHaveText('Python · evaluation');
    await expect(skilleval.getByRole('img')).toHaveAttribute('aria-label', /skill/);
    await expect(skilleval.getByRole('link', { name: 'skilleval' })).toHaveAttribute('href', 'https://github.com/davisbuilds/skilleval');
    await expect(plates.nth(5).getByRole('link', { name: 'oneshots' })).toHaveAttribute('href', '/oneshots/');
    await expect(plates.nth(5).locator('header .kind')).toHaveText(/^\d+ runs →$/);
    await expect(section).not.toContainText(/Fig\. \d|Repo →|hover/i);
  });

  test('clicking anywhere on a schematic follows its link', async ({ page }) => {
    await page.goto('/workshop/');
    const card = page.locator('section[aria-labelledby="h-schematics"] .plate').nth(5);
    await card.scrollIntoViewIfNeeded();
    const cap = (await card.locator('.cap').boundingBox())!;
    await page.mouse.click(cap.x + cap.width / 2, cap.y + cap.height / 2);
    await expect(page).toHaveURL(/\/oneshots\/$/);
  });

  test('hovering a plate runs its flows', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/workshop/');
    const running = () => page.evaluate(() => document.querySelectorAll('.plate .flow').length && document.getAnimations().filter((a) => a.playState === 'running' && (a as CSSAnimation).animationName === 'dash').length);
    expect(await running()).toBe(0);
    await page.locator('.plate').first().hover();
    await expect.poll(running).toBeGreaterThan(0);
  });
});

// WHY: The deploy runs this scan over the production build with names it can't
// list here. Over the fixture build, a public part name is its positive control
// and a fixture run's title stands in for a private name, so a scan that reads
// nothing, or skips the pages, fails here.
test.describe("the deploy's private-name scan over the fixture build", () => {
  const texts = scanTargets(files('dist'), (f: string) => readFileSync(join('dist', f), 'utf8'));

  test('control: it reads the pages, and reports a planted name written as a display name', () => {
    expect(contentControl(texts, ['fetchmd'])).toEqual(expect.arrayContaining(['index.html: fetchmd', 'workshop/index.html: fetchmd']));
    expect(findPrivateNames(texts, ['fixture-film'])).toEqual(expect.arrayContaining(['index.html: fixture-film', 'workshop/index.html: fixture-film', 'llms.txt: fixture-film']));
  });

  test('it finds no trace of the fixture private repository', () => {
    expect(findPrivateNames(texts, ['fixture-private-repo', 'fixture-film']).filter((hit: string) => hit.endsWith(': fixture-private-repo'))).toEqual([]);
  });
});
