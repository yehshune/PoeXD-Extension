import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { test, expect, POE1_FETCH, TRADE1_SEARCH_URL } from './fixtures';

/**
 * 完整備份（ADR-0030）：在真實瀏覽器匯出、改內容後匯入、再匯出。
 * 售出紀錄多於一批（150 筆），走過 content script → Background → IndexedDB 的分批讀寫。
 */

const SALE_COUNT = 650;

const saleRecords = Array.from({ length: SALE_COUNT }, (_, index) => ({
  gameVersion: 'poe1',
  realm: 'international',
  league: 'Standard',
  account: 'E2E#0001',
  itemId: index.toString(16).padStart(64, '0'),
  soldAt: Date.UTC(2026, 0, 1) + index * 60_000,
  capturedAt: Date.UTC(2026, 0, 2),
  item: { name: '', typeLine: 'Amethyst Ring', baseType: 'Amethyst Ring' },
  price: { amount: 1, currency: 'chaos' },
}));

async function exportBackup(page: Page, section: Locator) {
  const download = page.waitForEvent('download');
  await section.locator('[data-backup-action="export"]').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^poexd_backup_\d{4}-\d{2}-\d{2}\.json$/);
  return JSON.parse(await readFile(await file.path(), 'utf8'));
}

test('匯出全部資料，改過內容後匯入，已開啟的側邊欄直接更新', async ({
  page,
  pageErrors,
  network,
}) => {
  await page.goto(TRADE1_SEARCH_URL);
  await expect(page.locator('.results .row[data-id]')).toHaveCount(POE1_FETCH.result.length);
  const sidebar = page.locator('poexd-sidebar-container');
  await sidebar.getByRole('button', { name: 'Expand panel' }).click();
  await sidebar.getByRole('button', { name: 'System Settings', exact: true }).click();
  const section = sidebar.locator('[data-settings-section="backup"]');
  await sidebar.locator('[data-settings-category="backup"]').click();
  const saleCount = section.locator('[data-backup-category="saleRecords"] [data-backup-count]');
  await expect(saleCount).toHaveText('0');

  const original = await exportBackup(page, section);
  expect(Object.keys(original.sections)).toHaveLength(7);

  const edited = JSON.parse(
    JSON.stringify(original, (key, value) => (key === 'displayLocale' ? 'zh-TW' : value)),
  );
  edited.sections.saleRecords.records = saleRecords;
  await section.locator('[data-backup-file]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(edited)),
  });

  const dialog = sidebar.locator('[data-test="backup-import-dialog"]');
  await expect(dialog.locator('[data-backup-category="saleRecords"]')).toContainText(
    String(SALE_COUNT),
  );
  await dialog.locator('[data-test="backup-import-confirm"]').click();
  await expect(dialog.locator('[data-backup-result="saleRecords"]')).toContainText(
    `新增 ${SALE_COUNT} 筆`,
  );
  await dialog.locator('[data-test="backup-import-close"]').click();
  await expect(sidebar.locator('[data-settings-title]')).toHaveText('備份與還原');
  await expect(saleCount).toHaveText(String(SALE_COUNT));

  const after = await exportBackup(page, section);
  expect(after.sections.saleRecords.records).toHaveLength(SALE_COUNT);
  expect(
    new Set(after.sections.saleRecords.records.map((record: { itemId: string }) => record.itemId))
      .size,
  ).toBe(SALE_COUNT);

  expect(pageErrors).toEqual([]);
  expect(network.blocked).toEqual([]);
});
