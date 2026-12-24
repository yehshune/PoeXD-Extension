// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed, createApp, defineComponent, h, markRaw, nextTick, type PropType } from 'vue';
import { localizeLoadedTradeState } from '@/utils/market-translation-loaded-state';
import {
  clearMarketTranslationLiveStatus,
  readMarketTranslationLiveStatus,
  writeMarketTranslationLiveStatus,
} from '@/utils/market-translation-live-status';
import { startMarketTranslationPage } from '@/utils/market-translation-page';
import {
  MARKET_MESSAGE_SOURCE,
  type MarketTranslationPayload,
} from '@/utils/market-translation-protocol';
import { resolveMarketTranslationNotice } from '@/utils/market-translation';

const payload: MarketTranslationPayload = {
  locale: 'zh-TW',
  ui: { Any: '任何', 'Exact Match': '完全符合' },
  bilingual: true,
  data: {
    stats: {
      labels: { explicit: '隨機屬性' },
      stats: { 'explicit.stat_1': '增加#%精魂' },
      options: {},
    },
    static: {
      labels: { Currency: '通貨' },
      entries: { Currency: { chaos: '混沌石' } },
    },
    filters: {
      groups: { type_filters: '類別過濾' },
      fields: { rarity: '稀有度', ultimatum_input: '需求物品' },
      options: { rarity: { normal: '一般' } },
    },
    items: {
      'gold ring': '金光戒指',
      headhunter: '獵首',
      'heavy belt': '重革腰帶',
    },
  },
};

/** 官方開頁後放在 `static_` 的英文資料；knownStatsFlat 與 knownStats 共用同一批 entry */
function createStaticState() {
  const stat = {
    id: 'explicit.stat_1',
    text: '#% increased Spirit',
    type: 'explicit',
  };
  return {
    knownItems: [
      {
        id: 'accessory',
        label: 'Accessories',
        entries: [
          { type: 'Gold Ring' },
          {
            type: 'Heavy Belt',
            name: 'Headhunter',
            text: 'Headhunter Heavy Belt',
            flags: { unique: true },
          },
        ] as Record<string, unknown>[],
      },
    ],
    knownStats: [{ id: 'explicit', label: 'Explicit', entries: [stat] }],
    knownStatsFlat: { 'explicit.stat_1': stat },
    exchangeData: [
      {
        id: 'Currency',
        label: 'Currency',
        entries: [{ id: 'chaos', text: 'Chaos Orb' }],
      },
    ],
    propertyFilters: [
      {
        id: 'type_filters',
        title: 'Type Filters',
        filters: [
          {
            id: 'rarity',
            text: 'Item Rarity',
            option: {
              options: [
                { id: null, text: 'Any' },
                { id: 'normal', text: 'Normal' },
              ],
            },
          },
          {
            id: 'ultimatum_input',
            text: 'Requires Item',
            option: {
              knownItem: { uniques: true },
              // 官方元件已在執行期展開成英文選項
              options: [
                { id: null, text: 'Any' },
                { id: 'Headhunter', text: 'Headhunter' },
              ],
            },
          },
        ],
      },
    ],
    exchangeStatus: [{ id: 'exact', text: 'Exact Match' }],
  };
}

function mountTrade(state: Record<string, unknown>) {
  const host = document.createElement('div');
  host.id = 'trade';
  host.setAttribute('data-v-app', '');
  const forceUpdate = vi.fn();
  Object.assign(host, {
    __vue_app__: {
      _context: { provides: { static_: state } },
      _instance: { proxy: { $forceUpdate: forceUpdate }, subTree: null },
    },
  });
  document.body.appendChild(host);
  return forceUpdate;
}

const post = (data: unknown) =>
  window.dispatchEvent(new MessageEvent('message', { data, source: window as never }));

const originalFetch = window.fetch;
afterEach(() => {
  clearMarketTranslationLiveStatus(document);
  window.fetch = originalFetch;
  delete (window as any).localeContext;
  document.body.innerHTML = '';
});

