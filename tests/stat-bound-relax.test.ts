import { describe, expect, it } from 'vitest';
import { isRelaxableBounds, relaxNumericBounds } from '@/utils/stat-bound-relax';
import {
  clearTradeStatBounds,
  relaxTradeStatBounds,
  tradeStatBatchActions,
} from '@/utils/trade-query-tuning';

describe('放寬 10%', () => {
  it('下限往下、上限往上，負數方向相反，沒有浮點誤差', () => {
    expect(relaxNumericBounds({ min: 80 })).toEqual({ min: 72 });
    expect(relaxNumericBounds({ max: 10 })).toEqual({ max: 11 });
    expect(relaxNumericBounds({ min: -10, max: -16 })).toEqual({ min: -11, max: -14 });
  });

  it('保留小數位數，也不會把 1 放寬成沒有意義的 0', () => {
    expect(relaxNumericBounds({ min: 1.5 })).toEqual({ min: 1.3 });
    expect(relaxNumericBounds({ min: 1 })).toEqual({ min: 1 });
    expect(relaxNumericBounds({ max: -1 })).toEqual({ max: -1 });
  });

  it('精確鎖定與沒有數值的條件不能放寬', () => {
    expect(isRelaxableBounds({ min: 8, max: 8 })).toBe(false);
    expect(isRelaxableBounds({})).toBe(false);
    expect(isRelaxableBounds({ max: 8 })).toBe(true);
  });
});

describe('市集 query 的批次放寬與清除', () => {
  const query = {
    query: {
      stats: [
        {
          type: 'and',
          filters: [
            { id: 'explicit.stat_1', value: { min: 80 } },
            { id: 'explicit.stat_2', value: { min: 50 }, disabled: true },
            { id: 'explicit.stat_3', value: { option: 5 } },
            { id: 'explicit.stat_4', value: { min: 8, max: 8 } },
          ],
        },
        { type: 'not', filters: [{ id: 'explicit.stat_5', value: { min: 20 } }] },
        { type: 'count', value: { min: 2 }, filters: [{ id: 'explicit.stat_6' }] },
        {
          type: 'weight',
          value: { min: 200 },
          filters: [{ id: 'explicit.stat_7', value: { weight: 3, min: 10 } }],
        },
        {
          type: 'and',
          disabled: true,
          filters: [{ id: 'explicit.stat_8', value: { min: 30 } }],
        },
      ],
    },
  };
  const statsOf = (payload: Record<string, unknown>) =>
    (payload as typeof query).query.stats as Array<Record<string, any>>;

  it('只放寬啟用中的條件與加權總分，略過「非」、計數項數、選項與精確鎖定', () => {
    const original = statsOf(query);
    const next = statsOf(relaxTradeStatBounds(query));
    expect(next[0].filters.map((filter: any) => filter.value)).toEqual([
      { min: 72 },
      { min: 50 },
      { option: 5 },
      { min: 8, max: 8 },
    ]);
    expect(next[1]).toEqual(query.query.stats[1]);
    expect(next[2]).toEqual(query.query.stats[2]);
    expect(next[3].value).toEqual({ min: 180 });
    expect(next[3].filters[0].value).toEqual({ weight: 3, min: 9 });
    expect(next[4]).toEqual(query.query.stats[4]);
    expect(original[0].filters[0].value).toEqual({ min: 80 });
  });

  it('清除數值時保留權重與停用的條件', () => {
    const next = statsOf(clearTradeStatBounds(query));
    expect(next[0].filters[0]).toEqual({ id: 'explicit.stat_1' });
    expect(next[0].filters[1].value).toEqual({ min: 50 });
    expect(next[3].filters[0].value).toEqual({ weight: 3 });
    expect(next[2].value).toEqual({ min: 2 });
  });

  it('沒有可動的條件時兩個動作都不提供', () => {
    expect(tradeStatBatchActions(query.query.stats)).toEqual({ canRelax: true, canClear: true });
    expect(tradeStatBatchActions([query.query.stats[2]])).toEqual({
      canRelax: false,
      canClear: false,
    });
  });
});
