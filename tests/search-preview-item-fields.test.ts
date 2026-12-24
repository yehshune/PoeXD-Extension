// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick, shallowRef, type App } from 'vue';
import TradeSearchPreviewPopover from '@/components/sidebar/search-preview/TradeSearchPreviewPopover.vue';
import { categoryOptionGroups } from '@/components/sidebar/search-preview/category-options';
import {
  isNestedMenuInteraction,
  resetNestedMenuGuardForTests,
} from '@/components/sidebar/stat-domain/nested-menu-guard';
import type { CriteriaOverlayManager } from '@/entrypoints/content/logic/criteria-overlay-manager';
import { criteriaFromTradeQuery } from '@/utils/criteria-overlay';
import {
  resetTradeLabelsForTests,
  setLiveTradeData,
  setMarketLiveTradeData,
} from '@/utils/trade-label-resolver';
import { extractQueryMetadata } from '@/utils/trade-url-codec';
import { flushPromises, selectRekaOption } from './helpers/vue-test';

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
});

const query = <T extends Element = HTMLElement>(selector: string) =>
  document.body.querySelector<T>(selector);

async function mount(rawQuery: Record<string, unknown>, props: Record<string, unknown> = {}) {
  const opened: (Record<string, unknown> | null)[] = [];
  const overlays: unknown[] = [];
  const manager = {
    version: 'poe2',
    canUndo: shallowRef(false),
    busy: shallowRef(false),
    overlay: async (criteria: unknown) => void overlays.push(criteria),
    undo: async () => {},
  } as unknown as CriteriaOverlayManager;
  const anchor = document.createElement('button');
  const host = document.createElement('div');
  document.body.append(anchor, host);
  app = createApp({
    render: () =>
      h(TradeSearchPreviewPopover, {
        open: true,
        reference: anchor,
        sourceName: '測試',
        canOpenSearch: true,
        rawQuery,
        previewData: {
          loading: false,
          gameVersion: 'poe2',
          meta: extractQueryMetadata(rawQuery, 'poe2'),
          criteria: criteriaFromTradeQuery(rawQuery),
        },
        manager,
        readUrl: () => 'https://www.pathofexile.com/trade2/search/poe2/Standard',
        onOpenSearch: (payload: { modifiedQuery: Record<string, unknown> | null }) =>
          opened.push(payload.modifiedQuery),
        ...props,
      }),
  });
  app.mount(host);
  await flushPromises();
  const search = () => {
    query('[data-test="preview-open-current"]')!.click();
    return opened.at(-1);
  };
  return { search, overlays };
}

async function type(bound: 'min' | 'max', value: string, event = 'input') {
  const input = query<HTMLInputElement>(`[data-price-bound="${bound}"]`)!;
  input.value = value;
  input.dispatchEvent(new Event(event, { bubbles: true }));
  await nextTick();
  return input;
}

