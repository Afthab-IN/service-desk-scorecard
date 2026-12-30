import { expect, test, type Page } from '@playwright/test';

async function ready(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.locator('main h1').first()).toBeVisible({ timeout: 20_000 });
}

test('the scoreboard explains itself and the Start here panel can be hidden for good', async ({ page }) => {
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Start here' })).toBeVisible();
  const board = page.getByTestId('board');
  await expect(board.locator('[data-kpi]')).toHaveCount(10);
  await expect(board.getByRole('img', { name: /percent resolved inside SLA/ })).toBeVisible();
  await expect(page.getByTestId('sla-by-priority').locator('[data-priority]')).toHaveCount(4);
  await expect(page.getByTestId('season-chart')).toBeVisible();
  await page.getByRole('button', { name: 'Hide this panel' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('main h1')).toHaveText('Scoreboard');
  await expect(page.getByRole('heading', { name: 'Start here' })).toHaveCount(0);
});

test('switching the period moves every figure and the URL', async ({ page }) => {
  await ready(page);
  await expect(page.locator('.page-head .lede')).toContainText('Q4 2026, compared with Q3 2026');
  const before = await page
    .getByTestId('board')
    .locator('[data-kpi="created"] .led')
    .getAttribute('aria-label');
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Month' }).click();
  await expect(page).toHaveURL(/p=2026-12/);
  await expect(page.locator('.page-head .lede')).toContainText('December 2026, compared with November 2026');
  await page.getByRole('button', { name: 'Previous: November 2026' }).click();
  await expect(page).toHaveURL(/p=2026-11/);
  const after = await page
    .getByTestId('board')
    .locator('[data-kpi="created"] .led')
    .getAttribute('aria-label');
  expect(after).not.toBe(before);
  // The first month has nothing before it.
  await page.goto('/?p=2026-01');
  await expect(page.getByRole('button', { name: 'Previous: December 2025' })).toBeDisabled();
});

test('the EOD message has the team format, copies, and follows the work log', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ready(page, '/reports/eod');
  const text = page.getByTestId('eod-text');
  await expect(text).toHaveText(/^\*EOD: Wed 30 Dec\*\n- Support: \d+\n- Endpoint items: \d+(\n- .+)*$/);
  const support = Number((await text.innerText()).match(/Support: (\d+)/)![1]);
  await expect(page.getByRole('heading', { name: `Tickets worked: ${support}` })).toBeVisible();

  await page.getByRole('button', { name: 'Copy EOD' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await text.innerText());

  await page.getByLabel('Endpoint items').fill('9');
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Item 2', { exact: true }).fill('Vendor call with ChartWell about the lab interface');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(text).toContainText('- Endpoint items: 9');
  await expect(text).toContainText('- Vendor call with ChartWell about the lab interface');

  await page.getByLabel('Endpoint items').fill('lots');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('whole number');

  await page.getByRole('group', { name: 'Message' }).getByRole('button', { name: 'Week' }).click();
  await expect(text).toHaveText(
    /^\*Week of Mon 28 Dec: Support: \d+, Endpoint items: \d+\*\n\n\*EOD: Mon 28 Dec\*/,
  );
  expect((await text.innerText()).match(/\*EOD: /g)).toHaveLength(3);

  await page.goto('/reports/eod?day=2026-10-12&who=all&view=week');
  await expect(text).toHaveText(/^\*Week of Mon 12 Oct: Support: \d+, Endpoint items: \d+\*/);
  expect((await text.innerText()).match(/\*EOD: /g)).toHaveLength(5);
});

test('recurring issues can be planned, shipped and exported', async ({ page }) => {
  await ready(page, '/recurring');
  const first = page.getByTestId('recurring-list').locator('li.issue').first();
  await expect(first).toContainText('hours a year back');
  await first.getByRole('button', { name: 'Plan it' }).click();
  await expect(first.locator('.pill', { hasText: 'Planned' })).toBeVisible();
  await first.getByRole('button', { name: 'Mark shipped' }).click();
  await expect(first.locator('.pill', { hasText: 'Shipped' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toBe('recurring-issues.csv');
  await page.getByRole('button', { name: /^Show all \d+$/ }).click();
  expect(await page.getByTestId('recurring-list').locator('li.issue').count()).toBeGreaterThan(10);
});

test('annotations can be added and deleted, and another tab sees them', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await ready(a, '/trends');
  await ready(b, '/');
  await a.getByLabel('Date', { exact: true }).fill('2026-12-14');
  await a.getByLabel('Label', { exact: true }).fill('New laptops for billing');
  await a.getByRole('button', { name: 'Add annotation' }).click();
  await expect(a.getByText('Annotation added.')).toBeVisible();
  await expect(b.getByRole('list', { name: 'Annotations' })).toContainText('New laptops for billing');
  await a.getByRole('button', { name: 'Delete annotation: New laptops for billing' }).click();
  await expect(b.getByRole('list', { name: 'Annotations' })).not.toContainText('New laptops for billing');
  await a.close();
  await b.close();
});

test('tickets filter, open with an SLA explanation, and export', async ({ page }) => {
  await ready(page, '/tickets');
  await page.getByLabel('Priority').selectOption('P1');
  await expect(page).toHaveURL(/pri=P1/);
  const rows = page.getByTestId('tickets-table').locator('tbody tr');
  expect(await rows.count()).toBeGreaterThan(0);
  for (const pill of await rows.locator('.pill.p1').all()) await expect(pill).toHaveText('P1');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export \d+ shown as CSV/ }).click();
  expect((await download).suggestedFilename()).toBe('tickets-filtered.csv');
  await rows.first().getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'SLA clocks' })).toBeVisible();
  await expect(page.getByText('24 hour clock')).toBeVisible();
  await expect(page.getByTestId('timeline').locator('li')).not.toHaveCount(0);
  await ready(page, '/tickets/NOPE-1');
  await expect(page.locator('main h1')).toHaveText('Ticket not found');
});

