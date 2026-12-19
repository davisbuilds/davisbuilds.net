import { expect, test, type Locator, type Page } from '@playwright/test';

const GUIDE = '/guides/ui-ux-tips/';

async function choose(page: Page, tip: string, label: string) {
  await page.locator(`#${tip} .filters button`, { hasText: label }).click();
  await expect(page.locator(`#${tip} .filters button`, { hasText: label })).toHaveAttribute('aria-pressed', 'true');
}

async function translateX(el: Locator): Promise<number> {
  return el.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).m41);
}

async function translateY(el: Locator): Promise<number> {
  return el.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).m42);
}

test('the guides index lists the guide and names Guides in the masthead', async ({ page }) => {
  await page.goto('/guides/');
  await expect(page.locator('h1')).toHaveText('Guides');
  await expect(page.locator('.masthead a.here')).toHaveText('Guides');
  const card = page.locator(`.essay-card a[href="${GUIDE}"]`);
  await expect(card).toHaveText('Sixteen UI/UX tips');
  await card.click();
  await expect(page).toHaveURL(GUIDE);
  await expect(page.locator('.masthead a.here')).toHaveText('Guides');
});

test('the guides index lists the harnessviz film second, linking to its own folder', async ({ page }) => {
  await page.goto('/guides/');
  const titles = page.locator('.essay-card h3 a');
  await expect(titles).toHaveText(['Sixteen UI/UX tips', 'One Turn']);
  await expect(page.locator('#h-guides').locator('..').locator('.folder-meta')).toHaveText('2 guides');
  await titles.nth(1).click();
  await expect(page).toHaveURL(/\/harnessviz\/$/);
  await expect(page.locator('h1')).toHaveText('One Turn (fixture)');
  await expect(page.locator('#cap')).toHaveText('One request through Fixture harness.');
});

test('the palette and llms.txt point to the film', async ({ page, request }) => {
  const body = await (await request.get('/llms.txt')).text();
  expect(body).toMatch(/\n## Guides\n\n- \[Sixteen UI\/UX tips\]\([^)]+\): [^\n]+\n- \[One Turn\]\(https:\/\/davisbuilds\.net\/harnessviz\/\): An animated film /);
  await page.goto('/404');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#pal-q').fill('one turn');
  await expect(page.locator('#pal-list [role="option"]').first()).toContainText('One Turn');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/harnessviz\/$/);
});

