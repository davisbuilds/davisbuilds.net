import { expect, test, type Locator, type Page } from '@playwright/test';

const marks = (scope: Locator) => scope.locator('use').evaluateAll((els) => els.map((u) => u.getAttribute('href')));
const row = (page: Page, list: string, key: string) =>
  page.locator(`dl[aria-label="${list}"] > div`).filter({ has: page.locator('dt', { hasText: new RegExp(`^${key}$`) }) }).locator('dd');

test.describe('brand marks', () => {
  for (const path of ['/', '/workshop/', '/games/', '/oneshots/fixture-film/', '/games/fixture-game/', '/writing/']) {
    test(`${path}: ids are unique and every mark draws a symbol on the page`, async ({ page }) => {
      await page.goto(path);
      const ids = await page.locator('[id]').evaluateAll((els) => els.map((e) => e.id));
      expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
      for (const ref of new Set(await marks(page.locator('body')))) await expect(page.locator(`symbol${ref}`)).toHaveCount(1);
    });
  }

  for (const path of ['/', '/workshop/', '/oneshots/fixture-film/']) {
    test(`${path}: every mark draws inside its own box`, async ({ page }) => {
      await page.goto(path);
      const boxes = await page.locator('.brand-icon svg').evaluateAll((els) => els.map((svg) => {
        const outer = svg.getBoundingClientRect();
        const drawn = svg.querySelector('use')!.getBoundingClientRect();
        return { outer: [outer.left, outer.top, outer.right, outer.bottom], drawn: [drawn.left, drawn.top, drawn.right, drawn.bottom], visible: outer.width > 0 };
      }));
      expect(boxes.length).toBeGreaterThan(0);
      for (const { outer, drawn, visible } of boxes.filter((b) => b.visible)) {
        expect(drawn[0]).toBeGreaterThanOrEqual(outer[0] - 1);
        expect(drawn[1]).toBeGreaterThanOrEqual(outer[1] - 1);
        expect(drawn[2]).toBeLessThanOrEqual(outer[2] + 1);
        expect(drawn[3]).toBeLessThanOrEqual(outer[3] + 1);
        expect(drawn[2] - drawn[0]).toBeGreaterThan((outer[2] - outer[0]) / 2);
      }
    });
  }

  test('a page that shows no marks ships no sprite', async ({ page }) => {
    await page.goto('/writing/');
    await expect(page.locator('symbol')).toHaveCount(0);
    await page.goto('/oneshots/fixture-plain/');
    await expect(page.locator('symbol')).toHaveCount(0);
  });

  test('control: the duplicate id check sees a duplicate', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => { const s = document.querySelector('symbol')!; document.body.append(Object.assign(document.createElement('i'), { id: s.id })); });
    const ids = await page.locator('[id]').evaluateAll((els) => els.map((e) => e.id));
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toHaveLength(1);
  });

  test('Workshop parts show their language as a named mark alone', async ({ page }) => {
    await page.goto('/workshop/');
    for (const [part, lang, mark] of [['dojo', 'Python', '#brand-python'], ['agentmonitor', 'TypeScript', '#brand-typescript'], ['engram', 'Go', '#brand-go']]) {
      const cell = page.locator(`tr[data-part="${part}"] td`).nth(3);
      await expect(cell).toHaveText('');
      expect(await marks(cell)).toEqual([mark]);
      await expect(cell.getByRole('img', { name: lang, exact: true })).toHaveCount(1);
    }
  });

  test('Workshop figures draw harness marks: beside each openbench wrapper, in place of the engram targets', async ({ page }) => {
    await page.goto('/workshop/');
    const figure = (name: string) => page.locator('.plate').filter({ has: page.getByRole('heading', { name, exact: true }) }).locator('svg.fig');
    const openbench = figure('openbench');
    expect(await marks(openbench)).toEqual(['#brand-codex', '#brand-pi', '#brand-opencode', '#brand-cursor', '#brand-devin']);
    const rows = await openbench.locator('use').evaluateAll((uses) => uses.map((u) => {
      const mark = u.getBoundingClientRect();
      const level = [...u.parentElement!.querySelectorAll('text')].filter((t) => { const r = t.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - (mark.top + mark.height / 2)) < 3 && r.left >= mark.left; });
      const text = level.sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left)[0];
      return { name: text?.textContent ?? null, gap: text ? text.getBoundingClientRect().left - mark.right : null, size: mark.width };
    }));
    expect(rows.map((r) => r.name)).toEqual(['codex', 'pi', 'opencode', 'cursor', 'devin']);
    for (const r of rows) { expect(r.gap).toBeGreaterThan(0); expect(r.size).toBeGreaterThan(8); }
    const engram = figure('engram');
    expect(await marks(engram)).toEqual(['#brand-claude-code', '#brand-codex']);
    await expect(engram.locator('text')).toHaveText(['STORE']);
    await expect(engram).toHaveAccessibleName(/Claude Code and Codex/);
    const inBoxes = await engram.locator('use').evaluateAll((uses) => uses.map((u) => {
      const m = u.getBoundingClientRect();
      return [...u.parentElement!.querySelectorAll('rect')].some((r) => { const b = r.getBoundingClientRect(); return m.left >= b.left && m.right <= b.right && m.top >= b.top && m.bottom <= b.bottom; });
    }));
    expect(inBoxes).toEqual([true, true]);
  });

  test('Source links carry the GitHub mark and keep their name', async ({ page }) => {
    await page.goto('/workshop/');
    const source = page.locator('#applications .part').filter({ has: page.getByRole('heading', { name: 'Influence Index', exact: true }) }).getByRole('link', { name: 'Source' });
    expect(await marks(source)).toEqual(['#brand-github']);
    await page.goto('/games/');
    const game = page.locator('.game').first().getByRole('link', { name: 'Source' });
    expect(await marks(game)).toEqual(['#brand-github']);
    await page.goto('/games/fixture-game/');
    const repo = page.locator('dl[aria-label="Game details"]').getByRole('link');
    await expect(repo).toHaveAccessibleName(/ @ [0-9a-f]{7}$/);
    expect(await marks(repo)).toEqual(['#brand-github']);
  });

  test('the Home patchbay link shows the part language and GitHub as marks, and follows the pad', async ({ page }) => {
    await page.goto('/');
    const link = page.locator('[data-pad-link]');
    await expect(link).toHaveAccessibleName('Python · GitHub ↗');
    expect(await marks(link)).toEqual(['#brand-python', '#brand-github']);
    await page.locator('[data-pad-name="agentmonitor"]').click();
    await expect(link).toHaveAccessibleName('TypeScript · GitHub ↗');
    expect(await marks(link)).toEqual(['#brand-typescript', '#brand-github']);
    await expect(link).toHaveAttribute('href', 'https://github.com/davisbuilds/agentmonitor');
  });

  for (const [path, list, model, modelMark, harness, harnessMark] of [
    ['/oneshots/fixture-film/', 'Run manifest', 'Claude Opus 5.5', '#brand-anthropic', 'Claude Code (cloud session)', '#brand-claude-code'],
    ['/oneshots/fixture-unreleased/', 'Run manifest', 'GPT-6 Astra', '#brand-openai', 'Codex', '#brand-codex'],
  ] as const) {
    test(`${path}: model and harness keep their names, with a mark beside each known one`, async ({ page }) => {
      await page.goto(path);
      await expect(row(page, list, 'Model')).toHaveText(model);
      expect(await marks(row(page, list, 'Model'))).toEqual([modelMark]);
      await expect(row(page, list, 'Harness')).toHaveText(harness);
      expect(await marks(row(page, list, 'Harness'))).toEqual([harnessMark]);
      await expect(page.locator(`dl[aria-label="${list}"] [role="img"]`)).toHaveCount(0);
    });
  }

  test('a run with neither a known model nor a known harness shows no marks', async ({ page }) => {
    await page.goto('/oneshots/fixture-plain/');
    expect(await marks(page.locator('dl[aria-label="Run manifest"]'))).toEqual([]);
  });
});
