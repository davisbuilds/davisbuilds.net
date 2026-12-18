import { expect, test, type Page } from '@playwright/test';

async function openMenu(page: Page): Promise<string[]> {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    const list = document.querySelector('.menu-panel')!;
    list.addEventListener('transitionrun', (e) => e.target === list && seen.push((e as TransitionEvent).propertyName));
    list.addEventListener('animationstart', (e) => seen.push((e as AnimationEvent).animationName));
  });
  await page.locator('.masthead .menu > summary').click();
  await expect(page.locator('.menu-link').first()).toBeVisible();
  await expect.poll(() => page.locator('.menu-panel').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  return page.evaluate(() => [...new Set((window as unknown as { seen: string[] }).seen)]);
}

const easesOut = (fn: string) => {
  const m = fn.match(/^cubic-bezier\(([^)]+)\)$/);
  if (!m) return fn === 'ease-out';
  const [x1, y1] = m[1].split(',').map(Number);
  return y1 > x1;
};

for (const width of [1280, 390]) {
  test.describe(`gear menu motion at ${width} px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test('the header unfolds into the menu with one short ease-out', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/writing/');
      expect(await openMenu(page)).toEqual(['clip-path']);
      const timing = await page.locator('.menu-panel').evaluate((el) => {
        const cs = getComputedStyle(el);
        return { easing: cs.transitionTimingFunction.split(/,\s*(?![^()]*\))/), durations: cs.transitionDuration.split(',').map((d) => parseFloat(d) * 1000) };
      });
      for (const fn of timing.easing) expect(easesOut(fn), fn).toBe(true);
      for (const ms of timing.durations) {
        expect(ms).toBeGreaterThanOrEqual(100);
        expect(ms).toBeLessThanOrEqual(300);
      }
      const [head, list] = await page.evaluate(() => ['.masthead', '.menu-panel'].map((s) => document.querySelector(s)!.getBoundingClientRect().toJSON()));
      for (const side of ['left', 'top', 'right'] as const) expect(Math.abs(head[side] - list[side]), side).toBeLessThanOrEqual(1);
    });

    test('closing and reopening mid-flight still settles fully open', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/writing/');
      const open = () => page.locator('.menu-panel').evaluate((el) => getComputedStyle(el).clipPath);
      await openMenu(page);
      const settled = await open();
      await page.keyboard.press('Escape');
      const button = page.locator('.masthead .menu > summary');
      await button.click();
      await page.keyboard.press('Escape');
      await button.click();
      await expect.poll(open).toBe(settled);
      await expect(page.locator('.menu-link').last()).toBeVisible();
    });

    test('with reduced motion the menu appears at once', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/writing/');
      expect(await openMenu(page)).toEqual([]);
    });
  });
}

test.describe('reading ruler', () => {
  test('fills by transform, never by resizing the bar', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/writing/published-essay/');
    const ruler = page.locator('#ruler');
    const fill = page.locator('#ruler-fill');
    await expect(ruler).toHaveAttribute('data-progress', '0.000');
    const read = () => fill.evaluate((el) => ({
      scale: new DOMMatrix(getComputedStyle(el).transform).a,
      width: el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width,
      inline: el.style.width,
    }));
    expect(await read()).toEqual({ scale: 0, width: 0, inline: '' });
    await page.evaluate(() => {
      const r = document.getElementById('prose')!.getBoundingClientRect();
      scrollTo(0, scrollY + r.top + r.height / 2 - innerHeight / 2);
    });
    await expect.poll(async () => Number(await ruler.getAttribute('data-progress'))).toBeGreaterThan(0.3);
    const mid = await read();
    const progress = Number(await ruler.getAttribute('data-progress'));
    expect(mid.scale).toBeCloseTo(progress, 2);
    expect(mid.width).toBeCloseTo(progress, 2);
    expect(mid.inline).toBe('');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(ruler).toHaveAttribute('data-progress', '1.000');
    expect(await read()).toEqual({ scale: 1, width: 1, inline: '' });
  });
});
