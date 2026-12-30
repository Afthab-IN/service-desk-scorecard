import { expect, test, type Page } from '@playwright/test';

const OUT = 'docs/screenshots';

async function shoot(page: Page, name: string) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

test('capture README screenshots', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.goto('/');
  await expect(page.locator('main h1')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Hide this panel' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
  await shoot(page, 'scoreboard');

  await page.goto('/recurring');
  await expect(page.getByTestId('recurring-list')).toBeVisible();
  await shoot(page, 'recurring-issues');

  await page.goto('/reports/eod?view=week&who=mb&day=2026-10-07');
  await expect(page.getByTestId('eod-text')).toContainText('*Week of');
  await shoot(page, 'eod-week');

  await page.goto('/trends');
  await expect(page.getByTestId('heatmap')).toBeVisible();
  await page.getByTestId('heatmap').evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120);
  });
  await shoot(page, 'workload-heat-map');
});
