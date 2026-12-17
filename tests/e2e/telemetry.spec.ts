import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const fixture = (name: string) => readFileSync(`tests/fixtures/telemetry/${name}.json`, 'utf8');

async function serve(page: Page, body: string, at = '2026-10-07T21:00:00Z') {
  await page.clock.setFixedTime(new Date(at));
  await page.route('**/telemetry.json', (route) => route.fulfill({ contentType: 'application/json', body }));
}
const readout = (page: Page, key: string) => page.locator(`[data-readout="${key}"]`);
const value = (page: Page, key: string) => readout(page, key).locator('[data-value]');
const iconNames = (scope: ReturnType<Page['locator']>) => scope.getByRole('img').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

test.describe('telemetry reader', () => {
  // WHY: Values land without the odometer roll, so each assertion reads final text.
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));

  test('ok: every Home readout shows its number and its age', async ({ page }) => {
    await serve(page, fixture('ok'));
    await page.goto('/');
    await expect(value(page, 'contributions-ytd')).toHaveText('5,755');
    await expect(readout(page, 'contributions-ytd').locator('.oled-head').getByRole('img', { name: 'GitHub' })).toBeVisible();
    await expect(readout(page, 'contributions-ytd').locator('.oled-head > span').first()).toHaveText('· 2026');
    await expect(readout(page, 'contributions-ytd').locator('[data-read]')).toHaveText('2026-10-07 · 1h ago');
    await expect(readout(page, 'contributions-ytd').locator('.oled-head')).toHaveText('· 20262026-10-07 · 1h ago');
    await expect(readout(page, 'contributions-ytd').locator('.live')).toHaveCount(0);
    await expect(readout(page, 'contributions-ytd').locator('.yr .n')).toHaveText(['21', '248', '5,755']);
    await expect(value(page, 'pull-requests-30d')).toHaveText('414');
    await page.locator('[data-oled-tab="fleet"]').click();
    await expect(value(page, 'agent-sessions-30d')).toHaveText('287');
    await expect(value(page, 'tokens-30d')).toHaveText('4.6B');
    await expect(readout(page, 'agent-sessions-30d').locator('[data-read]')).toHaveText('2026-10-07 · 1h ago');
    await expect(page.locator('[data-hosts]')).toBeHidden();
    await expect(readout(page, 'harness-bars').locator('[data-bars] .yr')).toHaveText(['201', '70', '16']);
    expect(await iconNames(readout(page, 'harness-bars').locator('[data-bars]'))).toEqual(['Codex', 'Claude Code', 'Antigravity']);
    await expect(readout(page, 'harness-bars').locator('[data-period]')).toHaveText('share of all 287 sessions, by harness · 2026-09-08 to 2026-10-07 UTC');
    await expect(readout(page, 'harness-sessions').locator('.harness > div')).toHaveText(['985', '239', '62']);
    expect(await iconNames(readout(page, 'harness-sessions').locator('.harness'))).toEqual(['Codex', 'Claude Code', 'Antigravity']);
    await expect(readout(page, 'harness-sessions').locator('[data-since]')).toHaveText('sessions since 2026-02-04');
    for (const key of ['contributions-ytd', 'tokens-30d', 'weekly-contributions']) {
      await expect(readout(page, key)).toHaveAttribute('data-state', 'ok');
      await expect(readout(page, key)).not.toHaveClass(/is-stale/);
    }
  });

  test('ok: the weekly chart draws every week and the crosshair reads one', async ({ page }) => {
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="weekly"]').click();
    const chart = readout(page, 'weekly-contributions');
    await expect(chart.locator('svg rect.bar')).toHaveCount(53);
    await expect(chart.locator('[data-cross]')).toHaveText('Peak 348 · week of 2026-09-27 · hover to read any week');
    const ticks = await chart.locator('svg text.axis').allTextContents();
    expect(ticks.filter((t) => /^[\d,]+$/.test(t))).toEqual(['0', '100', '200', '300', '400', '500']);
    const box = (await chart.locator('svg').boundingBox())!;
    await chart.locator('svg').hover({ position: { x: box.width - 12, y: box.height / 2 } });
    await expect(chart.locator('[data-cross]')).toHaveText('Week of 2026-10-04 · 63 contributions · in progress');
  });

  test('ok: a series that starts mid-week dates every bar by its real Sunday-to-Saturday week', async ({ page }) => {
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="weekly"]').click();
    const chart = readout(page, 'weekly-contributions');
    await expect(chart.locator('.oled-head > span').first()).toHaveText('Weekly · 53 wks');
    await expect(chart.locator('svg')).toHaveAttribute('aria-label', 'Bar chart of GitHub contributions in Sunday-to-Saturday weeks: 53 weeks from 2025-10-07 through the week of 2026-10-04, which is in progress; the first week covers only 2025-10-07 to 2025-10-11. Peak: 348 in the week of 2026-09-27.');
    const bars = await chart.locator('svg rect.bar').evaluateAll((els) => els.map((el) => ({ x: Number(el.getAttribute('x')), w: Number(el.getAttribute('width')), fill: el.getAttribute('fill') })));
    expect(bars[0].fill).toBe('url(#hatch)');
    expect(bars[1].fill).not.toBe('url(#hatch)');
    const svgBox = (await chart.locator('svg').boundingBox())!;
    const viewWidth = Number((await chart.locator('svg').getAttribute('viewBox'))!.split(' ')[2]);
    const readAt = async (i: number) => {
      await chart.locator('svg').hover({ position: { x: (bars[i].x + bars[i].w / 2) * (svgBox.width / viewWidth), y: svgBox.height / 2 } });
      return chart.locator('[data-cross]').textContent();
    };
    expect(await readAt(0)).toBe('5 days from 2025-10-07 · 0 contributions');
    expect(await readAt(1)).toBe('Week of 2025-10-12 · 0 contributions');
    expect(await readAt(9)).toBe('Week of 2025-12-07 · 10 contributions');
    const dec = chart.locator('svg text.axis', { hasText: /^Dec$/ });
    expect(Math.abs(Number(await dec.getAttribute('x')) - bars[9].x)).toBeLessThan(2);
  });

  test('ok: at 390 px the weekly chart fits its box, with readable labels that do not collide', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="weekly"]').click();
    const chart = readout(page, 'weekly-contributions');
    await expect(chart.locator('svg rect.bar')).toHaveCount(53);
    const fit = await chart.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(fit.scroll).toBeLessThanOrEqual(fit.client);
    const labels = await chart.locator('svg text.axis').evaluateAll((els) => els.map((e) => {
      const r = e.getBoundingClientRect();
      return { text: e.textContent, left: r.left, right: r.right, top: r.top, height: r.height };
    }));
    for (const l of labels) expect(l.height, `${l.text} renders at a readable size`).toBeGreaterThanOrEqual(9);
    const months = labels.filter((l) => /^[A-Z][a-z]{2}$/.test(l.text ?? '')).sort((a, b) => a.left - b.left);
    expect(months.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < months.length; i++) expect(months[i].left, `${months[i].text} clears ${months[i - 1].text}`).toBeGreaterThan(months[i - 1].right + 2);
    const box = (await chart.locator('svg').boundingBox())!;
    await chart.locator('svg').click({ position: { x: box.width - 3, y: box.height / 2 } });
    const cross = chart.locator('[data-cross]');
    await expect(cross).toHaveText('Week of 2026-10-04 · 63 contributions · in progress');
    const clip = await cross.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight }));
    expect(clip.scroll, 'the readout is not cut off at the side').toBeLessThanOrEqual(clip.client);
    expect(clip.scrollH, 'the readout is not cut off below').toBeLessThanOrEqual(clip.clientH);
    const range = await cross.evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const text = r.getBoundingClientRect(), pane = el.closest('.oled-pane')!.getBoundingClientRect();
      return { right: text.right, paneRight: pane.right };
    });
    expect(range.right).toBeLessThanOrEqual(range.paneRight);
  });

  test('ok: at 1280 px the weekly readout stays on one line', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="weekly"]').click();
    const chart = readout(page, 'weekly-contributions');
    await expect(chart.locator('svg rect.bar')).toHaveCount(53);
    const box = (await chart.locator('svg').boundingBox())!;
    const cross = chart.locator('[data-cross]');
    const idle = (await cross.boundingBox())!.height;
    await chart.locator('svg').hover({ position: { x: box.width - 3, y: box.height / 2 } });
    await expect(cross).toHaveText('Week of 2026-10-04 · 63 contributions · in progress');
    expect((await cross.boundingBox())!.height).toBe(idle);
    expect(await cross.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  test('ok: hosts whose 30-day windows end on different days are captioned as separate windows', async ({ page }) => {
    const body = JSON.parse(fixture('ok'));
    const [macbook] = body.sources.agents.hosts;
    body.sources.agents.hosts.push({ ...macbook, host: 'mac-mini', read_at: '2026-10-06T20:00:00Z', window_30d: { from: '2026-09-07', to: '2026-10-06', time_zone: 'UTC' } });
    body.sources.agents.read_at = '2026-10-06T20:00:00Z';
    await serve(page, JSON.stringify(body));
    await page.goto('/');
    await page.locator('[data-oled-tab="fleet"]').click();
    const period = readout(page, 'harness-bars').locator('[data-period]');
    await expect(period).toHaveText('share of all 574 sessions, by harness · 30 days per host, to 2026-10-06 and 2026-10-07 UTC');
    await page.setViewportSize({ width: 390, height: 844 });
    const fit = await period.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(fit.scroll).toBeLessThanOrEqual(fit.client);
  });

  test('ok: with more harnesses than bars, each bar is its share of every session, not of the bars shown', async ({ page }) => {
    const body = JSON.parse(fixture('ok'));
    const [macbook] = body.sources.agents.hosts;
    macbook.sessions_30d = 200;
    macbook.harness_30d = [{ name: 'Codex', sessions: 100 }, { name: 'Claude Code', sessions: 50 }, { name: 'Antigravity', sessions: 30 }, { name: 'Pi', sessions: 20 }];
    await serve(page, JSON.stringify(body));
    await page.goto('/');
    await page.locator('[data-oled-tab="fleet"]').click();
    const bars = readout(page, 'harness-bars');
    await expect(bars.locator('[data-bars] .yr')).toHaveText(['100', '50', '30']);
    expect(await iconNames(bars.locator('[data-bars]'))).toEqual(['Codex', 'Claude Code', 'Antigravity']);
    expect(await bars.locator('[data-bars] .fill').evaluateAll((els) => els.map((e) => (e as HTMLElement).style.width))).toEqual(['50%', '25%', '15%']);
    await expect(bars.locator('[data-period]')).toHaveText('share of all 200 sessions, by harness · 2026-09-08 to 2026-10-07 UTC');
  });

  const trackLefts = (bars: ReturnType<Page['locator']>) => bars.locator('.track').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));

  test('ok: a harness without an icon keeps its name as text, and every bar still starts at the same place', async ({ page }) => {
    const body = JSON.parse(fixture('ok'));
    const [macbook] = body.sources.agents.hosts;
    macbook.sessions_30d = 100;
    macbook.harness_30d = [{ name: 'Other', sessions: 60 }, { name: 'Gemini CLI', sessions: 30 }, { name: 'OpenCode', sessions: 5 }, { name: 'Pi', sessions: 5 }];
    await serve(page, JSON.stringify(body));
    await page.goto('/');
    await page.locator('[data-oled-tab="fleet"]').click();
    const bars = readout(page, 'harness-bars').locator('[data-bars]');
    await expect(bars.locator('.yr')).toHaveText(['Other60', '30', '5']);
    expect(await iconNames(bars)).toEqual(['Gemini CLI', 'OpenCode']);
    expect(new Set(await trackLefts(bars)).size).toBe(1);
  });

  test('ok: with only marks, the name column shrinks to the marks', async ({ page }) => {
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="fleet"]').click();
    const bars = readout(page, 'harness-bars').locator('[data-bars]');
    await expect(bars.locator('.yr')).toHaveCount(3);
    const lefts = await trackLefts(bars);
    expect(new Set(lefts).size).toBe(1);
    const labelLeft = await bars.locator('.yr > :first-child').first().evaluate((e) => e.getBoundingClientRect().left);
    expect(lefts[0] - labelLeft).toBeLessThanOrEqual(32);
  });

  test('ok: every brand icon draws a symbol from the page sprite', async ({ page }) => {
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="fleet"]').click();
    await expect(readout(page, 'harness-bars').locator('[data-bars] .yr')).toHaveCount(3);
    const refs = await page.locator('[data-readout] use').evaluateAll((els) => els.map((u) => u.getAttribute('href') ?? ''));
    expect(refs.length).toBe(7);
    for (const ref of new Set(refs)) await expect(page.locator(`symbol${ref}`)).toHaveCount(1);
    for (const icon of await readout(page, 'harness-bars').getByRole('img').all()) {
      const box = (await icon.boundingBox())!;
      expect(box.width).toBeGreaterThan(8);
      expect(box.height).toBeGreaterThan(8);
    }
  });

  test('ok: a peak in the partial first week is captioned by its days, not as a whole week', async ({ page }) => {
    const body = JSON.parse(fixture('ok'));
    body.sources.github.weekly_contributions.counts = Array.from({ length: 53 }, (_, i) => (i === 0 ? 99 : 1));
    await serve(page, JSON.stringify(body));
    await page.goto('/');
    await page.locator('[data-oled-tab="weekly"]').click();
    const chart = readout(page, 'weekly-contributions');
    await expect(chart.locator('[data-cross]')).toHaveText('Peak 99 · 5 days from 2025-10-07 · hover to read any week');
    await expect(chart.locator('svg')).toHaveAttribute('aria-label', /Peak: 99 from 2025-10-07 to 2025-10-11\.$/);
  });

  test('ok: at 390 px the Fleet pane shows its whole 30-day window', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="fleet"]').click();
    const period = readout(page, 'harness-bars').locator('[data-period]');
    await expect(period).toHaveText('share of all 287 sessions, by harness · 2026-09-08 to 2026-10-07 UTC');
    const fit = await period.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(fit.scroll).toBeLessThanOrEqual(fit.client);
    const dates = period.locator('.date');
    await expect(dates).toHaveText(['2026-09-08', '2026-10-07']);
    for (const d of await dates.all()) expect(await d.evaluate((el) => el.getClientRects().length), 'a date never breaks across lines').toBe(1);
  });

  for (const [name, peak, top] of [['the published 460-contribution peak', 460, 600], ['just above the old boundary', 401, 500], ['larger weeks', 500, 600], ['all-zero weeks', 0, 4], ['large counts', 10_000, 12_000]] as const) {
    test(`the weekly axis fits ${name} with readable ticks and no clipped bars`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const body = JSON.parse(fixture('ok'));
      body.sources.github.weekly_contributions.counts = Array.from({ length: 53 }, (_, i) => i === 30 ? peak : 0);
      await serve(page, JSON.stringify(body));
      await page.goto('/');
      await page.locator('[data-oled-tab="weekly"]').click();
      const chart = readout(page, 'weekly-contributions');
      await expect(chart.locator('svg rect.bar')).toHaveCount(53);
      const ticks = await chart.locator('svg text.axis').allTextContents();
      expect(ticks.filter((t) => /^[\d,]+$/.test(t)).at(-1)).toBe(top.toLocaleString('en-US'));
      const svg = chart.locator('svg');
      const svgBox = (await svg.boundingBox())!;
      for (const label of await svg.locator('text.axis').all()) {
        const box = (await label.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(svgBox.x);
        expect(box.height).toBeGreaterThanOrEqual(9);
      }
      const bars = await chart.locator('svg rect.bar').evaluateAll((els) => els.map((el) => ({ y: Number(el.getAttribute('y')), h: Number(el.getAttribute('height')) })));
      expect(bars.every(({ y, h }) => y >= 18 && h >= 0)).toBe(true);
      if (peak > 0) expect(bars[30].h).toBeGreaterThan(80);
      await expect(chart.locator('[data-cross]')).toContainText(`Peak ${peak.toLocaleString('en-US')}`);
    });
  }

  test('ok: the Workshop figure draws the harness mix', async ({ page }) => {
    await serve(page, fixture('ok'));
    await page.goto('/workshop/');
    const mix = readout(page, 'harness-mix');
    await expect(mix.locator('[data-empty]')).toHaveText('');
    await expect(mix.locator('[data-total]')).toHaveText('1,286 all-time · ');
    await expect(mix.locator('[data-read]')).toHaveText('2026-10-07 · 1h ago');
    await expect(mix.locator('[data-bar] rect')).toHaveCount(3);
    await expect(mix.locator('[data-bar] text')).toHaveText(['77%', '19%']);
    expect(await mix.locator('[data-bar] use').evaluateAll((els) => els.map((u) => u.getAttribute('href')))).toEqual(['#brand-codex', '#brand-claude-code']);
    const [icon, text] = [await mix.locator('[data-bar] use').first().boundingBox(), await mix.locator('[data-bar] text').first().boundingBox()];
    expect(icon!.x + icon!.width).toBeLessThanOrEqual(text!.x + 0.5);
  });

  test('stale: a source over 3 hours old dims and shows its age without the word stale', async ({ page }) => {
    await serve(page, fixture('stale'));
    await page.goto('/');
    const ytd = readout(page, 'contributions-ytd');
    await expect(ytd).toHaveClass(/is-stale/);
    await expect(ytd.locator('[data-read]')).toHaveText('2026-10-07 · 6h ago');
    await expect(value(page, 'contributions-ytd')).toHaveText('5,755');
    await page.locator('[data-oled-tab="fleet"]').click();
    const sessions = readout(page, 'agent-sessions-30d');
    await expect(sessions).toHaveClass(/is-stale/);
    await expect(sessions.locator('[data-read]')).toHaveText('2026-10-05 · 2d ago');
    await expect(page.locator('[data-hosts]')).toHaveText('macbook last reported 2d ago');
  });

  test('stale: the Workshop harness mix dims and shows its age', async ({ page }) => {
    await serve(page, fixture('stale'));
    await page.goto('/workshop/');
    const mix = readout(page, 'harness-mix');
    await expect(mix).toHaveClass(/is-stale/);
    await expect(mix.locator('[data-read]')).toHaveText('2026-10-05 · 2d ago');
    expect(Number(await mix.locator('[data-bar]').evaluate((g) => getComputedStyle(g).opacity))).toBeLessThan(1);
  });

  test('the Workshop harness mix draws its marks in the readout colour, in light mode too', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await serve(page, fixture('ok'));
    await page.goto('/workshop/');
    const mix = readout(page, 'harness-mix');
    await expect(mix.locator('use')).toHaveCount(2);
    const ink = await mix.locator('text').first().evaluate((t) => getComputedStyle(t).fill);
    expect(await mix.locator('use').evaluateAll((els) => els.map((u) => getComputedStyle(u).color))).toEqual([ink, ink]);
  });

  test('unavailable: the Workshop harness mix says so, with its last reading', async ({ page }) => {
    await serve(page, fixture('unavailable'));
    await page.goto('/workshop/');
    const mix = readout(page, 'harness-mix');
    await expect(mix.locator('[data-empty]')).toHaveText('harness mix unavailable');
    await expect(mix.locator('[data-read]')).toHaveText('no reading yet');
    await expect(mix.locator('[data-bar] rect')).toHaveCount(0);
  });

  test('stale: an ok reading turns stale once it is over 3 hours old', async ({ page }) => {
    await serve(page, fixture('ok'), '2026-10-07T23:30:00Z');
    await page.goto('/');
    await expect(readout(page, 'contributions-ytd')).toHaveClass(/is-stale/);
    await expect(readout(page, 'contributions-ytd').locator('[data-read]')).toHaveText('2026-10-07 · 3h ago');
  });

  test('unavailable: a document served more than 7 days after its readings shows them unavailable, with when they were read', async ({ page }) => {
    await serve(page, fixture('ok'), '2026-10-15T00:00:00Z');
    await page.goto('/');
    const ytd = readout(page, 'contributions-ytd');
    await expect(ytd).toHaveAttribute('data-state', 'unavailable');
    await expect(value(page, 'contributions-ytd')).toHaveText('unavailable');
    await expect(ytd.locator('[data-read]')).toHaveText('last read 2026-10-07 · 7d ago');
    await expect(ytd.locator('[data-years]')).toBeHidden();
    await expect(readout(page, 'weekly-contributions')).toHaveAttribute('data-state', 'unavailable');
    await expect(readout(page, 'weekly-contributions').locator('svg')).toHaveCount(0);
    await page.locator('[data-oled-tab="fleet"]').click();
    for (const key of ['agent-sessions-30d', 'tokens-30d', 'harness-bars']) await expect(value(page, key)).toHaveText('unavailable');
    await expect(readout(page, 'agent-sessions-30d').locator('[data-read]')).toHaveText('last read 2026-10-07 · 7d ago');
    for (const v of await page.locator('[data-readout] [data-value]').all()) await expect(v).not.toHaveText(/\d/);
  });

  test('stale: a host that has not reported for 48 hours is named, though the document said ok', async ({ page }) => {
    await serve(page, fixture('ok'), '2026-10-10T00:00:00Z');
    await page.goto('/');
    await page.locator('[data-oled-tab="fleet"]').click();
    const sessions = readout(page, 'agent-sessions-30d');
    await expect(sessions).toHaveClass(/is-stale/);
    await expect(value(page, 'agent-sessions-30d')).toHaveText('287');
    await expect(page.locator('[data-hosts]')).toHaveText('macbook last reported 2d ago');
  });

  test('a reading from the future (a slow visitor clock) says under an hour ago', async ({ page }) => {
    await serve(page, fixture('ok'), '2026-10-07T19:30:00Z');
    await page.goto('/');
    await expect(readout(page, 'contributions-ytd').locator('[data-read]')).toHaveText('2026-10-07 · <1h ago');
  });

  test('unavailable: the word, with the last reading, never a number', async ({ page }) => {
    await serve(page, fixture('unavailable'));
    await page.goto('/');
    await expect(value(page, 'contributions-ytd')).toHaveText('unavailable');
    await expect(readout(page, 'contributions-ytd').locator('[data-read]')).toHaveText('last read 2026-09-28 · 9d ago');
    await expect(readout(page, 'contributions-ytd').locator('.oled-head').getByRole('img', { name: 'GitHub' })).toBeVisible();
    await expect(value(page, 'agent-sessions-30d')).toHaveText('unavailable');
    await expect(readout(page, 'agent-sessions-30d').locator('[data-read]')).toHaveText('no reading yet');
    await expect(readout(page, 'weekly-contributions').locator('.oled-head > span').first()).toHaveText('Weekly');
    for (const v of await page.locator('[data-readout] [data-value]').all()) await expect(v).not.toHaveText(/\d/);
  });

  test('a document published before schema 2 still shows its GitHub readings, and its agents as unavailable', async ({ page }) => {
    await serve(page, fixture('v1'));
    await page.goto('/');
    await expect(value(page, 'contributions-ytd')).toHaveText('5,755');
    await expect(readout(page, 'contributions-ytd')).toHaveAttribute('data-state', 'ok');
    for (const key of ['agent-sessions-30d', 'tokens-30d', 'harness-bars']) {
      await expect(value(page, key)).toHaveText('unavailable');
      await expect(readout(page, key)).toHaveAttribute('data-state', 'unavailable');
    }
    await expect(readout(page, 'agent-sessions-30d').locator('[data-read]')).toHaveText('last read 2026-10-07 · 1h ago');
    await page.locator('[data-oled-tab="weekly"]').click();
    await expect(readout(page, 'weekly-contributions').locator('[data-cross]')).toHaveText('Peak 348 · week of 2026-09-27 · hover to read any week');
  });

  test('an agents source marked ok with no host counted reads unavailable, never zero', async ({ page }) => {
    const body = JSON.parse(fixture('ok'));
    body.sources.agents.hosts = [];
    await serve(page, JSON.stringify(body));
    await page.goto('/');
    for (const key of ['agent-sessions-30d', 'tokens-30d', 'harness-bars']) await expect(value(page, key)).toHaveText('unavailable');
    await expect(value(page, 'contributions-ytd')).toHaveText('5,755');
    await page.goto('/workshop/');
    await expect(readout(page, 'harness-mix').locator('[data-empty]')).toHaveText('harness mix unavailable');
    await expect(readout(page, 'harness-mix').locator('[data-total]')).toHaveText('');
  });

  for (const [name, body] of [['an older schema', fixture('old-schema')], ['a body that is not JSON', '<html>oops</html>']] as const) {
    test(`${name}: every readout is unavailable`, async ({ page }) => {
      await serve(page, body);
      await page.goto('/');
      await expect(readout(page, 'contributions-ytd')).toHaveAttribute('data-state', 'unavailable');
      await expect(readout(page, 'contributions-ytd').locator('[data-read]')).toHaveText('no valid reading');
      await expect(readout(page, 'contributions-ytd').locator('.oled-head').getByRole('img', { name: 'GitHub' })).toBeVisible();
      for (const v of await page.locator('[data-readout] [data-value]').all()) await expect(v).toHaveText('unavailable');
    });
  }

  test('markup in a label injects nothing and runs nothing', async ({ page }) => {
    const problems: string[] = [];
    page.on('dialog', (d) => { problems.push(`dialog: ${d.message()}`); void d.dismiss(); });
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(e.message));
    await serve(page, fixture('markup'));
    await page.goto('/');
    await expect(value(page, 'contributions-ytd')).toHaveText('5,755');
    await expect(readout(page, 'agent-sessions-30d')).toHaveAttribute('data-state', 'unavailable');
    await expect(readout(page, 'harness-sessions')).toHaveAttribute('data-state', 'unavailable');
    expect(await page.locator('[data-readout] img, [data-readout] script, [onerror]').count()).toBe(0);
    expect(await page.title()).not.toBe('pwned');
    expect(problems).toEqual([]);
  });

  test('control: the markup check would see an injected element', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => document.querySelector('[data-readout] [data-value]')!.insertAdjacentHTML('beforeend', '<img src=x onerror="void 0">'));
    expect(await page.locator('[data-readout] img, [data-readout] script, [onerror]').count()).toBe(1);
  });
});

