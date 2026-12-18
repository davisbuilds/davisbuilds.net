import { expect, test } from '@playwright/test';
import { easternParts, statusForHour } from '../../src/lib/status-rules';

const PAGES = ['/', '/404', '/writing/', '/writing/published-essay/', '/guides/', '/guides/ui-ux-tips/', '/oneshots/', '/oneshots/fixture-demo/', '/workshop/', '/now/'];

test('home renders the hero without horizontal scroll at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText("Hi, I'm Davis");
  await expect(page.locator('h1 em')).toHaveCSS('color', 'rgb(173, 51, 15)');
  await expect(page.locator('.hero .sub')).toHaveText('Agent-native builder.');
  await expect(page.locator('.hero .sub em')).toHaveText('builder');
  await expect(page.locator('.hero .sub em')).toHaveCSS('color', 'rgb(173, 51, 15)');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const path of PAGES) {
  test(`nothing scrolls horizontally at 390 px on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test('the masthead links Home and marks only the current page', async ({ page }) => {
  const current = () => page.locator('.masthead a[aria-current="page"]:visible');
  await page.goto('/workshop/');
  await expect(current()).toHaveText('Workshop');
  await page.locator('.masthead a.mark').click();
  await expect(page).toHaveURL('/');
  await expect(current()).toHaveAttribute('href', '/');
  await page.goto('/404');
  await expect(current()).toHaveCount(0);
  await expect(page).toHaveTitle('Not found · Davis Gee');
});

test('legacy /systems/ redirects to /workshop/', async ({ page }) => {
  await page.goto('/systems/');
  await page.waitForURL('**/workshop/');
  await expect(page.locator('h1')).toHaveText('Workshop');
});

test('the footer names the page it is on and links email + socials', async ({ page }) => {
  for (const [path, title] of [
    ['/', 'davisbuilds.net'],
    ['/writing/', 'davisbuilds.net/writing/'],
    ['/writing/published-essay/', 'davisbuilds.net/writing/published-essay/'],
    ['/oneshots/fixture-demo/', 'davisbuilds.net/oneshots/fixture-demo/'],
    ['/workshop/', 'davisbuilds.net/workshop/'],
    ['/no-such-sheet/', 'davisbuilds.net'],
  ]) {
    await page.goto(path);
    await expect(page.locator('.titleblock .title'), path).toHaveText(title);
  }
  await expect(page.locator('.titleblock a[href="mailto:davis@davisbuilds.net"]')).toHaveCount(1);
});

test('links to other sites open in a new tab, links within it do not', async ({ page }) => {
  let external = 0;
  for (const path of PAGES) {
    await page.goto(path);
    const links = await page.locator('a[href]').evaluateAll((as) =>
      as.map((a) => ({ href: a.getAttribute('href')!, target: a.getAttribute('target'), rel: a.getAttribute('rel') })),
    );
    for (const l of links) {
      const absolute = /^(https?:)?\/\//.test(l.href);
      if (absolute && !['davisbuilds.net', 'www.davisbuilds.net'].includes(new URL(l.href, 'https://davisbuilds.net/').hostname)) {
        external++;
        expect([l.target, l.rel], `${path} ${l.href}`).toEqual(['_blank', 'noopener']);
      } else expect(l.target, `${path} ${l.href}`).toBeNull();
    }
  }
  // WHY: The footer supplies five known external links per page, so a detector that finds none fails.
  expect(external).toBeGreaterThanOrEqual(PAGES.length * 5);
});

test('an explicit theme choice overrides the system scheme, both ways', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const darkBg = await bg();
  const btn = page.locator('#theme-btn');
  await btn.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const lightBg = await bg();
  expect(lightBg).not.toBe(darkBg);
  await page.emulateMedia({ colorScheme: 'light' });
  await btn.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await bg()).toBe(darkBg);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('the theme button is a labelled icon that names the mode it switches to', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const btn = page.locator('#theme-btn');
  await expect(btn).toHaveText('');
  await expect(btn).toHaveAccessibleName('Switch to dark mode');
  await btn.click();
  await expect(btn).toHaveAccessibleName('Switch to light mode');
});

test('the footer puts copyright left and revision and theme right, under the icons', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/workshop/');
  const box = async (sel: string) => (await page.locator(`.titleblock ${sel}`).first().boundingBox())!;
  const [title, links, rights, rev, theme] = await Promise.all(['.title', '.links', '.rights', '.rev', '#theme-btn'].map(box));
  expect(rights.y).toBeGreaterThan(links.y + links.height - 1);
  expect(Math.abs(rights.x - title.x)).toBeLessThan(2);
  expect(Math.abs(theme.x + theme.width - (links.x + links.width))).toBeLessThan(2);
  expect(Math.abs(rev.y + rev.height / 2 - (rights.y + rights.height / 2))).toBeLessThan(4);
  expect(rev.x).toBeGreaterThan(rights.x + rights.width);
});

test('the command palette button\'s accessible name starts with its visible label', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const opener = page.locator('[data-open-palette]');
  await expect(opener).toBeVisible();
  const visible = (await opener.evaluate((el) => (el as HTMLElement).innerText)).trim();
  expect(visible).toBe('⌘K');
  await expect(opener).toHaveAccessibleName('⌘K, open command palette');
  await expect(page.getByRole('button', { name: 'command palette' })).toHaveCount(1);
});

test('command palette filters and navigates', async ({ page }) => {
  await page.goto('/404');
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.locator('#pal-q');
  await expect(input).toBeFocused();
  await input.fill('writ');
  expect(await page.locator('#pal-list [role="option"]').count()).toBeGreaterThanOrEqual(1);
  await input.fill('home');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#palette')).toBeHidden();
});

test('the command palette tells assistive technology which result is selected', async ({ page }) => {
  await page.goto('/404');
  const opener = page.locator('[data-open-palette]');
  await opener.click();
  await expect(page.getByRole('combobox', { name: 'Search pages, essays, and projects' })).toBeFocused();
  const input = page.locator('#pal-q');
  await expect(input).toHaveAttribute('aria-controls', 'pal-list');
  await expect(input).toHaveAttribute('aria-autocomplete', 'list');
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  const active = async () => {
    const id = await input.getAttribute('aria-activedescendant');
    expect(id).toBeTruthy();
    const option = page.locator(`#pal-list > [role="option"][id="${id}"]`);
    await expect(option).toHaveCount(1);
    await expect(option).toHaveAttribute('aria-selected', 'true');
    return [id, await option.locator('span').first().textContent()];
  };
  const options = page.locator('#pal-list > [role="option"]');
  const ids = await options.evaluateAll((els) => els.map((el) => el.id));
  expect(new Set(ids).size).toBe(ids.length);
  expect(await active()).toEqual([ids[0], await options.nth(0).locator('span').first().textContent()]);
  await page.keyboard.press('ArrowDown');
  expect((await active())[0]).toBe(ids[1]);
  await page.keyboard.press('ArrowDown');
  expect((await active())[0]).toBe(ids[2]);
  await page.keyboard.press('ArrowUp');
  expect((await active())[0]).toBe(ids[1]);
  await input.fill('writ');
  const [, label] = await active();
  expect(label?.toLowerCase()).toContain('writ');
  await input.fill('zzzz-no-such-result');
  await expect(input).not.toHaveAttribute('aria-activedescendant');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#palette [role="status"]')).toHaveText('No matches');
  await expect(page.locator('#pal-list')).toContainText('No matches');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await input.fill('');
  await active();
  await expect(page.getByRole('listbox')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#palette')).toBeHidden();
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(opener).toBeFocused();
});

