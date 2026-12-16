import { expect, test, type Page } from '@playwright/test';

type Opened = {
  transitions: string[];
  keyframes: string[];
  origin: [number, number];
  list: { left: number; top: number; right: number };
  trigger: { left: number; right: number; bottom: number };
  easing: string[];
  durations: number[];
};

async function openMenu(page: Page): Promise<Opened> {
  await page.evaluate(() => {
    const seen = { transitions: [] as string[], keyframes: [] as string[] };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const list = document.querySelector('.menu-list')!;
    list.addEventListener('transitionrun', (e) => seen.transitions.push((e as TransitionEvent).propertyName));
    list.addEventListener('animationstart', (e) => seen.keyframes.push((e as AnimationEvent).animationName));
  });
  await page.locator('.masthead .menu > summary').click();
  await expect(page.locator('.menu-list a').first()).toBeVisible();
  return page.evaluate(async () => {
    await Promise.all(document.querySelector('.menu-list')!.getAnimations().map((a) => a.finished));
    const { seen } = window as unknown as { seen: { transitions: string[]; keyframes: string[] } };
    const list = document.querySelector<HTMLElement>('.menu-list')!;
    const cs = getComputedStyle(list);
    const [x, y] = cs.transformOrigin.split(' ').map(parseFloat);
    const l = list.getBoundingClientRect();
    const t = document.querySelector('.masthead .menu > summary')!.getBoundingClientRect();
    return {
      transitions: [...new Set(seen.transitions)].sort(),
      keyframes: seen.keyframes,
      origin: [x, y] as [number, number],
      list: { left: l.left, top: l.top, right: l.right },
      trigger: { left: t.left, right: t.right, bottom: t.bottom },
      easing: cs.transitionTimingFunction.split(/,\s*(?![^()]*\))/),
      durations: cs.transitionDuration.split(',').map((d) => parseFloat(d) * (d.trim().endsWith('ms') ? 1 : 1000)),
    };
  });
}

const easesOut = (fn: string) => {
  const m = fn.match(/^cubic-bezier\(([^)]+)\)$/);
  if (!m) return fn === 'ease-out';
  const [x1, y1] = m[1].split(',').map(Number);
  return y1 > x1;
};

test.describe('phone menu motion', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the menu unfolds from its button with interruptible ease-out transitions', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/writing/');
    const opened = await openMenu(page);
    expect(opened.transitions).toEqual(['opacity', 'transform']);
    expect(opened.keyframes).toEqual([]);
    for (const fn of opened.easing) expect(easesOut(fn), fn).toBe(true);
    for (const ms of opened.durations) {
      expect(ms).toBeGreaterThanOrEqual(100);
      expect(ms).toBeLessThanOrEqual(300);
    }
    const originX = opened.list.left + opened.origin[0];
    const originY = opened.list.top + opened.origin[1];
    expect(originX).toBeGreaterThanOrEqual(opened.trigger.left);
    expect(originX).toBeLessThanOrEqual(opened.trigger.right + 1);
    expect(originY - opened.trigger.bottom).toBeGreaterThanOrEqual(0);
    expect(originY - opened.trigger.bottom).toBeLessThanOrEqual(12);
  });

  test('closing and reopening mid-flight still settles fully open', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/writing/');
    const summary = page.locator('.masthead .menu > summary');
    await summary.click();
    await page.keyboard.press('Escape');
    await summary.click();
    const list = page.locator('.menu-list');
    await expect.poll(() => list.evaluate((el) => el.getAnimations().length)).toBe(0);
    expect(await list.evaluate((el) => [getComputedStyle(el).opacity, getComputedStyle(el).transform])).toEqual(['1', 'none']);
  });

  test('with reduced motion the menu appears at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/writing/');
    const opened = await openMenu(page);
    expect(opened.transitions).toEqual([]);
    expect(opened.keyframes).toEqual([]);
    expect(await page.locator('.menu-list').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });
});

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