test.describe('ages keep counting on an open page', () => {
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));
  const open = async (page: Page, name: string, body = fixture(name)) => {
    await page.clock.install({ time: new Date('2026-10-07T21:00:00Z') });
    await page.route('**/telemetry.json', (route) => route.fulfill({ contentType: 'application/json', body }));
    await page.goto('/');
  };

  test('a host that ages out leaves the totals but stays named as unavailable', async ({ page }) => {
    const d = JSON.parse(fixture('ok'));
    const [macbook] = d.sources.agents.hosts;
    d.sources.agents = {
      status: 'stale', read_at: '2026-10-03T21:00:00Z',
      hosts: [macbook, {
        ...macbook, host: 'mac-mini', status: 'stale', read_at: '2026-10-03T21:00:00Z', sessions_30d: 13, tokens_30d: 1000,
        window_30d: { from: '2026-09-04', to: '2026-10-03', time_zone: 'UTC' }, harness_30d: [{ name: 'Codex', sessions: 13 }],
      }],
    };
    await open(page, 'two-hosts', JSON.stringify(d));
    await page.locator('[data-oled-tab="fleet"]').click();
    const note = page.locator('[data-hosts]');
    await expect(value(page, 'agent-sessions-30d')).toHaveText('300');
    await expect(note).toHaveText('mac-mini last reported 4d ago');
    await page.clock.fastForward(73 * 3_600_000);
    await expect(value(page, 'agent-sessions-30d')).toHaveText('287');
    await expect(note).toHaveText('macbook last reported 3d ago · mac-mini unavailable, last reported 7d ago');
    await expect(note).toBeVisible();
    await expect(value(page, 'tokens-30d')).toHaveText('4.6B');
  });

  test('an unavailable source\'s last reading', async ({ page }) => {
    await open(page, 'unavailable');
    const read = readout(page, 'contributions-ytd').locator('[data-read]');
    await expect(read).toHaveText('last read 2026-09-28 · 9d ago');
    await page.clock.fastForward('24:00:00');
    await expect(read).toHaveText('last read 2026-09-28 · 10d ago');
  });

  test('a reading turns unavailable on an open page once it is 7 days old', async ({ page }) => {
    await open(page, 'stale');
    await page.locator('[data-oled-tab="fleet"]').click();
    await expect(value(page, 'agent-sessions-30d')).toHaveText('287');
    await expect(readout(page, 'harness-bars').locator('[data-bars] .yr')).toHaveCount(3);
    await page.clock.fastForward(120 * 3_600_000);
    await expect(value(page, 'agent-sessions-30d')).toHaveText('unavailable');
    await expect(readout(page, 'agent-sessions-30d').locator('[data-read]')).toHaveText('last read 2026-10-05 · 7d ago');
    await expect(readout(page, 'harness-bars').locator('[data-bars] .yr')).toHaveCount(0);
    await expect(value(page, 'harness-bars')).toHaveText('unavailable');
    await expect(value(page, 'contributions-ytd')).toHaveText('5,755');
  });

  test('a quiet host\'s last report', async ({ page }) => {
    await open(page, 'stale');
    const note = page.locator('[data-hosts]');
    await expect(note).toHaveText('macbook last reported 2d ago');
    await page.clock.fastForward('24:00:00');
    await expect(note).toHaveText('macbook last reported 3d ago');
  });

  test('control: an ok reading\'s age advances', async ({ page }) => {
    await open(page, 'ok');
    const read = readout(page, 'contributions-ytd').locator('[data-read]');
    await expect(read).toHaveText('2026-10-07 · 1h ago');
    await page.clock.fastForward('01:00:00');
    await expect(read).toHaveText('2026-10-07 · 2h ago');
  });
});