test('the leadership report prints as a clean document', async ({ page }) => {
  await ready(page, '/reports/leadership?p=W2026-12-14');
  await expect(page.locator('#report-title')).toContainText('14 Dec');
  await page.getByRole('button', { name: 'Monthly' }).click();
  await expect(page.locator('#report-title')).toHaveText('December 2026');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('.footer')).toBeHidden();
  await expect(page.getByRole('button', { name: /Print or save as PDF/ })).toBeHidden();
  const report = page.getByTestId('report');
  for (const h of [
    'Summary',
    'Scorecard',
    'SLA by priority',
    'What people asked for',
    'Critical incidents',
    'Backlog',
    'What to automate next',
  ]) {
    await expect(report.getByRole('heading', { name: h, exact: true })).toBeVisible();
  }
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(255, 255, 255)');
});

test('importing a CSV reports bad rows, and reset brings the demo back', async ({ page }) => {
  await ready(page, '/method');
  const csv = [
    'id,title,category,channel,priority,requester,department,location,assignee,created,first_response,resolved,resolution_code,resolution_note,work_minutes',
    'T-1,Printer jammed,print,walk-up,P3,Ana Ruiz,Front Desk,Durham,ib,2026-11-02 09:00,2026-11-02 09:10,2026-11-02 09:40,fixed,Cleared the jam,15',
    'T-2,VPN drops,vpn,email,P2,Ben Okafor,Billing and Revenue Cycle,Remote,mb,2026-11-03 10:00,2026-11-03 10:20,2026-11-03 12:00,fixed,Updated client,30',
    'T-3,Broken row,nonsense,email,P9,Cy Moss,HR,Boone,ib,yesterday,,,,,',
  ].join('\n');
  await page
    .getByTestId('import-input')
    .setInputFiles({ name: 'my-desk.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('Imported 2 tickets from my-desk.csv. 1 rows were skipped.')).toBeVisible();
  await expect(page.getByTestId('import-errors')).toContainText('Line 4');
  await expect(page.locator('.snapshot')).toContainText('Imported data');
  await ready(page, '/tickets');
  await expect(page.getByTestId('tickets-table').locator('tbody tr')).toHaveCount(2);

  await page.getByRole('button', { name: 'Reset demo data' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset everything' }).click();
  await expect(page.getByText('Demo data restored.')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.snapshot')).toContainText('Demo data');
  expect(await page.getByTestId('tickets-table').locator('tbody tr').count()).toBe(50);
});

test('phone width: no sideways scroll and the menu opens', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 375, height: 812 },
    timezoneId: 'America/New_York',
  });
  const page = await ctx.newPage();
  for (const path of [
    '/',
    '/trends',
    '/recurring',
    '/reports/eod',
    '/reports/eod?view=week',
    '/reports/leadership',
    '/tickets',
    '/tickets/SD-27808',
    '/method',
    '/nope',
  ]) {
    await ready(page, path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, `${path} scrolls sideways`).toBe(false);
  }
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trends' }),
  ).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trends' }).click();
  await expect(page.locator('main h1')).toHaveText('Trends');
  await ctx.close();
});

test('production CSP and headers are served with no violations or console errors', async ({ page }) => {
  const problems: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  const res = await page.goto('/');
  const h = res!.headers();
  expect(h['content-security-policy']).toContain("script-src 'self'");
  expect(h['content-security-policy']).toContain("style-src 'self'");
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['content-security-policy']).not.toContain('unsafe-inline');
  expect(h['content-security-policy']).not.toContain('unsafe-eval');
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['referrer-policy']).toBe('no-referrer');
  expect(h['permissions-policy']).toContain('camera=()');

  for (const path of [
    '/',
    '/?p=2026',
    '/trends',
    '/recurring',
    '/reports/eod',
    '/reports/eod?view=week',
    '/reports/leadership',
    '/reports/leadership?p=2026-Q3',
    '/tickets',
    '/tickets/SD-27808',
    '/method',
    '/no-such-page',
  ]) {
    await ready(page, path);
  }
  await page.getByRole('button', { name: 'Reset demo data' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect(problems).toEqual([]);
});
