import { test, expect, TRADE2_SEARCH_URL } from './fixtures';

/**
 * 擴充功能在官方交易頁的啟動流程：service worker、content script、MAIN world 攔截器、
 * 側邊欄與 toast 的 shadow host 都要就緒，且過程中沒有錯誤也沒有對外連線。
 */
test.describe('啟動', () => {
  test('在官方搜尋頁掛上側邊欄與 toast，且沒有錯誤', async ({ page, network, pageErrors }) => {
    await page.goto(TRADE2_SEARCH_URL);

    const sidebar = page.locator('poexd-sidebar-container');
    await expect(sidebar).toBeAttached();
    await expect(page.locator('poexd-toast-container')).toBeAttached();
    await expect(sidebar.getByRole('button', { name: 'Expand panel' })).toBeVisible();

    // interceptor.js 以 <script> 注入 MAIN world 後會包裝 window.fetch
    await expect
      .poll(() => page.evaluate(() => window.fetch.toString().includes('[native code]')))
      .toBe(false);

    expect(pageErrors).toEqual([]);
    expect(network.blocked).toEqual([]);
  });

  test.describe('全新安裝', () => {
    test.use({ freshInstall: true });

    test('第一次展開側邊欄時開始初始導覽', async ({ page }) => {
      await page.goto(TRADE2_SEARCH_URL);
      const sidebar = page.locator('poexd-sidebar-container');
      await sidebar.getByRole('button', { name: 'Expand panel' }).click();
      const guide = sidebar.locator('[data-page-guide-bubble]');
      await expect(guide).toHaveAttribute('data-step-id', 'locale');

      // 設定導覽固定在同一處：一路按「下一步」走到完成，按鈕不移動
      const next = guide.locator('[data-page-guide-action="next"]');
      const before = await next.boundingBox();
      await next.click();
      await expect(guide).toHaveAttribute('data-step-id', 'appearance');
      const after = await next.boundingBox();
      expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
      expect(after?.y).toBeCloseTo(before?.y ?? 0, 0);
      await next.click();
      await expect(guide).toHaveAttribute('data-step-id', 'page-layout');
      await next.click();
      await expect(guide).toHaveAttribute('data-step-id', 'finish');
      await expect(guide).toContainText('F2');
      await guide.locator('[data-page-guide-action="done"]').click();
      await expect(guide).toHaveCount(0);

      // 預設快捷鍵 F2 開關側邊欄
      const nav = sidebar.locator('[data-sidebar-tab="settings"]');
      await expect(nav).toBeInViewport();
      await page.keyboard.press('F2');
      await expect(nav).not.toBeInViewport();
      await page.keyboard.press('F2');
      await expect(nav).toBeInViewport();
    });
  });

  test('非交易頁不注入任何介面', async ({ page }) => {
    await page.goto('https://www.pathofexile.com/trade2/search/poe2/Standard');
    await expect(page.locator('poexd-sidebar-container')).toBeAttached();
    // 同網域的論壇頁只會執行 market-translation，不會掛側邊欄
    await page.goto('https://www.pathofexile.com/forum');
    await expect(page.locator('poexd-sidebar-container')).toHaveCount(0);
  });
});
