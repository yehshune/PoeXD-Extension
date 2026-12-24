import { describe, expect, it } from 'vitest';
import { buildOfficialFilterSyncPayload } from '@/utils/result-board/board-load-preset';

const noop = () => {};

const payload = (overrides: Partial<Parameters<typeof buildOfficialFilterSyncPayload>[0]>) =>
  buildOfficialFilterSyncPayload({
    matchedIds: new Set(['a']),
    totalCount: 10,
    hasSecondary: false,
    hasSeller: false,
    hasHiddenSellers: false,
    sellerStripVisible: false,
    running: false,
    canLoadMore: true,
    hasSearchId: true,
    preset: 'all',
    onReset: noop,
    onClearSecondary: noop,
    onLoad: noop,
    onStop: noop,
    onSelectPreset: noop,
    ...overrides,
  });

describe('buildOfficialFilterSyncPayload', () => {
  it('賣家帶顯示中時由賣家帶提供控制項，不另外顯示篩選橫條', () => {
    expect(payload({ hasSeller: true, sellerStripVisible: true }).sellerRankingVisible).toBe(true);
  });

  it('找相似批次期間賣家帶不顯示，篩選橫條要保留載入與恢復按鈕', () => {
    expect(payload({ hasSeller: true, sellerStripVisible: false }).sellerRankingVisible).toBe(
      false,
    );
  });

  it('有隱藏的賣家時保留「恢復官方結果」，只清除二次篩選放不回他們', () => {
    expect(payload({ hasSecondary: true }).secondaryOnly).toBe(true);
    expect(payload({ hasSecondary: true, hasHiddenSellers: true }).secondaryOnly).toBe(false);
  });
});
