// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import TierDropdownHost from '@/components/injected/TierDropdownHost.vue';
import {
  clearTierSlots,
  getTierAtLeastBound,
  syncTierSlots,
  type TierDropdownItemSpec,
} from '@/utils/tier-slot-registry';
import { flushPromises } from './helpers/vue-test';

describe('getTierAtLeastBound', () => {
  it.each([
    ['一般詞綴', { min: '100', max: '109' }, 'min'],
    ['單一正值', { min: '1', max: '1' }, 'min'],
    ['負值（減少需求）', { min: '-36', max: '-31' }, 'max'],
    ['單一負值', { min: '-18', max: '-18' }, 'max'],
    ['上限為 0 的負值', { min: '-5', max: '0' }, 'max'],
    ['跨越 0', { min: '-5', max: '5' }, 'min'],
    ['無數值', { min: '', max: '' }, 'min'],
  ] as const)('%s', (_name, values, expected) => {
    expect(getTierAtLeastBound(values)).toBe(expected);
  });
});

describe('T 階選單選取', () => {
  let app: App | undefined;

  afterEach(() => {
    clearTierSlots();
    app?.unmount();
    document.body.replaceChildren();
  });

  /** 以記憶體中的 `fields` 代表官方的最小、最大欄位 */
  async function mountMenu(items: TierDropdownItemSpec[], initial = { min: '', max: '' }) {
    const targetEl = document.createElement('span');
    const root = document.createElement('div');
    document.body.append(targetEl, root);
    let fields = initial;
    syncTierSlots([
      {
        key: 'slot',
        targetEl,
        items,
        getCurrentValues: () => fields,
        onSelect: (item, mode) => {
          fields = {
            min: mode === 'max' ? '' : (item.valMin ?? ''),
            max: mode === 'min' ? '' : (item.valMax ?? ''),
          };
        },
      },
    ]);
    app = createApp({ render: () => h(TierDropdownHost) });
    app.mount(root);
    await nextTick();

    const isOpen = () => document.querySelector('[data-slot="dropdown-menu-content"]') !== null;
    const open = async () => {
      targetEl.querySelector<HTMLButtonElement>('.poexd-tier-trigger')!.click();
      await flushPromises();
      expect(isOpen()).toBe(true);
    };
    const row = (tier: number) =>
      document.querySelectorAll<HTMLElement>('[data-slot="tier-row"]')[tier - 1];
    const pick = async (tier: number, shiftKey = false) => {
      row(tier).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey }));
      await flushPromises();
    };
    return { open, isOpen, row, pick, fields: () => fields };
  }

  const tiers: TierDropdownItemSpec[] = [
    { id: 't1', type: 'tier', label: 'T1', tierName: 'T1', valMin: '100', valMax: '109' },
    { id: 't2', type: 'tier', label: 'T2', tierName: 'T2', valMin: '90', valMax: '99' },
    { id: 't3', type: 'tier', label: 'T3', tierName: 'T3', valMin: '80', valMax: '89' },
  ];
  const negativeTiers: TierDropdownItemSpec[] = [
    { id: 't1', type: 'tier', label: 'T1', tierName: 'T1', valMin: '-36', valMax: '-31' },
    { id: 't2', type: 'tier', label: 'T2', tierName: 'T2', valMin: '-30', valMax: '-25' },
  ];

  it('點一階就套用並關閉，再點另一階直接改選，再點同一階清除', async () => {
    const menu = await mountMenu(tiers);
    await menu.open();
    await menu.pick(1);
    expect(menu.fields()).toEqual({ min: '100', max: '' });
    expect(menu.isOpen()).toBe(false);

    await menu.open();
    expect(menu.row(1).dataset.tierSelected).toBe('true');
    await menu.pick(2);
    expect(menu.fields()).toEqual({ min: '90', max: '' });
    expect(menu.isOpen()).toBe(false);

    await menu.open();
    await menu.pick(2);
    expect(menu.fields()).toEqual({ min: '', max: '' });
    expect(menu.isOpen()).toBe(false);
  });

  it('負值詞綴填最大值，並標示最大值為門檻', async () => {
    const menu = await mountMenu(negativeTiers);
    await menu.open();
    expect(menu.row(1).querySelector('[data-slot="tier-threshold"]')?.textContent).toBe('-31');
    expect(menu.row(1).title).toContain('-31');
    await menu.pick(1);
    expect(menu.fields()).toEqual({ min: '', max: '-31' });
  });

  it('已套用單階時，Shift 點另一階填入範圍並關閉', async () => {
    const menu = await mountMenu(tiers, { min: '100', max: '' });
    await menu.open();
    await menu.pick(3, true);
    expect(menu.fields()).toEqual({ min: '80', max: '109' });
    expect(menu.isOpen()).toBe(false);

    // 重新打開時三階都標示為已選；一般點擊改回單階
    await menu.open();
    expect(document.querySelectorAll('[data-tier-selected]')).toHaveLength(3);
    await menu.pick(2);
    expect(menu.fields()).toEqual({ min: '90', max: '' });
  });

  it('還沒選過時，Shift 點第一階後選單留著，第二階才關閉', async () => {
    const menu = await mountMenu(negativeTiers);
    await menu.open();
    await menu.pick(1, true);
    expect(menu.isOpen()).toBe(true);
    expect(menu.fields()).toEqual({ min: '', max: '-31' });
    await menu.pick(2, true);
    expect(menu.isOpen()).toBe(false);
    expect(menu.fields()).toEqual({ min: '-36', max: '-25' });
  });

  it('只找此階填入兩側並關閉；之後點同一列改回至少此階', async () => {
    const menu = await mountMenu(tiers);
    await menu.open();
    menu.row(2).querySelector<HTMLButtonElement>('[data-tier-action="exact"]')!.click();
    await flushPromises();
    expect(menu.fields()).toEqual({ min: '90', max: '99' });
    expect(menu.isOpen()).toBe(false);

    await menu.open();
    await menu.pick(2);
    expect(menu.fields()).toEqual({ min: '90', max: '' });
  });

  it('鍵盤 Enter 套用，Shift+Enter 延伸範圍', async () => {
    const menu = await mountMenu(tiers);
    const press = async (tier: number, shiftKey: boolean) => {
      menu
        .row(tier)
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }),
        );
      await flushPromises();
    };
    await menu.open();
    await press(1, false);
    expect(menu.fields()).toEqual({ min: '100', max: '' });

    await menu.open();
    await press(2, true);
    expect(menu.fields()).toEqual({ min: '90', max: '109' });
  });

  it('只有一階時不顯示範圍提示', async () => {
    const menu = await mountMenu(tiers.slice(0, 1));
    await menu.open();
    expect(document.querySelector('[data-slot="tier-interaction-hint"]')).toBeNull();
  });
});
