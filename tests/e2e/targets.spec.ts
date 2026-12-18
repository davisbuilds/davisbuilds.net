import { expect, test, type Page } from '@playwright/test';

const PAGES = ['/', '/writing/', '/writing/published-essay/', '/guides/', '/guides/ui-ux-tips/', '/workshop/', '/oneshots/', '/oneshots/fixture-demo/', '/games/', '/now/'];
const CONTROLS = 'summary, button, .keycap, .social-ico, .sec-more, .app-links a, .run .links a, .run-links a, .stage-bar a, .patch-readout a';
const HALF = 21;

type Miss = { control: string; page: string; point: string; hit: string };

async function misses(page: Page, path: string, controls = CONTROLS, prepare = async () => {}): Promise<{ checked: number; misses: Miss[] }> {
  await page.goto(path);
  await prepare();
  const count = await page.locator(controls).count();
  const found: Miss[] = [];
  let checked = 0;
  for (let i = 0; i < count; i++) {
    const control = page.locator(controls).nth(i);
    if (!(await control.isVisible())) continue;
    await control.scrollIntoViewIfNeeded();
    checked += 1;
    found.push(...(await control.evaluate((el, [half, where]) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const name = `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`;
      const out: { control: string; page: string; point: string; hit: string }[] = [];
      const corner = Math.round(half * 0.7);
      const points = [[0, 0], [-half, 0], [half, 0], [0, -half], [0, half], [-corner, -corner], [corner, -corner], [-corner, corner], [corner, corner]];
      for (const [dx, dy] of points) {
        const hit = document.elementFromPoint(cx + dx, cy + dy);
        if (hit && (hit === el || el.contains(hit))) continue;
        out.push({ control: name, page: where, point: `${dx},${dy}`, hit: hit ? `${hit.tagName.toLowerCase()}.${[...hit.classList].join('.')}` : 'nothing' });
      }
      return out;
    }, [HALF, path] as const)));
  }
  return { checked, misses: found };
}

test.describe('touch targets', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  for (const path of PAGES) {
    test(`every control on ${path} takes a tap anywhere in a 44 px square around its centre`, async ({ page }) => {
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      const { checked, misses: missed } = await misses(page, path);
      expect(checked, 'controls found').toBeGreaterThanOrEqual(8);
      expect(missed).toEqual([]);
    });
  }

  test('every name in the open menu takes a tap anywhere in a 44 px square around its centre', async ({ page }) => {
    const { checked, misses: missed } = await misses(page, '/workshop/', '.menu-link', async () => {
      await page.locator('.masthead .menu > summary').tap();
      await expect.poll(() => page.locator('.menu-panel').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
    });
    expect(checked).toBe(7);
    expect(missed).toEqual([]);
  });

  test('the footer keeps its icons on one row', async ({ page }) => {
    await page.goto('/writing/');
    const tops = await page.locator('.titleblock .links a').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('controls keep their compact desktop size', async ({ page }) => {
    expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches)).toBe(true);
    await page.goto('/writing/');
    const size = (sel: string) => page.locator(sel).first().evaluate((el) => [Math.round(el.getBoundingClientRect().width), Math.round(el.getBoundingClientRect().height)]);
    expect(await size('#theme-btn')).toEqual([30, 30]);
    expect(await size('.titleblock .social-ico')).toEqual([32, 32]);
    expect((await size('[data-filter]'))[1]).toBeLessThan(40);
  });
});
