// @vitest-environment happy-dom
import { effectScope, nextTick, shallowRef } from 'vue';
import { describe, expect, it } from 'vitest';
import { useSellerRail } from '@/components/result-board-overlay/seller-rail';

describe('seller rail', () => {
  it('finds the sellers that no longer fit when a chip gets wider', async () => {
    const tops: Record<string, number> = { A: 0, B: 0 };
    const element = document.createElement('div');
    for (const account of Object.keys(tops)) {
      const chip = document.createElement('button');
      chip.dataset.seller = account;
      Object.defineProperty(chip, 'offsetTop', { get: () => tops[account] });
      element.append(chip);
    }
    const chips = shallowRef([{ total: 1 }, { total: 2 }]);
    const scope = effectScope();
    const rail = scope.run(() =>
      useSellerRail({
        rail: shallowRef(element),
        chips: () => chips.value,
        selected: () => null,
        datasetKey: 'seller',
      }),
    )!;
    expect(rail.hasMore.value).toBe(false);
    tops.B = 28;
    chips.value = [{ total: 1000 }, { total: 2 }];
    await nextTick();
    await nextTick();
    expect([...rail.overflowed.value]).toEqual(['B']);
    expect(rail.hasMore.value).toBe(true);
    scope.stop();
  });
});
