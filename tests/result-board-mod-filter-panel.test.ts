// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, type App } from 'vue';
import ResultBoardModFilterPanel from '@/components/sidebar/result-board/ResultBoardModFilterPanel.vue';
import type { BoardModCondition, BoardModOption } from '@/utils/result-board/board-projection';

const option = {
  key: 'explicit:phys',
  label: '增加#%物理傷害',
  category: 'explicit',
  isHybrid: false,
  itemCount: 7,
  hasTiers: true,
  tierCounts: { 1: 0, 2: 1, 3: 3 },
  sampleNames: [],
} as unknown as BoardModOption;

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  document.body.innerHTML = '';
});

function mountPanel(
  conditions: readonly BoardModCondition[],
  embedded = false,
  shown: BoardModOption = option,
): HTMLElement {
  const container = document.createElement('div');
  document.body.append(container);
  app = createApp({
    render: () =>
      h(ResultBoardModFilterPanel, {
        open: true,
        embedded,
        query: '',
        quickFilter: 'all',
        options: [shown],
        allOptionCount: 1,
        optionByKey: new Map([[shown.key, shown]]),
        conditions,
      }),
  });
  app.mount(container);
  return container;
}

const tiers = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('[data-board-mod-tier]')).map((el) =>
    el.getAttribute('data-board-mod-tier'),
  );

describe('ResultBoardModFilterPanel', () => {
  it('不列出沒有物品的階級', () => {
    expect(tiers(mountPanel([]))).toEqual(['any', '2', '3']);
  });

  it('已選的階級變成 0 件時仍保留，才看得到目前條件', () => {
    expect(tiers(mountPanel([{ key: option.key, maxTier: 1 }]))).toEqual(['any', '1', '2', '3']);
  });

  it('其他條件讓所有階級都變成 0 件時，已選階級仍顯示在標籤與清單上', () => {
    const empty = { ...option, itemCount: 0, tierCounts: { 1: 0, 2: 0, 3: 0 } } as BoardModOption;
    const root = mountPanel([{ key: option.key, maxTier: 1 }], false, empty);
    expect(root.querySelector('[data-board-mod-chip-tier]')?.textContent).toContain('T1');
    expect(tiers(root)).toEqual(['any', '1']);
  });

  it('嵌在浮動面板時不再重複外框與收合鈕', () => {
    const root = mountPanel([], true);
    expect(root.querySelector('[data-board-mod-picker]')?.className).not.toContain('border');
    expect(root.querySelector('[data-board-mod-picker-close]')).toBeNull();
  });
});