test('the palette and llms.txt point to the guide', async ({ page, request }) => {
  const body = await (await request.get('/llms.txt')).text();
  expect(body).toContain(`\n## Guides\n\n- [Sixteen UI/UX tips](https://davisbuilds.net${GUIDE})`);
  await page.goto('/404');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#pal-q').fill('ui ux tips');
  await expect(page.locator('#pal-list [role="option"]').first()).toContainText('Sixteen UI/UX tips');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${GUIDE}$`));
});

test('the contents link to sixteen tips, each with a demo', async ({ page }) => {
  await page.goto(GUIDE);
  const links = page.locator('.ux-toc a');
  await expect(links).toHaveCount(16);
  for (const href of await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')!))) {
    await expect(page.locator(`${href}.ux-tip .ux-area`), href).toHaveCount(1);
  }
});

test('pulse confirms each tap only while it is switched on', async ({ page }) => {
  await page.goto(GUIDE);
  const button = page.locator('#pulse-btn');
  for (let i = 0; i < 3; i++) await button.click();
  await expect(page.locator('#pulse-count')).toHaveText('3');
  await expect(button).toHaveCSS('animation-name', 'ux-pulse');
  await choose(page, 'pulse', 'Without');
  await button.click();
  await expect(page.locator('#pulse-count')).toHaveText('4');
  await expect(button).toHaveCSS('animation-name', 'none');
});

test('a card expands in place and shrinks back into its slot', async ({ page }) => {
  await page.goto(GUIDE);
  const card = page.locator('#expand .ux-card').first();
  const inArea = () => card.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const a = document.getElementById('expand-area')!.getBoundingClientRect();
    return { x: r.x - a.x, y: r.y - a.y, width: r.width, height: r.height };
  });
  const slot = await inArea();
  const areaWidth = (await page.locator('#expand-area').boundingBox())!.width;
  await card.click();
  await expect(card).toHaveClass(/ux-full/);
  await expect.poll(async () => (await inArea()).width).toBeGreaterThan(areaWidth - 30);
  await card.locator('.ux-x').click();
  await expect(card).not.toHaveClass(/ux-open/);
  const back = await inArea();
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(back[key] - slot[key]), key).toBeLessThan(1);
});

test('dragging past the edge rubber bands; a hard stop does not move', async ({ page }) => {
  await page.goto(GUIDE);
  const frame = page.locator('#rubber-frame');
  const track = page.locator('#rubber-track');
  await frame.scrollIntoViewIfNeeded();
  const box = (await frame.boundingBox())!;
  const drag = async () => {
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 240, box.y + box.height / 2, { steps: 8 });
    const moved = await translateX(track);
    await page.mouse.up();
    return moved;
  };
  const banded = await drag();
  expect(banded).toBeGreaterThan(20);
  expect(banded).toBeLessThan(150);
  await expect.poll(() => translateX(track)).toBe(0);
  await choose(page, 'rubber', 'Hard stop');
  expect(await drag()).toBe(0);
});

test('a short fast flick dismisses the sheet only when speed counts', async ({ page }) => {
  await page.goto(GUIDE);
  const sheet = page.locator('#swipe-sheet');
  const read = page.locator('#swipe-read');
  await sheet.scrollIntoViewIfNeeded();
  const flick = async (slow: boolean) => {
    const box = (await sheet.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + 30;
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (slow) {
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(x, y + i * 5);
        await page.waitForTimeout(40);
      }
      await page.waitForTimeout(200);
    } else await page.mouse.move(x, y + 40, { steps: 2 });
    await page.mouse.up();
  };
  await flick(true);
  await expect(read).toContainText('snapped back');
  await expect.poll(() => translateY(sheet)).toBe(0);
  await flick(false);
  await expect(read).toContainText('dismissed by speed');
  await page.locator('#swipe-open').click();
  await expect.poll(() => translateY(sheet)).toBe(0);
  await choose(page, 'swipe', 'Distance only');
  await flick(false);
  await expect(read).toContainText('snapped back');
});

test('Hick’s law times a round and records it against its option count', async ({ page }) => {
  await page.goto(GUIDE);
  await choose(page, 'hicks', '8');
  await page.locator('#hicks-go').click();
  const options = page.locator('#hicks-q .ux-opts button');
  await expect(options).toHaveCount(8);
  const target = (await page.locator('#hicks-q .ux-find').textContent())!.replace('Find ', '');
  await options.filter({ hasText: new RegExp(`^${target}$`) }).click();
  await expect(page.locator('#hicks-rows .ux-row').nth(2)).toContainText('ms · 1×');
  await expect(page.locator('#hicks-rows .ux-row').nth(0)).toContainText('not tried');
});

test('an optimistic like answers at once; waiting shows a spinner', async ({ page }) => {
  await page.goto(GUIDE);
  const like = page.locator('#doherty .ux-like').first();
  await like.click();
  await expect(like).toHaveClass(/ux-busy/);
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  await expect(like).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
  await choose(page, 'doherty', 'Optimistic');
  const next = page.locator('#doherty .ux-like').nth(1);
  await next.click();
  await expect(next).toHaveAttribute('aria-pressed', 'true', { timeout: 200 });
  await expect(next).not.toHaveClass(/ux-busy/);
});

test('the bonus card starts closer to its goal', async ({ page }) => {
  await page.goto(GUIDE);
  await page.locator('#goal-buy').click();
  await expect(page.locator('#goal-plain .ux-gp')).toHaveText('10% done · 9 to go');
  await expect(page.locator('#goal-bonus .ux-gp')).toHaveText('25% done · 9 to go');
});

test('the forgiving phone field accepts what the strict one rejects', async ({ page }) => {
  await page.goto(GUIDE);
  const input = page.locator('#postel-in');
  await input.fill('555.123.4567');
  await expect(page.locator('#postel-strict b')).toHaveText('Rejected');
  await expect(page.locator('#postel-forgiving b')).toHaveText('Accepted');
  await expect(page.locator('#postel-forgiving small')).toContainText('+15551234567');
  await input.fill('call 555');
  await expect(page.locator('#postel-forgiving b')).toHaveText('Rejected');
  await input.fill('5551234567');
  await expect(page.locator('#postel-strict b')).toHaveText('Accepted');
});

test('slow motion stretches every demo duration fourfold', async ({ page }) => {
  await page.goto(GUIDE);
  const k = () => page.locator('.ux').evaluate((el) => getComputedStyle(el).getPropertyValue('--k').trim());
  expect(await k()).toBe('1');
  await page.locator('#ux-slow').click();
  await expect(page.locator('#ux-slow')).toHaveAttribute('aria-pressed', 'true');
  expect(await k()).toBe('4');
});

test('a keyframe drawer still opens after a full open-and-close cycle', async ({ page }) => {
  await page.goto(GUIDE);
  await choose(page, 'interrupt', 'Keyframes');
  const drawer = page.locator('#interrupt-dr');
  const toggle = page.locator('#interrupt-tg');
  for (const open of [true, false, true]) {
    await toggle.click();
    await expect.poll(() => translateX(drawer)).toBe(open ? 0 : -(await drawer.evaluate((el) => (el as HTMLElement).offsetWidth * 1.02)));
  }
});

test('changing the option count cancels a Hick’s round that has not shown its options', async ({ page }) => {
  await page.goto(GUIDE);
  await page.locator('#hicks-go').click();
  await choose(page, 'hicks', '2');
  await page.waitForTimeout(1200);
  await expect(page.locator('#hicks-q .ux-opts')).toHaveCount(0);
  await expect(page.locator('#hicks-q .ux-find')).toHaveText('Find the city');
});

test('with reduced motion the keyframe drawer still opens and closes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(GUIDE);
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  await choose(page, 'interrupt', 'Keyframes');
  const drawer = page.locator('#interrupt-dr');
  await page.locator('#interrupt-tg').click();
  await expect.poll(() => translateX(drawer)).toBe(0);
  await page.locator('#interrupt-tg').click();
  await expect.poll(() => translateX(drawer)).toBeLessThan(0);
});

test('a card reopened from the keyboard while closing still opens fully', async ({ page }) => {
  await page.goto(GUIDE);
  const area = page.locator('#expand-area');
  const card = area.locator('.ux-card').first();
  await card.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  await card.focus();
  await page.keyboard.press('Enter');
  const areaWidth = (await area.boundingBox())!.width;
  await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(areaWidth * 0.8);
});

test('every option of a sixteen-option Hick’s round fits on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(GUIDE);
  await choose(page, 'hicks', '16');
  await page.locator('#hicks-go').click();
  const options = page.locator('#hicks-q .ux-opts button');
  await expect(options).toHaveCount(16);
  const box = (await page.locator('#hicks .ux-area').boundingBox())!;
  for (const b of await options.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
    expect(b.top).toBeGreaterThanOrEqual(box.y - 1);
    expect(b.bottom).toBeLessThanOrEqual(box.y + box.height + 1);
  }
});