describe('搜尋條件面板的類別與價格', () => {
  it('原本沒有價格也能加上，清空後回到未修改', async () => {
    const { search } = await mount({ status: { option: 'securable' } });
    await type('max', '5');
    expect(search()).toMatchObject({
      filters: { trade_filters: { filters: { price: { max: 5 } } } },
    });
    await type('max', '');
    expect(search()).toBeNull();
  });

  it('輸入 0.5 的過程不會被清掉；確認時 0 視為不限', async () => {
    const { search } = await mount({
      filters: { trade_filters: { filters: { price: { max: 5 } } } },
    });
    expect((await type('max', '0')).value).toBe('0');
    expect(search()).toBeNull();
    await type('max', '0.5');
    expect(search()).toMatchObject({
      filters: { trade_filters: { filters: { price: { max: 0.5 } } } },
    });
    expect((await type('max', '0', 'change')).value).toBe('');
    expect(search()).toEqual({});
  });

  it('可以換通貨與類別，並從下方的篩選區塊移到頂部', async () => {
    const { search } = await mount({
      filters: {
        type_filters: {
          filters: { category: { option: 'armour.boots' }, rarity: { option: 'rare' } },
        },
        trade_filters: { filters: { price: { max: 5, option: 'divine' } } },
      },
    });
    expect(query('[data-test="preview-category-select"]')?.textContent).toContain('鞋子');
    expect(query('[data-test="preview-price-currency"]')?.textContent).toContain('神聖石');
    expect(document.querySelectorAll('.preview-filter-row')).toHaveLength(1);

    await selectRekaOption(query('[data-test="preview-category-select"]')!, 'armour.gloves');
    await selectRekaOption(query('[data-test="preview-price-currency"]')!, 'chaos');
    expect(query('[data-test="preview-category-select"]')?.textContent).toContain('手套');
    expect(search()).toEqual({
      filters: {
        type_filters: {
          filters: { category: { option: 'armour.gloves' }, rarity: { option: 'rare' } },
        },
        trade_filters: { filters: { price: { max: 5, option: 'chaos' } } },
      },
    });
  });

  it('只用文字搜尋時仍可加上類別', async () => {
    await mount({ term: '抗性' });
    expect(query('[data-test="preview-category-row"]')).not.toBeNull();
  });

  it('已指定基底時不提供新增類別；常用詞綴群組兩項都不提供', async () => {
    await mount({ type: 'Ruby Ring' });
    expect(query('[data-test="preview-category-row"]')).toBeNull();
    expect(query('[data-test="preview-price-row"]')).not.toBeNull();
    app?.unmount();
    document.body.innerHTML = '';
    await mount({ stats: [] }, { statsOnly: true, canOpenSearch: false, tunable: true });
    expect(query('[data-test="preview-price-row"]')).toBeNull();
  });

  it('輸入 0 確認後清空，改另一格時不會再出現', async () => {
    const { search } = await mount({});
    await type('min', '0');
    await type('min', '0', 'change');
    await type('max', '5');
    await type('max', '5', 'change');
    expect(query<HTMLInputElement>('[data-price-bound="min"]')!.value).toBe('');
    expect(search()).toMatchObject({
      filters: { trade_filters: { filters: { price: { max: 5 } } } },
    });
  });

  it('方向鍵同時觸發輸入與確認時，0 也會清空', async () => {
    await mount({});
    const input = query<HTMLInputElement>('[data-price-bound="min"]')!;
    input.value = '0';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flushPromises();
    expect(input.value).toBe('');
  });

  it('每個選單打開時都登記，避免面板被誤判成點到外面而關閉', async () => {
    await mount({
      status: { option: 'securable' },
      stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1', value: { min: 1 } }] }],
    });
    const triggers = [...document.querySelectorAll<HTMLElement>('[role="combobox"]')];
    expect(triggers).toHaveLength(4);
    for (const trigger of triggers) {
      resetNestedMenuGuardForTests();
      expect(isNestedMenuInteraction([])).toBe(false);
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
      trigger.click();
      await flushPromises();
      expect(isNestedMenuInteraction([])).toBe(true);
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await flushPromises();
    }
  });

  it('「＋」只把價格加到目前搜尋', async () => {
    const { overlays } = await mount({
      filters: {
        trade_filters: { filters: { price: { max: 5 }, sale_type: { option: 'priced' } } },
      },
    });
    query('[data-test="preview-overlay-price"]')!.click();
    expect(overlays).toMatchObject([{ fields: [{ section: 'trade_filters', field: 'price' }] }]);
  });
});

describe('categoryOptionGroups', () => {
  it('只列頁面伺服器的類別，不用市集漢化快取（來自別的伺服器）', () => {
    const snapshot = (id: string) => ({
      pageLocale: 'zh-CN' as const,
      filters: { groups: {}, fields: {}, options: { category: { [id]: id } } },
    });
    setMarketLiveTradeData('poe2', snapshot('microtransaction') as never);
    const idsOf = () => categoryOptionGroups('poe2').flatMap((group) => group.ids);
    expect(idsOf()).not.toContain('microtransaction');
    expect(idsOf()).toContain('armour.crestshield');
    setLiveTradeData('poe2', snapshot('weapon.bow') as never);
    expect(idsOf()).toEqual(['weapon.bow']);
    resetTradeLabelsForTests();
  });

  it('大類排在組內第一個，武器與護甲在前；目前的類別不在清單時補上', () => {
    const groups = categoryOptionGroups('poe2', 'legacy.thing');
    expect(groups.slice(0, 2).map((group) => group.ids[0])).toEqual(['weapon', 'armour']);
    expect(groups.at(-1)).toEqual({ key: 'legacy', ids: ['legacy.thing'] });
  });
});
