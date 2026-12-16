import { expect, test, type Page } from '@playwright/test';

const labels = (page: Page) => page.locator('#pal-list [role="option"] span:first-child').allTextContents();

test.describe('command palette search', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/404');
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.locator('#pal-q')).toBeFocused();
  });

  for (const query of ['bench calibrating', '  CALIBRATING   bench ', 'calibrating, bench!', 'bénch scále', 'essay bench']) {
    test(`finds the essay from "${query}"`, async ({ page }) => {
      await page.locator('#pal-q').fill(query);
      expect(await labels(page)).toEqual(['Calibrating a Bench Scale']);
    });
  }

  test('matches hyphenated and spaced forms alike', async ({ page }) => {
    await page.locator('#pal-q').fill('fixture-game');
    expect(await labels(page)).toContain('Fixture Game');
  });

  test('still refuses a query with a word nothing contains', async ({ page }) => {
    await page.locator('#pal-q').fill('bench zzzz');
    await expect(page.locator('#pal-status')).toHaveText('No matches');
    expect(await labels(page)).toEqual([]);
  });

  test('enter opens the forgiving match', async ({ page }) => {
    await page.locator('#pal-q').fill('scale BENCH');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/writing\/published-essay\/$/);
  });
});