test('the odometer rolls into the number and settles to plain text', async ({ page }) => {
  // WHY: A fake clock that only moves when told, so the roll can be caught midway.
  await page.clock.install({ time: new Date('2026-10-07T21:00:00Z') });
  await page.route('**/telemetry.json', (route) => route.fulfill({ contentType: 'application/json', body: fixture('ok') }));
  await page.goto('/');
  const v = value(page, 'contributions-ytd');
  await expect(v.locator('.odo')).toHaveCount(1);
  await expect(v.locator('.sr-only')).toHaveText('5,755');
  await page.clock.runFor(3000);
  await expect(v.locator('.odo')).toHaveCount(0);
  await expect(v).toHaveText('5,755');
});

test.describe('on a touch screen', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  test('the chart caption says tap, not hover', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="weekly"]').click();
    await expect(readout(page, 'weekly-contributions').locator('[data-cross]')).toHaveText('Peak 348 · week of 2026-09-27 · tap to read any week');
  });

  test('a tapped week stays in the caption after the finger lifts', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await serve(page, fixture('ok'));
    await page.goto('/');
    await page.locator('[data-oled-tab="weekly"]').click();
    const chart = readout(page, 'weekly-contributions');
    await chart.locator('svg rect.bar').first().waitFor({ state: 'attached' });
    const box = (await chart.locator('svg').boundingBox())!;
    await chart.locator('svg').tap({ position: { x: box.width - 3, y: box.height / 2 } });
    await page.waitForTimeout(300);
    await expect(chart.locator('[data-cross]')).toHaveText('Week of 2026-10-04 · 63 contributions · in progress');
  });
});
