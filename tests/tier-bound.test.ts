import { describe, expect, it } from 'vitest';
import { getAtLeastBound, getLadderBound } from '@/utils/tier-bound';

/** 由最高階到最低階；單一數字代表固定值 */
const ladder = (rows: readonly (readonly [level: number, min: number, max?: number])[]) =>
  rows.map(([level, min, max = min]) => ({ level, min: String(min), max: String(max) }));

describe('getLadderBound', () => {
  it('需求等級全部相同，但數值依序排列且種類夠多時仍看得出走向', () => {
    const seconds = [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 12, 13, 14, 15];
    expect(getLadderBound(ladder(seconds.map((value) => [75, value])))).toBe('max');
  });

  it('等級相同且只有幾階時視為不同來源，不猜走向', () => {
    // 召喚物傷害：1 級法杖的固定詞綴，數字越大越好
    expect(
      getLadderBound(
        ladder([
          [1, 12, 16],
          [1, 20, 24],
          [1, 26, 30],
        ]),
      ),
    ).toBeUndefined();
  });

  it('等級遞減時，相鄰兩階數值相同不影響判斷', () => {
    expect(
      getLadderBound(
        ladder([
          [60, 40],
          [40, 40],
          [20, 30],
        ]),
      ),
    ).toBe('min');
  });

  it('每階相同的負值是附帶減益，填最小；相同的正值不判斷', () => {
    const recoveryRate = ladder([
      [81, -33],
      [61, -33],
      [41, -33],
    ]);
    expect(getLadderBound(recoveryRate)).toBe('min');
    expect(getAtLeastBound(recoveryRate[0], getLadderBound(recoveryRate))).toBe('min');
    expect(
      getLadderBound(
        ladder([
          [81, 135],
          [61, 135],
          [41, 135],
        ]),
      ),
    ).toBeUndefined();
  });

  it('沒有數值的階級不判斷', () => {
    const empty = { min: '', max: '' };
    expect(
      getLadderBound([
        { level: 3, ...empty },
        { level: 2, ...empty },
        { level: 1, ...empty },
      ]),
    ).toBeUndefined();
  });
});
