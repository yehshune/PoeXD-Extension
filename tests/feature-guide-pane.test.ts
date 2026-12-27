// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, shallowRef, type App } from 'vue';
import FeatureGuidePane from '@/components/sidebar/FeatureGuidePane.vue';
import SettingsPane from '@/components/sidebar/SettingsPane.vue';
import {
  FEATURE_GUIDES,
  type FeatureGuideRequest,
} from '@/components/sidebar/feature-guide/feature-guides';
import { partText, splitAtButton } from '@/components/sidebar/feature-guide/feature-guide-text';
import { usePageGuide } from '@/components/sidebar/page-guide/usePageGuide';
import { getFeatureSwitch } from '@/utils/feature-switches';
import { resetI18nStateForTests, t } from '@/utils/i18n';
import { pageFeatureHealth } from '@/utils/page-feature-health';
import { DEFAULT_PREFERENCES, type Preferences } from '@/utils/preferences';
import type { SettingsFocusRequest } from '@/utils/release-highlights';

const store = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
  listeners: new Set<(next: Record<string, unknown>) => void>(),
  update: vi.fn(),
}));
vi.mock('@/utils/preferences', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getPreferences: async () => ({
    ok: true,
    value: {
      read: () => store.current,
      subscribe: (listener: (next: Record<string, unknown>) => void) => {
        store.listeners.add(listener);
        return () => store.listeners.delete(listener);
      },
      update: store.update,
    },
  }),
}));

let app: App | undefined;
let container: HTMLElement;
const events = {
  onOpenSetting: vi.fn(),
  onOpenDestination: vi.fn(),
  onOpenFeatureStatus: vi.fn(),
};
const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const itemIds = () =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-guide-item]')).map(
    (el) => el.dataset.guideItem!,
  );
const inItem = (id: string, selector: string) => $(`[data-guide-item="${id}"] ${selector}`);

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await nextTick();
};

async function mountPane(
  path = '/trade2/search/poe2/Standard',
  preferences: Partial<Preferences> = {},
) {
  window.history.replaceState(null, '', path);
  store.current = { ...DEFAULT_PREFERENCES, ...preferences };
  app = createApp({ render: () => h(FeatureGuidePane, events) });
  app.mount(container);
  await settle();
}

async function open(id: string) {
  inItem(id, '[data-guide-toggle]')!.click();
  await settle();
}