describe('localizeLoadedTradeState', () => {
  it('就地換掉四份資料的顯示文字，陣列與條目維持同一個參照、id 不變', () => {
    const state = createStaticState();
    const { knownStats, knownItems } = state;
    const entry = knownStats[0].entries[0];

    localizeLoadedTradeState(state, payload);

    expect(state.knownStats).toBe(knownStats);
    expect(knownStats[0].label).toBe('隨機屬性');
    expect(state.knownStatsFlat['explicit.stat_1']).toBe(entry);
    expect(entry).toEqual({
      id: 'explicit.stat_1',
      text: '增加#%精魂 (#% increased Spirit)',
      type: 'explicit',
    });
    expect(knownItems[0].entries[0]).toEqual({
      type: 'Gold Ring',
      text: '金光戒指 (Gold Ring)',
    });
    expect(knownItems[0].entries[1]).toMatchObject({
      name: 'Headhunter',
      type: 'Heavy Belt',
      text: '獵首 重革腰帶 (Headhunter Heavy Belt)',
    });
    expect(state.exchangeData[0]).toMatchObject({
      id: 'Currency',
      label: '通貨',
      entries: [{ id: 'chaos', text: '混沌石 (Chaos Orb)' }],
    });
  });

  it('篩選欄位、選項與官方已展開的物品選項依 id 換成中文', () => {
    const state = createStaticState();
    localizeLoadedTradeState(state, payload);
    const [group] = state.propertyFilters;
    expect(group.title).toBe('類別過濾');
    expect(group.filters[0].text).toBe('稀有度');
    expect(group.filters[0].option.options).toEqual([
      { id: null, text: '任何' },
      { id: 'normal', text: '一般' },
    ]);
    expect(group.filters[1].option.options).toEqual([
      { id: null, text: '任何' },
      { id: 'Headhunter', text: '獵首 (Headhunter)' },
    ]);
  });

  it('官方還沒展開物品選項時補上整份選項', () => {
    const state = createStaticState();
    const option = state.propertyFilters[0].filters[1].option as Record<string, unknown>;
    delete option.options;
    localizeLoadedTradeState(state, payload);
    expect(option.options).toEqual([
      { id: null, text: '任何' },
      { id: 'Headhunter', text: '獵首 (Headhunter)' },
    ]);
  });

  it('找不到四份資料時回傳 false', () => {
    expect(localizeLoadedTradeState({ league: 'Standard' }, payload)).toBe(false);
  });
});

describe('startMarketTranslationPage：開頁後才啟用', () => {
  it('停用後收到 payload 就換掉已載入的資料、重繪並回報已套用', () => {
    const translate = (msgid: string) => msgid;
    const state = createStaticState();
    const forceUpdate = mountTrade(state);
    const stop = startMarketTranslationPage(window, { timeoutMs: 50 });
    const context = { createTranslate: () => translate };
    (window as any).localeContext = context;
    const t = context.createTranslate();

    post({ source: MARKET_MESSAGE_SOURCE, type: 'disabled' });
    expect(t('Any')).toBe('Any');

    post({ source: MARKET_MESSAGE_SOURCE, type: 'payload', payload });

    expect(state.knownStats[0].entries[0].text).toBe('增加#%精魂 (#% increased Spirit)');
    expect(state.exchangeStatus[0].text).toBe('完全符合');
    expect(t('Any')).toBe('任何');
    expect(forceUpdate).toHaveBeenCalled();
    expect(readMarketTranslationLiveStatus(document)).toEqual({
      status: 'applied',
      locale: 'zh-TW',
      bilingual: true,
    });

    // 重送同一份 payload 不會疊成兩層中文
    post({ source: MARKET_MESSAGE_SOURCE, type: 'payload', payload });
    expect(state.knownStats[0].entries[0].text).toBe('增加#%精魂 (#% increased Spirit)');
    stop();
  });

  it('官方元件快取的選項、已選值與按鈕文字也會換成中文，不碰結果列', async () => {
    const state = createStaticState();
    const rarity = state.propertyFilters[0].filters[0].option.options as { text: string }[];
    const host = document.createElement('div');
    host.id = 'trade';
    document.body.appendChild(host);
    // 和 vue-multiselect 一樣把群組與已選值放在 computed，選項本身不是 reactive
    const Select = defineComponent({
      props: {
        options: { type: Array as PropType<{ label?: string; text?: string }[]>, required: true },
        customLabel: { type: Function as PropType<(o: any) => string>, required: true },
        modelValue: { type: Object, required: true },
      },
      setup(props) {
        const flat = computed(() => props.options.map((option) => option.label ?? option.text));
        const selected = computed(() => props.customLabel(props.modelValue));
        return () => h('p', `${flat.value.join()}/${selected.value}`);
      },
    });
    const Button = defineComponent({
      setup() {
        const label = computed(() => 'Exact Match');
        return () => h('button', [h('span', ` ${label.value} `)]);
      },
    });
    const labelOf = (option: { text: string }) => option.text;
    const modelValue = markRaw(rarity[1]);
    const app = createApp({
      render: () => [
        h(Select, { options: markRaw(state.knownStats), customLabel: labelOf, modelValue }),
        h(Button),
        h('div', { class: 'results' }, [h('b', 'Exact Match')]),
      ],
    });
    app.provide('static_', state);
    app.mount(host);
    expect(host.querySelector('p')?.textContent).toBe('Explicit/Normal');

    const stop = startMarketTranslationPage(window, { timeoutMs: 50 });
    post({ source: MARKET_MESSAGE_SOURCE, type: 'disabled' });
    post({ source: MARKET_MESSAGE_SOURCE, type: 'payload', payload });
    await nextTick();
    expect(host.querySelector('p')?.textContent).toBe('隨機屬性/一般');
    expect(host.querySelector('button')?.textContent).toBe(' 完全符合 ');
    expect(host.querySelector('.results')?.textContent).toBe('Exact Match');
    stop();
    app.unmount();
  });

  it('官方目錄較晚下載完時，已快取的新字串也會換成中文', async () => {
    window.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ translations: { '': { 'New Button': { msgstr: ['新按鈕'] } } } }),
        ),
    ) as typeof fetch;
    const host = document.createElement('div');
    host.id = 'trade';
    document.body.appendChild(host);
    const app = createApp({
      setup() {
        const label = computed(() => 'New Button');
        return () => h('button', label.value);
      },
    });
    app.provide('static_', createStaticState());
    app.mount(host);

    const stop = startMarketTranslationPage(window, { timeoutMs: 50 });
    const context = {
      createTranslate: () => (text: string) => text,
      addTranslationSource: async () => {},
    };
    (window as any).localeContext = context;
    await (context.addTranslationSource as (source: object) => Promise<void>)({
      zh_TW: '/dist/zh_TW.abc123.json',
    });
    post({ source: MARKET_MESSAGE_SOURCE, type: 'disabled' });
    post({ source: MARKET_MESSAGE_SOURCE, type: 'payload', payload });
    expect(host.querySelector('button')?.textContent).toBe('New Button');
    expect(readMarketTranslationLiveStatus(document)?.status).toBe('applied');

    await vi.waitFor(() => expect(host.querySelector('button')?.textContent).toBe('新按鈕'));
    stop();
    app.unmount();
  });

  it('啟用後官方再抓 data API 也拿到中文', async () => {
    window.fetch = vi.fn(
      async () => new Response(JSON.stringify({ result: createStaticState().knownStats })),
    ) as typeof fetch;
    mountTrade(createStaticState());
    const stop = startMarketTranslationPage(window, { timeoutMs: 50 });
    post({ source: MARKET_MESSAGE_SOURCE, type: 'disabled' });
    post({ source: MARKET_MESSAGE_SOURCE, type: 'payload', payload });
    const body = await (await window.fetch('/api/trade2/data/stats')).json();
    expect(body.result[0].entries[0].text).toBe('增加#%精魂 (#% increased Spirit)');
    stop();
  });

  it('找不到官方資料時回報失敗，且不翻譯介面', () => {
    const stop = startMarketTranslationPage(window, { timeoutMs: 50 });
    post({ source: MARKET_MESSAGE_SOURCE, type: 'disabled' });
    post({ source: MARKET_MESSAGE_SOURCE, type: 'payload', payload });
    expect(readMarketTranslationLiveStatus(document)).toEqual({
      status: 'failed',
    });
    stop();
  });
});

