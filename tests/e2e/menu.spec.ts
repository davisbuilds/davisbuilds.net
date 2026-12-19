import { expect, test, type Page } from '@playwright/test';

const NAMES = ['Home', 'Writing', 'Guides', 'Workshop', 'Oneshots', 'Games', 'Now'];
const KEYS = ['home', 'writing', 'guides', 'workshop', 'oneshots', 'games', 'now'];

const button = (page: Page) => page.locator('.masthead .menu > summary');
const panel = (page: Page) => page.locator('.menu-panel');
const link = (page: Page, name: string) => page.locator('.menu-link', { hasText: name });
const aimed = (page: Page) => page.locator('.menu-link.on');
const shown = (page: Page) => page.locator('.menu-shots img.on');
const settled = (page: Page) => expect.poll(() => panel(page).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);

async function centre(page: Page, selector: string, nth = 0): Promise<[number, number]> {
  const box = (await page.locator(selector).nth(nth).boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
}

async function press(page: Page) {
  const [x, y] = await centre(page, '.masthead .menu > summary');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(panel(page)).toBeVisible();
  await settled(page);
}

for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
  test.describe(`the gear menu on a ${label}`, () => {
    test.use({ viewport });

    test('opens from its button with every page and marks the current one', async ({ page }) => {
      await page.goto('/games/');
      await expect(button(page)).toHaveAccessibleName('Site menu');
      await expect(panel(page)).toBeHidden();
      await button(page).click();
      await expect(page.locator('.menu-link')).toHaveText(NAMES);
      await expect(page.locator('.menu-link[aria-current="page"]')).toHaveText('Games');
      await expect(aimed(page)).toHaveText('Games');
      await settled(page);
      const inside = await panel(page).evaluate((el) => {
        const p = el.getBoundingClientRect();
        return [...el.querySelectorAll('.menu-link, .menu-peek')].every((a) => {
          const r = a.getBoundingClientRect();
          return r.left >= p.left && r.right <= p.right && r.top >= p.top && r.bottom <= p.bottom;
        });
      });
      expect(inside).toBe(true);
    });

    test('loads its previews only once it opens, in the size and theme on screen', async ({ page }) => {
      const asked: string[] = [];
      page.on('request', (r) => {
        const { pathname } = new URL(r.url());
        if (pathname.startsWith('/menu/')) asked.push(pathname);
      });
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto('/workshop/', { waitUntil: 'networkidle' });
      expect(asked).toEqual([]);
      for (const theme of ['light', 'dark']) {
        asked.length = 0;
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await button(page).click();
        await expect.poll(() => [...asked].sort()).toEqual(KEYS.map((k) => `/menu/${k}-${theme}-${label}.webp`).sort());
        await expect.poll(() => page.locator('.menu-shots img').evaluateAll((els) => els.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length)).toBe(KEYS.length);
        await page.keyboard.press('Escape');
      }
    });

    test('press, sweep to a name and release goes there', async ({ page }) => {
      await page.goto('/workshop/');
      await press(page);
      const [x, y] = await centre(page, '.menu-link', NAMES.indexOf('Games'));
      await page.mouse.move(x, y, { steps: 8 });
      await expect(aimed(page)).toHaveText('Games');
      await expect(shown(page)).toHaveAttribute('src', /\/menu\/games-/);
      await page.mouse.up();
      await expect(page).toHaveURL(/\/games\/$/);
    });

    test('releasing a sweep away from the names cancels it', async ({ page }) => {
      await page.goto('/workshop/');
      await press(page);
      await page.mouse.move(viewport.width - 8, viewport.height - 8, { steps: 8 });
      await page.mouse.up();
      await expect(panel(page)).toBeHidden();
      await expect(page).toHaveURL(/\/workshop\/$/);
    });

    test('closes on its button, the gear, a click outside and the current page', async ({ page }) => {
      await page.goto('/workshop/');
      const closers = [
        () => button(page).click(),
        () => page.locator('[data-menu-gear]').click(),
        () => page.mouse.click(viewport.width - 4, viewport.height - 4),
        () => link(page, 'Workshop').click(),
      ];
      for (const close of closers) {
        await button(page).click();
        await expect(panel(page)).toBeVisible();
        await settled(page);
        await close();
        await expect(panel(page)).toBeHidden();
      }
      await expect(page).toHaveURL(/\/workshop\/$/);
    });
  });
}

