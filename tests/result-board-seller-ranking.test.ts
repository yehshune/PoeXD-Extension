import { describe, expect, it } from 'vitest';
import { toBoardEntry } from '@/utils/result-board/board-entry';
import { aggregateSellers, sortSellers } from '@/utils/result-board/board-sellers';
import { rawResult, type RawResultOptions } from './helpers/result-board-fixtures';

const rank = (list: RawResultOptions[]) =>
  sortSellers(
    aggregateSellers(
      list.map((options, index) => toBoardEntry(rawResult(options), index)!),
      undefined,
    ),
  ).map((seller) => [seller.account, seller.stashTabCount]);

describe('賣家數量排行', () => {
  it('同件數比倉庫數時只算可直購物品所在的倉庫', () => {
    expect(
      rank([
        { id: 'b1', account: 'Spread#2', amount: 1, stash: { name: 'A' } },
        { id: 'b2', account: 'Spread#2', amount: 1, stash: { name: 'B' } },
        { id: 'a1', account: 'OneTab#1', amount: 50, stash: { name: 'A' } },
        { id: 'a2', account: 'OneTab#1', amount: 50, stash: { name: 'A' } },
        { id: 'a3', account: 'OneTab#1', amount: 50, stash: { name: 'Z' }, instantBuyout: false },
      ]),
    ).toEqual([
      ['OneTab#1', 1],
      ['Spread#2', 2],
    ]);
  });

  it('沒有可直購物品時仍算出倉庫數', () => {
    expect(
      rank([
        { id: 'a1', account: 'Offline#1', stash: { name: 'A' }, instantBuyout: false },
        { id: 'a2', account: 'Offline#1', stash: { name: 'B' }, instantBuyout: false },
      ]),
    ).toEqual([['Offline#1', 2]]);
  });
});
