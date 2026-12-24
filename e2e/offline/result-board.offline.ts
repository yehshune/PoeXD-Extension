import { test, expect, POE2_FETCH, TRADE2_RESULTS_URL } from './fixtures';

/**
 * 官方結果頁的二次篩選與賣家面板（GLOSSARY.md「Result Board」）。
 * 用 PoE2 的錄音：有同一個賣家的多筆刊登，賣家篩選才測得到。
 */

test.describe('結果篩選與賣家面板', () => {
  test('結果數旁可直接依賣家數量過濾官方結果，關閉後恢復', async ({
    page,
    pageErrors,
    network,
  }) => {
    await page.goto(TRADE2_RESULTS_URL);
    const officialRows = page.locator('.results .resultset .row[data-id]');
    await expect(officialRows).toHaveCount(POE2_FETCH.result.length);

    // 計算同賣家多件刊登數，驗證結果數旁的賣家數量按鈕可直接隱藏不符條件的官方結果列
    const sellerCounts = new Map<string, number>();
    for (const entry of POE2_FETCH.result) {
      const name = entry.listing.account.name;
      sellerCounts.set(name, (sellerCounts.get(name) ?? 0) + 1);
    }
    const repeatSellers = [...sellerCounts].filter(([, count]) => count >= 2);
    if (repeatSellers.length === 0) {
      throw new Error('poe2-fetch.json 需要至少一位有多筆刊登的賣家，賣家分組才測得到');
    }
    const repeatItemCount = repeatSellers.reduce((sum, [, count]) => sum + count, 0);

    // 1. 直接在官方結果數列點「賣家 ≥ 2」左側主開關，不需先開彈窗即可過濾官方列表並顯示賣家面板
    await page
      .locator('.results > .row.row-total [data-board-official-seller-count-toggle]')
      .click();
    await expect(
      page.locator('.results .resultset .row[data-id]:not(.poexd-board-sync-hidden)'),
    ).toHaveCount(repeatItemCount);
    await expect(page.locator('.poexd-board-sync-banner')).toHaveCount(0);

    // 賣家面板在結果右側；多於 1 位時點選鎖定，僅 1 位時自動展開其倉庫的複製與前往鈕
    const sellerStrip = page.locator('poexd-result-board-seller-strip');
    await expect(sellerStrip.locator('[data-board-official-seller-strip]')).toBeVisible();
    const [repeatName, repeatCount] = repeatSellers[0];
    if (repeatSellers.length > 1) {
      await sellerStrip.locator(`[data-board-strip-seller="${repeatName}"]`).click();
      await expect(
        page.locator('.results .resultset .row[data-id]:not(.poexd-board-sync-hidden)'),
      ).toHaveCount(repeatCount);
    } else {
      await expect(sellerStrip.locator('[data-board-strip-selected-seller]')).toBeVisible();
    }
    await expect(sellerStrip.locator('[data-board-strip-copy-regex]').first()).toBeVisible();
    await expect(sellerStrip.locator('[data-board-strip-stash-travel]').first()).toBeVisible();
    await sellerStrip.locator('[data-board-strip-pick-toggle]').first().click();
    await expect(sellerStrip.locator('[data-board-strip-items]').first()).toBeVisible();

    // 右側箭頭可展開門檻調整彈窗（最低門檻 2，不再重複放載入列），關閉後點賣家面板的關閉鈕恢復官方結果
    await page.locator('.results > .row.row-total [data-board-official-seller-count-menu]').click();
    const quickFilterOverlay = page.locator('poexd-result-board-quick-filter');
    await expect(
      quickFilterOverlay.locator('[data-board-official-seller-count-popover]'),
    ).toBeVisible();
    await expect(quickFilterOverlay.locator('[data-board-official-load-bar]')).toHaveCount(0);
    await quickFilterOverlay.locator('[data-board-official-popover-close]').click();

    await sellerStrip.locator('[data-board-strip-close]').click();
    await expect(
      page.locator('.results .resultset .row[data-id]:not(.poexd-board-sync-hidden)'),
    ).toHaveCount(POE2_FETCH.result.length);
    await expect(sellerStrip.locator('[data-board-official-seller-strip]')).toBeHidden();

    expect(pageErrors).toEqual([]);
    expect(network.blocked).toEqual([]);
  });
});
