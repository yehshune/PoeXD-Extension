import { createFakeSalesHost } from '@/components/market-analytics/sales-workspace/fake-host';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import type { SaleRecord, SaleValuation } from '@/utils/market-analytics/sale-record';

/** 市集統計工作區測試共用的售出紀錄與工作區建立方式 */
export const DAY = 24 * 60 * 60 * 1000;
export const NOW = Date.parse('2026-12-10T12:00:00Z');
export const utcDayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

let seq = 0;
/** 每個測試開始前重設，讓 itemId 從頭編號 */
export function resetSaleSeq(): void {
  seq = 0;
}

export function sale(
  overrides: {
    gameVersion?: SaleRecord['gameVersion'];
    league?: string;
    account?: string;
    daysAgo?: number;
    amount?: number;
    currency?: string;
    item?: Record<string, unknown>;
    valuation?: SaleValuation | null;
    realm?: SaleRecord['realm'];
  } = {},
): SaleRecord {
  seq += 1;
  const soldAt = NOW - (overrides.daysAgo ?? 1) * DAY;
  return {
    gameVersion: overrides.gameVersion ?? 'poe1',
    realm: overrides.realm ?? 'international',
    league: overrides.league ?? 'Keepers',
    account: overrides.account ?? 'Exile#1234',
    itemId: seq.toString(16).padStart(64, '0'),
    soldAt,
    capturedAt: soldAt,
    item: overrides.item ?? { name: '', typeLine: 'Amethyst Ring', baseType: 'Amethyst Ring' },
    price: { amount: overrides.amount ?? 1, currency: overrides.currency ?? 'divine' },
    ...(overrides.valuation === null
      ? {}
      : {
          valuation: overrides.valuation ?? {
            source: 'poe-ninja',
            primary: 'chaos',
            currencyRate: overrides.currency === 'chaos' ? 1 : 200,
            divineRate: 200,
            lockedAt: soldAt,
          },
        }),
  };
}

export const watchersEye = (mods: string[]) => ({
  name: "Watcher's Eye",
  typeLine: 'Prismatic Jewel',
  baseType: 'Prismatic Jewel',
  rarity: 'Unique',
  frameType: 3,
  explicitMods: ['+5% to maximum Energy Shield', ...mods],
});

export const LIVE = { primary: 'chaos', rates: { chaos: 1, divine: 250 } };

export async function setup(records: SaleRecord[], ...args: [live?: typeof LIVE | undefined]) {
  const live = args.length > 0 ? args[0] : LIVE;
  const fake = createFakeSalesHost(records, { live, now: NOW });
  const workspace = createSalesAnalyticsWorkspace(fake.host, { dayKey: utcDayKey });
  await workspace.start();
  return { workspace, ...fake };
}