test('hovering a row turns the gear and shows that page, and a click opens it', async ({ page }) => {
  await page.goto('/workshop/');
  await button(page).click();
  await settled(page);
  const turn = () => page.locator('.menu-gear svg').evaluate((el) => getComputedStyle(el).transform);
  const before = await turn();
  await link(page, 'Writing').hover();
  await expect(aimed(page)).toHaveText('Writing');
  await expect(shown(page)).toHaveAttribute('src', /\/menu\/writing-/);
  await expect(page.locator('.menu-cap')).toHaveText('Open Writing →');
  await expect.poll(turn).not.toBe(before);
  await page.locator('.menu-peek').click();
  await expect(page).toHaveURL(/\/writing\/$/);
});

test('the gear stays level with the cursor, and glides only when the cursor jumps', async ({ page }) => {
  await page.goto('/workshop/');
  await button(page).click();
  await settled(page);
  const behind = await page.evaluate(async () => {
    const el = document.querySelector<HTMLElement>('.menu-panel')!;
    const boxes = [...document.querySelectorAll('.menu-link')].map((a) => a.getBoundingClientRect());
    const middle = (r: DOMRect) => r.top + r.height / 2;
    const row = (middle(boxes[6]) - middle(boxes[0])) / 6;
    const aim = () => Number(getComputedStyle(el).getPropertyValue('--aim'));
    const frame = () => new Promise(requestAnimationFrame);
    const move = (to: number) => el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: boxes[3].left, clientY: middle(boxes[0]) + to * row }));
    move(3);
    const swept: number[] = [];
    for (let to = 3; to > 0; to -= 0.25) {
      move(to);
      swept.push(Math.abs(aim() - to));
      await frame();
    }
    move(6);
    const jump = Math.abs(aim() - 6);
    await new Promise((resolve) => setTimeout(resolve, 250));
    return { swept: Math.max(...swept), jump, after: Math.abs(aim() - 6) };
  });
  expect(behind.swept).toBeLessThan(0.02);
  expect(behind.jump).toBeGreaterThan(3);
  expect(behind.after).toBeLessThan(0.02);
});

test('the header puts the current page first and the menu on the right, with the gear under it', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/workshop/');
    const [here, mark, menu] = await Promise.all(['a.here', '.mark', '.menu > summary'].map((s) => page.locator(`.masthead ${s}`).boundingBox()));
    expect(here!.x + here!.width, `${width} px`).toBeLessThan(mark!.x);
    expect(menu!.x, `${width} px`).toBeGreaterThan(width / 2);
    await button(page).click();
    await settled(page);
    const gear = (await page.locator('[data-menu-gear]').boundingBox())!;
    const names = (await link(page, 'Workshop').boundingBox())!;
    expect(gear.x, `${width} px`).toBeGreaterThan(names.x + names.width);
    expect(gear.x, `${width} px`).toBeLessThan(menu!.x + menu!.width);
  }
});