describe('resolveMarketTranslationNotice', () => {
  const context = { hostname: 'www.pathofexile.com', browserLocale: 'zh-TW' };
  const off = { marketTranslation: false };
  const on = { marketTranslation: true, displayLocale: 'zh-TW' as const };

  it('套用中不要求重新整理，套用完成後也不要求', () => {
    writeMarketTranslationLiveStatus(document, { status: 'applying' });
    const read = () => readMarketTranslationLiveStatus(document);
    expect(resolveMarketTranslationNotice(off, on, context, read())).toBe('applying');
    writeMarketTranslationLiveStatus(document, {
      status: 'applied',
      locale: 'zh-TW',
      bilingual: true,
    });
    expect(resolveMarketTranslationNotice(off, on, context, read())).toBe('none');
  });

  it('套用後再關閉、換語言或改中英並列，仍要重新整理', () => {
    const live = {
      status: 'applied',
      locale: 'zh-TW',
      bilingual: true,
    } as const;
    expect(resolveMarketTranslationNotice(off, off, context, live)).toBe('reload');
    expect(
      resolveMarketTranslationNotice(off, { ...on, displayLocale: 'zh-CN' }, context, live),
    ).toBe('reload');
    expect(
      resolveMarketTranslationNotice(
        off,
        { ...on, marketTranslationBilingual: false },
        context,
        live,
      ),
    ).toBe('reload');
  });

  it('套用失敗或開頁時已漢化，維持以開頁狀態判斷', () => {
    expect(resolveMarketTranslationNotice(off, on, context, { status: 'failed' })).toBe('reload');
    expect(resolveMarketTranslationNotice(on, on, context, null)).toBe('none');
    expect(resolveMarketTranslationNotice(on, off, context, null)).toBe('reload');
  });
});
