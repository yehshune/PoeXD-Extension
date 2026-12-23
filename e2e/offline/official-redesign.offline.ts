import type { Locator, Page } from '@playwright/test';
import { test, expect, POE1_FETCH, TRADE1_SEARCH_URL, TRADE_SEARCH_HTML } from './fixtures';

/** 官方改版：替身頁改掉類別或結構後，受影響的功能要能找回位置或停用，其餘功能與側邊欄照常。 */

async function openRedesigned(page: Page, replacements: readonly [string, string][]) {
  const html = replacements.reduce((source, [from, to]) => {
    expect(source, `替身頁應包含 ${from}`).toContain(from);
    return source.replaceAll(from, to);
  }, TRADE_SEARCH_HTML);
  await page.route(TRADE1_SEARCH_URL, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }),
  );
  await page.goto(TRADE1_SEARCH_URL);
}

async function openSettings(page: Page): Promise<Locator> {
  const root = page.locator('poexd-sidebar-container');
  await root.getByRole('button', { name: 'Expand panel' }).click();
  await root.getByRole('button', { name: 'System Settings', exact: true }).click();
  return root;
}

test.describe('官方改版', () => {
  test('頁面外框改名時，側邊欄逾時後仍掛載，結果列功能照常', async ({ page, pageErrors }) => {
    await openRedesigned(page, [['class="content"', 'class="content-v2"']]);
    await expect(page.locator('poexd-sidebar-container')).toBeAttached({ timeout: 15_000 });
    await expect(page.locator('.results .row[data-id] .poexd-pin-btn')).toHaveCount(
      POE1_FETCH.result.length,
    );
    const root = await openSettings(page);
    await expect(root.locator('[data-feature="page-frame"]')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('只改類別名稱時，依結構找回位置，不提示停用', async ({ page, pageErrors }) => {
    await openRedesigned(page, [
      ['class="controls"', 'class="actions"'],
      ['class="row row-total"', 'class="row summary"'],
      [".querySelector('.row-total h3')", ".querySelector('.results h3')"],
    ]);
    await expect(page.locator('.poexd-send-to-console-btn')).toBeVisible();
    await expect(page.locator('.results > .summary .poexd-board-quick-filters')).toBeVisible();
    const root = await openSettings(page);
    // 監看要隔 2 秒確認；等過這段時間仍不應出現提示
    await page.waitForTimeout(4000);
    await expect(root.locator('[data-test="page-feature-health"]')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('結果數列整個移除時，提示停用並可從側邊欄開啟看板', async ({ page, pageErrors }) => {
    await openRedesigned(page, [
      ['<div class="row row-total">', '<div class="totals">'],
      [".querySelector('.row-total h3')", ".querySelector('.totals h3')"],
    ]);
    const root = await openSettings(page);
    await expect(root.locator('[data-test="page-feature-health-dot"]')).toBeAttached();
    await expect(root.locator('[data-feature="result-ordering"]')).toBeVisible();
    await expect(root.locator('[data-feature="send-to-console"]')).toHaveCount(0);
    await root.locator('[data-fallback-action="result-quick-filter"]').click();
    await expect(root.locator('.active-tab-title')).toHaveText('Result Board');
    expect(pageErrors).toEqual([]);
  });
});
