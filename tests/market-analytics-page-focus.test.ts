import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeSalesHost } from '@/components/market-analytics/sales-workspace/fake-host';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import { resetI18nStateForTests } from '@/utils/i18n';
import {
  encodeFocusHash,
  focusFromTradeUrl,
  parseFocusHash,
} from '@/utils/market-analytics/page-focus';
import { NOW, resetSaleSeq, sale, utcDayKey } from './helpers/sales-workspace-fixtures';

beforeEach(() => {
  resetSaleSeq();
  resetI18nStateForTests('en');
});

describe('Market Analytics page focus from the opening Trade tab', () => {
  it('reads version, realm and league from search, exchange and history pages', () => {
    expect(
      focusFromTradeUrl(
        'https://www.pathofexile.com/trade2/search/poe2/Rise%20of%20the%20Abyssal/abc',
      ),
    ).toEqual({ gameVersion: 'poe2', realm: 'international', league: 'Rise of the Abyssal' });
    expect(focusFromTradeUrl('https://www.pathofexile.com/trade/exchange/Keepers')).toEqual({
      gameVersion: 'poe1',
      realm: 'international',
      league: 'Keepers',
    });
    expect(focusFromTradeUrl('https://pathofexile.tw/trade2/history/poe2/Standard')).toEqual({
      gameVersion: 'poe2',
      realm: 'garena-tw',
      league: 'Standard',
    });
    // 沒有聯盟的市集頁只帶版本與伺服器
    expect(focusFromTradeUrl('https://poe.game.qq.com/trade')).toEqual({
      gameVersion: 'poe1',
      realm: 'tencent',
    });
  });

  it('ignores pages that are not official Trade pages', () => {
    expect(focusFromTradeUrl(undefined)).toBeUndefined();
    expect(focusFromTradeUrl('https://poe.ninja/builds')).toBeUndefined();
    expect(focusFromTradeUrl('chrome://newtab/')).toBeUndefined();
  });

  it('round-trips through the page hash and rejects unknown values', () => {
    const focus = { gameVersion: 'poe2', realm: 'garena-tw', league: 'Dawn & Dusk' } as const;
    expect(parseFocusHash(encodeFocusHash(focus))).toEqual(focus);
    expect(parseFocusHash('#game=poe1&realm=international')).toEqual({
      gameVersion: 'poe1',
      realm: 'international',
    });
    expect(parseFocusHash('#game=poe3&realm=international')).toBeUndefined();
    expect(parseFocusHash('#game=poe1&realm=moon')).toBeUndefined();
    expect(parseFocusHash(`#game=poe1&realm=international&league=${'x'.repeat(101)}`)).toEqual({
      gameVersion: 'poe1',
      realm: 'international',
    });
    expect(parseFocusHash('')).toBeUndefined();
  });

  it('selects the opening tab version and league instead of the most recent sale', async () => {
    const fake = createFakeSalesHost(
      [
        sale({ gameVersion: 'poe1', league: 'Keepers', daysAgo: 1 }),
        sale({ gameVersion: 'poe2', league: 'Dawn', daysAgo: 5 }),
      ],
      {
        now: NOW,
        sources: [
          {
            gameVersion: 'poe1',
            realm: 'international',
            account: 'Exile#1234',
            leagues: [{ id: 'Keepers', text: 'Keepers' }],
          },
          {
            gameVersion: 'poe2',
            realm: 'international',
            account: 'Exile#1234',
            leagues: [
              { id: 'Dawn', text: 'Dawn of the Hunt' },
              { id: 'Standard', text: 'Standard' },
            ],
          },
        ],
      },
    );
    const workspace = createSalesAnalyticsWorkspace(fake.host, { dayKey: utcDayKey });
    workspace.queueFocus({ gameVersion: 'poe2', realm: 'international', league: 'Standard' });
    await workspace.start();
    expect(workspace.partition.value).toMatchObject({ gameVersion: 'poe2', league: 'Standard' });

    // 已開著的頁面再從另一個分頁開啟：改選那個分頁的版本；沒有聯盟時選該版本最近有成交的聯盟
    workspace.queueFocus({ gameVersion: 'poe1', realm: 'international' });
    await workspace.refreshPartitions();
    expect(workspace.partition.value).toMatchObject({ gameVersion: 'poe1', league: 'Keepers' });

    // 焦點只套用一次，之後的重新整理保留使用者自己的選擇
    await workspace.selectSource('poe2|international');
    await workspace.refreshPartitions();
    expect(workspace.partition.value).toMatchObject({ gameVersion: 'poe2' });
  });

  it('falls back to the default selection when the opening version has no records and no tab', async () => {
    const fake = createFakeSalesHost(
      [sale({ gameVersion: 'poe1', league: 'Keepers', daysAgo: 1 })],
      {
        now: NOW,
        sources: [],
      },
    );
    const workspace = createSalesAnalyticsWorkspace(fake.host, { dayKey: utcDayKey });
    workspace.queueFocus({ gameVersion: 'poe2', realm: 'tencent', league: 'Dawn' });
    await workspace.start();
    expect(workspace.partition.value).toMatchObject({ gameVersion: 'poe1', league: 'Keepers' });
  });
});