test('at 390 px the arrow keys keep the selected palette result in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/404');
  await page.keyboard.press('ControlOrMeta+k');
  const list = page.locator('#pal-list');
  const count = await list.locator('[role="option"]').count();
  const overflows = await list.evaluate((el) => el.scrollHeight > el.clientHeight);
  expect(overflows, 'the fixture has enough results to overflow the list at this size').toBe(true);
  for (let i = 0; i < count; i++) {
    if (i) await page.keyboard.press('ArrowDown');
    const id = await page.locator('#pal-q').getAttribute('aria-activedescendant');
    const shown = await page.locator(`#${id}`).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const box = el.parentElement!.getBoundingClientRect();
      return r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
    });
    expect(shown, `result ${i + 1} of ${count} is inside the list's visible box`).toBe(true);
  }
});

test('the palette announces "No matches" once while the query stays unmatched', async ({ page }) => {
  await page.goto('/404');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#pal-status').evaluate((el) => {
    const w = window as unknown as { statusChanges: number };
    w.statusChanges = 0;
    new MutationObserver((records) => { w.statusChanges += records.length; }).observe(el, { childList: true, characterData: true, subtree: true });
  });
  await page.keyboard.type('zzzz');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#pal-status')).toHaveText('No matches');
  expect(await page.evaluate(() => (window as unknown as { statusChanges: number }).statusChanges)).toBe(1);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#pal-status')).toHaveText('');
  expect(await page.evaluate(() => (window as unknown as { statusChanges: number }).statusChanges)).toBe(2);
});

test('the console says hello', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  await page.goto('/');
  await expect.poll(() => logs.some((l) => l.includes('DAVISBUILDS.NET'))).toBe(true);
});

test('operator status follows the Eastern-time rule table', async ({ page }) => {
  await page.goto('/');
  const expected = statusForHour(easternParts(new Date()).hour);
  await expect(page.locator('#op-status')).toContainText(expected);
});

test('control: with motion allowed, the status pulse is animating', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  expect(running).toBeGreaterThanOrEqual(1);
});

for (const path of PAGES) {
  test(`reduced motion leaves no running animations on ${path}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await page.waitForTimeout(300);
    const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
    expect(running).toBe(0);
  });
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('home content is present', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText("Hi, I'm Davis");
    await expect(page.locator('.titleblock')).toContainText('davisbuilds.net');
    await expect(page.locator('.titleblock .rights')).toHaveText(/^© \d{4} Davis Gee\. All rights reserved\.$/);
    await expect(page.locator('.titleblock .rev .sha')).toHaveText(/^[0-9a-f]{7,}\+?$/);
    await expect(page.locator('.titleblock .rev .date')).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  });
});

test('unknown paths return the styled 404 with status 404', async ({ page }) => {
  const res = await page.goto('/no-such-drawing/');
  expect(res?.status()).toBe(404);
  await expect(page.locator('.err-code')).toHaveText('404');
});