async function search(value: string) {
  const input = $('[data-guide-search]') as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

beforeEach(() => {
  resetI18nStateForTests('zh-TW');
  container = document.createElement('div');
  document.body.append(container);
  store.update.mockImplementation(async (patch: Record<string, unknown>) => {
    store.current = { ...store.current, ...patch };
    for (const listener of store.listeners) listener(store.current);
    return { ok: true, changed: true };
  });
});

afterEach(() => {
  app?.unmount();
  app = undefined;
  pageFeatureHealth.setMissing([]);
  store.listeners.clear();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('FeatureGuidePane', () => {
  it('依分組列出功能，不含結果看板；PoE 1 不列僅 PoE 2 的項目', async () => {
    await mountPane();
    expect(
      Array.from(container.querySelectorAll<HTMLElement>('[data-guide-group]')).map(
        (el) => el.dataset.guideGroup,
      ),
    ).toEqual(['filters', 'results', 'layout', 'sidebar']);
    expect(itemIds()).toEqual(FEATURE_GUIDES.map(({ id }) => id));
    expect(itemIds()).toContain('item-normalizer');
    expect(itemIds()).not.toContain('result-board');
    app!.unmount();

    await mountPane('/trade/search/Standard');
    expect(itemIds()).not.toContain('item-normalizer');
  });

  it('可用名稱或步驟內容搜尋，找不到時說明', async () => {
    await mountPane();
    await search('PoB');
    expect(itemIds()).toContain('pob-copy');
    expect(itemIds()).not.toContain('history');

    await search('不存在的功能');
    expect(itemIds()).toEqual([]);
    expect($('[data-guide-empty]')?.textContent).toContain('不存在的功能');

    $('[data-guide-search-clear]')!.click();
    await settle();
    expect(itemIds()).toHaveLength(FEATURE_GUIDES.length);
  });

  it('可用其他說法搜尋；有字時按 Esc 只清空搜尋', async () => {
    await mountPane();
    await search('live search');
    expect(itemIds()).toEqual(['live-search']);
    await search('匯率');
    expect(itemIds()).toContain('price-comparison');

    const onDocumentKeydown = vi.fn();
    document.addEventListener('keydown', onDocumentKeydown);
    const escape = async () => {
      $('[data-guide-search]')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await settle();
    };
    await escape();
    expect(itemIds().length).toBeGreaterThan(5);
    expect(onDocumentKeydown).not.toHaveBeenCalled();
    await escape();
    expect(onDocumentKeydown).toHaveBeenCalledOnce();
    document.removeEventListener('keydown', onDocumentKeydown);
  });

  it('可用分組名稱或以空白分開的多個詞搜尋', async () => {
    await mountPane();
    await search('側邊欄');
    expect(itemIds()).toEqual(
      expect.arrayContaining(
        FEATURE_GUIDES.filter(({ group }) => group === 'sidebar').map(({ id }) => id),
      ),
    );
    await search('賣家 篩選');
    expect(itemIds()).toContain('result-quick-filter');
    expect(itemIds()).not.toContain('history');
  });

  it('搜尋時在名稱下方顯示符合的句子，展開或沒有搜尋時不顯示', async () => {
    await mountPane();
    expect($('[data-guide-match]')).toBeNull();
    await search('火抗');
    expect(itemIds()).toEqual(['smart-search']);
    expect(inItem('smart-search', '[data-guide-match]')?.textContent).toBe(
      t('guide.smartSearch.step1'),
    );
    await open('smart-search');
    expect($('[data-guide-match]')).toBeNull();

    // 只符合名稱時顯示用途
    await search('智慧搜尋');
    await open('smart-search');
    expect(inItem('smart-search', '[data-guide-match]')?.textContent).toBe(
      t('guide.smartSearch.summary'),
    );
  });

  it('換一項展開時補回捲動量，讓剛按的標題留在原位', async () => {
    window.history.replaceState(null, '', '/trade2/search/poe2/Standard');
    store.current = { ...DEFAULT_PREFERENCES };
    app = createApp({
      render: () =>
        h('div', { 'data-reka-scroll-area-viewport': '' }, [h(FeatureGuidePane, events)]),
    });
    app.mount(container);
    await settle();
    await open('affix-selector');

    const viewport = $('[data-reka-scroll-area-viewport]')!;
    viewport.scrollTop = 500;
    // 上方那項展開時多佔 300px
    vi.spyOn(inItem('history', '[data-guide-toggle]')!, 'getBoundingClientRect').mockImplementation(
      () => ({ top: inItem('affix-selector', 'ol') ? 600 : 300 }) as DOMRect,
    );
    await open('history');
    expect(viewport.scrollTop).toBe(200);
  });

  it.each(['zh-TW', 'zh-CN', 'en'] as const)('%s 的步驟文字都引用了要畫成按鈕的名稱', (locale) => {
    resetI18nStateForTests(locale);
    for (const { steps } of FEATURE_GUIDES) {
      for (const { textKey, button } of steps) {
        if (button) expect(splitAtButton(t(textKey), partText(button)), textKey).not.toBeNull();
      }
    }
  });

  it('步驟裡的按鈕畫成按鈕，圖樣不讓螢幕報讀重複', async () => {
    await mountPane();
    await open('stat-group-template');
    expect(inItem('stat-group-template', '[data-guide-button]')?.textContent).toBe('常用 ▾');
    await open('tier-helper');
    const examples = container.querySelectorAll('[data-guide-example]');
    expect(examples).toHaveLength(2);
    for (const example of examples) expect(example.getAttribute('aria-hidden')).toBe('true');
  });

  it('一次只展開一項，再按一次收起', async () => {
    await mountPane();
    await open('affix-selector');
    expect(inItem('affix-selector', 'ol')?.children).toHaveLength(3);
    await open('history');
    expect(inItem('affix-selector', 'ol')).toBeNull();
    expect(inItem('history', 'ol')).not.toBeNull();
    await open('history');
    expect(inItem('history', 'ol')).toBeNull();
  });

  it('開關直接寫入設定；智慧搜尋同時切換兩個輸入框', async () => {
    await mountPane();
    await open('smart-search');
    inItem('smart-search', '[data-guide-switch]')!.click();
    await settle();
    expect(store.update).toHaveBeenCalledWith({
      enableSearchTilde: false,
      enableFilterTilde: false,
    });
    expect(inItem('smart-search', '[data-guide-status="off"]')).not.toBeNull();
    // 關閉後頁面上沒有東西可指
    expect(inItem('smart-search', '[data-guide-action="point"]')).toBeNull();
  });

  it('可在頁面上指出、打開分頁或前往設定', async () => {
    const pointAt = vi.spyOn(usePageGuide(), 'pointAt').mockResolvedValue();
    await mountPane();
    await open('tier-helper');
    inItem('tier-helper', '[data-guide-action="point"]')!.click();
    expect(pointAt).toHaveBeenCalledWith('tier-trigger', expect.any(String));
    // 設定頁只有同一個開關時不顯示「更多設定」
    expect(inItem('tier-helper', '[data-guide-action="setting"]')).toBeNull();

    await open('price-comparison');
    inItem('price-comparison', '[data-guide-action="setting"]')!.click();
    expect(events.onOpenSetting).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'enable-price-comparison' }),
    );

    await open('history');
    inItem('history', '[data-guide-action="open"]')!.click();
    expect(events.onOpenDestination).toHaveBeenCalledWith({ kind: 'tab', tab: 'history' });
  });

  it('暫停的功能標示出來並連到功能狀態', async () => {
    await mountPane();
    pageFeatureHealth.setMissing([{ feature: 'result-price', detail: '.price' }]);
    await settle();
    expect(inItem('price-comparison', '[data-guide-status="paused"]')).not.toBeNull();

    await open('price-comparison');
    expect(inItem('price-comparison', '[data-guide-action="point"]')).toBeNull();
    inItem('price-comparison', '[data-guide-action="status"]')!.click();
    expect(events.onOpenFeatureStatus).toHaveBeenCalledTimes(1);
  });

  it('售出紀錄擷取暫停時，市集統計標示暫停，仍可打開', async () => {
    await mountPane();
    await open('market-analytics');
    expect(inItem('market-analytics', '[data-guide-note]')?.textContent).toBe(
      t('featureStatus.hint.openTradeHistory'),
    );
    pageFeatureHealth.setMissing([{ feature: 'sale-capture', detail: '.sale' }]);
    await settle();
    expect(inItem('market-analytics', '[data-guide-status="paused"]')).not.toBeNull();
    inItem('market-analytics', '[data-guide-action="open"]')!.click();
    expect(events.onOpenDestination).toHaveBeenCalledWith({
      kind: 'page',
      page: 'market-analytics',
    });
  });

  it.each([
    ['smart-search', 'input-helpers'],
    ['item-normalizer', 'result-ordering'],
    ['auto-hide-header', 'two-column'],
  ] as const)('%s 依附的 %s 暫停時標示暫停，其他狀態不顯示提示', async (id, feature) => {
    await mountPane(undefined, { enableAutoHideOfficialHeader: true, enableTwoColumnLayout: true });
    await open(id);
    expect(inItem(id, '[data-guide-status]')).toBeNull();
    expect(inItem(id, '[data-guide-note]')).toBeNull();

    pageFeatureHealth.setMissing([{ feature, detail: '.gone' }]);
    await settle();
    expect(inItem(id, '[data-guide-status="paused"]')).not.toBeNull();
    expect(inItem(id, '[data-guide-action="status"]')).not.toBeNull();
    expect(inItem(id, '[data-guide-action="point"]')).toBeNull();
  });

  it('自己的開關關閉時顯示已關閉，不因依附的功能暫停而標示暫停', async () => {
    await mountPane(undefined, { enableAutoHideOfficialHeader: false });
    pageFeatureHealth.setMissing([{ feature: 'two-column', detail: '.gone' }]);
    await open('auto-hide-header');
    expect(inItem('auto-hide-header', '[data-guide-status="off"]')).not.toBeNull();
    expect(inItem('auto-hide-header', '[data-guide-status="paused"]')).toBeNull();
  });

  it('釘選物品暫停時仍可打開分頁，但不能在頁面上指出；關閉後兩者都沒有', async () => {
    await mountPane();
    pageFeatureHealth.setMissing([{ feature: 'result-pin', detail: '.pin' }]);
    await open('pinned-items');
    expect(inItem('pinned-items', '[data-guide-action="open"]')).not.toBeNull();
    expect(inItem('pinned-items', '[data-guide-action="point"]')).toBeNull();

    inItem('pinned-items', '[data-guide-switch]')!.click();
    await settle();
    expect(inItem('pinned-items', '[data-guide-action="open"]')).toBeNull();
  });

  it('還沒有搜尋結果時，說明何時才會出現', async () => {
    await mountPane();
    await open('pob-copy');
    expect(inItem('pob-copy', '[data-guide-note]')?.textContent).toContain('搜尋後才會出現');
  });

  it('設定頁的「看用法」會清掉搜尋並展開指定項目', async () => {
    const openRequest = shallowRef<FeatureGuideRequest | null>(null);
    store.current = { ...DEFAULT_PREFERENCES };
    app = createApp({ render: () => h(FeatureGuidePane, { openRequest: openRequest.value }) });
    app.mount(container);
    await settle();
    await search('不存在的功能');
    openRequest.value = { id: 'pob-copy', seq: 1 };
    await settle();
    expect(inItem('pob-copy', 'ol')).not.toBeNull();
    expect(document.activeElement).toBe(inItem('pob-copy', '[data-guide-toggle]'));

    // 使用者自己收起後，同一項可以再打開一次
    await open('pob-copy');
    expect(inItem('pob-copy', 'ol')).toBeNull();
    openRequest.value = { id: 'pob-copy', seq: 2 };
    await settle();
    expect(inItem('pob-copy', 'ol')).not.toBeNull();
  });

  it('每一項都對得上設定頁的列', async () => {
    window.history.replaceState(null, '', '/trade2/search/poe2/Standard');
    store.current = { ...DEFAULT_PREFERENCES };
    const focusRequest = shallowRef<SettingsFocusRequest | null>(null);
    app = createApp({ render: () => h(SettingsPane, { focusRequest: focusRequest.value }) });
    app.mount(container);
    await settle();
    for (const [index, { id, switchId }] of FEATURE_GUIDES.entries()) {
      focusRequest.value = {
        section: getFeatureSwitch(switchId).section,
        rowId: switchId,
        seq: index + 1,
      };
      await settle();
      expect($(`[data-settings-row-id="${switchId}"]`), id).not.toBeNull();
    }
  });
});