test('works from the keyboard and gives focus back on Escape', async ({ page }) => {
  await page.goto('/oneshots/');
  await button(page).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(link(page, 'Games')).toBeFocused();
  await expect(shown(page)).toHaveAttribute('src', /\/menu\/games-/);
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowDown');
  await expect(link(page, 'Home')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(button(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/now\/$/);
});

test('an arrow key pressed the moment the menu opens keeps its place', async ({ page }) => {
  await page.goto('/oneshots/');
  await button(page).evaluate(async (el) => {
    const opened = new Promise((resolve) => el.parentElement!.addEventListener('toggle', resolve, { once: true }));
    (el as HTMLElement).click();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await opened;
  });
  await expect(link(page, 'Games')).toBeFocused();
  await expect(aimed(page)).toHaveText('Games');
});

test('opening the command palette puts the menu away', async ({ page }) => {
  await page.goto('/workshop/');
  await button(page).click();
  await page.locator('[data-open-palette]').click();
  await expect(page.locator('#pal-q')).toBeFocused();
  await expect(panel(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await button(page).click();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.locator('#pal-q')).toBeFocused();
  await expect(panel(page)).toBeHidden();
});

test('missing previews leave the names working', async ({ page }) => {
  await page.route('**/menu/*.webp', (route) => route.fulfill({ status: 404 }));
  await page.goto('/workshop/');
  await button(page).click();
  await expect(page.locator('.menu-cap')).toHaveText('You are here');
  await link(page, 'Now').click();
  await expect(page).toHaveURL(/\/now\/$/);
});

for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`without JavaScript the menu is a plain list of links on a ${label}`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport });
    const page = await context.newPage();
    await page.goto('/');
    await button(page).click();
    await expect(page.locator('.menu-link:visible')).toHaveText(NAMES);
    await expect(page.locator('.menu-peek')).toBeHidden();
    const last = (await link(page, 'Now').boundingBox())!;
    const box = (await panel(page).boundingBox())!;
    expect(box.y + box.height - last.y - last.height).toBeLessThan(40);
    await link(page, 'Guides').click();
    await expect(page).toHaveURL(/\/guides\/$/);
    await context.close();
  });
}

test.describe('the gear menu under a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  async function drag(page: Page, from: [number, number], to: [number, number], steps = 12) {
    const cdp = await page.context().newCDPSession(page);
    const at = ([x, y]: [number, number]) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
    for (let s = 1; s <= steps; s++) {
      const p: [number, number] = [from[0] + ((to[0] - from[0]) * s) / steps, from[1] + ((to[1] - from[1]) * s) / steps];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(p) });
    }
    return { lift: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) };
  }

  test('a finger dragged across the open menu turns the gear and shows each page, and lifting opens it', async ({ page }) => {
    await page.goto('/workshop/');
    await page.touchscreen.tap(...(await centre(page, '.masthead .menu > summary')));
    await expect(panel(page)).toBeVisible();
    await settled(page);
    const turn = () => page.locator('.menu-gear svg').evaluate((el) => getComputedStyle(el).transform);
    const before = await turn();
    const finger = await drag(page, await centre(page, '.menu-link', 0), await centre(page, '.menu-link', NAMES.indexOf('Games')));
    await expect(aimed(page)).toHaveText('Games');
    await expect(shown(page)).toHaveAttribute('src', /\/menu\/games-/);
    await expect.poll(turn).not.toBe(before);
    await finger.lift();
    await expect(page).toHaveURL(/\/games\/$/);
  });

  test('lifting a drag on the current page or the gear closes the menu and stays put', async ({ page }) => {
    for (const end of [() => centre(page, '.menu-link', NAMES.indexOf('Workshop')), () => centre(page, '[data-menu-gear]')]) {
      await page.goto('/workshop/');
      await page.touchscreen.tap(...(await centre(page, '.masthead .menu > summary')));
      await settled(page);
      const finger = await drag(page, await centre(page, '.menu-link', 0), await end());
      await finger.lift();
      await expect(panel(page)).toBeHidden();
      await expect(page).toHaveURL(/\/workshop\/$/);
    }
  });

  test('the gear sits whole inside the menu on a phone', async ({ page }) => {
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/workshop/');
      await button(page).click();
      await settled(page);
      const gear = (await page.locator('[data-menu-gear]').boundingBox())!;
      const box = (await panel(page).boundingBox())!;
      expect(gear.x, `${width} px`).toBeGreaterThanOrEqual(box.x);
      expect(gear.x + gear.width, `${width} px`).toBeLessThanOrEqual(box.x + box.width);
      const names = (await page.locator('.menu-link').evaluateAll((els) => els.map((el) => el.querySelector('span')!.getBoundingClientRect().left)));
      for (const left of names) expect(left, `${width} px`).toBeGreaterThanOrEqual(box.x);
    }
  });
});
