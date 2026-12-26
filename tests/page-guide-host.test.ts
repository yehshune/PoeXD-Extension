// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, provide, ref, type App } from 'vue';
import { OPEN_FEATURE_GUIDE_KEY } from '@/components/sidebar/feature-guide/feature-guides';
import PageGuideHost from '@/components/sidebar/page-guide/PageGuideHost.vue';
import SettingsRow from '@/components/sidebar/settings/SettingsRow.vue';
import PageGuideOfficialResult from '@/components/sidebar/page-guide/PageGuideOfficialResult.vue';
import {
  RESULT_FEATURE_KEYS,
  readResultPreviewSettings,
  type ResultFeatureFlags,
} from '@/components/sidebar/page-guide/page-guide-result-preview';
import type { PageGuideHost as PageGuideHostSeam } from '@/components/sidebar/page-guide/page-guide-host-bridge';
import {
  createPageGuideSession,
  usePageGuide,
  type PageGuideSession,
} from '@/components/sidebar/page-guide/usePageGuide';
import { removeLeftActionsByClass } from '@/entrypoints/content/logic/result-left-actions';
import { removeAllResultEnhancementStyles } from '@/entrypoints/content/logic/result-enhancement-styles';
import { sidebarOccupancy } from '@/utils/sidebar-occupancy';
import { createResultTranslator } from '@/utils/market-result-translator';
import { t, resetI18nStateForTests, setActiveDisplayLocalePreference } from '@/utils/i18n';
import {
  DEFAULT_PREFERENCES,
  createInMemoryPreferencesStorage,
  createPreferencesModule,
  type Preferences,
} from '@/utils/preferences';

let app: App | null = null;
let container: HTMLElement;

function mountComponent(render: () => ReturnType<typeof h>) {
  container = document.createElement('div');
  document.body.appendChild(container);
  app = createApp({ render });
  app.mount(container);
}

async function flush() {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve();
    await nextTick();
  }
}

async function createIsolatedSession(
  initialPreferences: Record<string, unknown> = {},
  hostOverrides: Partial<PageGuideHostSeam> = {},
): Promise<PageGuideSession> {
  const outcome = await createPreferencesModule(
    'poe2',
    createInMemoryPreferencesStorage(initialPreferences),
  );
  if (!outcome.ok) throw new Error('Failed to create in-memory preferences');
  return createPageGuideSession({
    preferences: outcome.value,
    requestDemo: vi.fn(async () => false),
    wait: async () => {},
    scrollIntoView: vi.fn(),
    revealResults: vi.fn(),
    ...hostOverrides,
  });
}

beforeEach(() => {
  resetI18nStateForTests();
  setActiveDisplayLocalePreference('zh-TW');
});

afterEach(() => {
  sidebarOccupancy.publish(null);
  app?.unmount();
  app = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('PageGuideHost', () => {
  it('shows nothing while idle', async () => {
    const guide = await createIsolatedSession();
    mountComponent(() => h(PageGuideHost, { portalTarget: null, guide }));
    expect(document.querySelector('[data-page-guide-ring], [data-page-guide-label]')).toBeNull();
  });

  it('frames the target with its label, and leaves Escape to an open menu first', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const target = document.createElement('div');
    target.className = 'search-bar';
    target.getBoundingClientRect = () =>
      ({ top: 100, left: 200, width: 80, height: 30, right: 280, bottom: 130 }) as DOMRect;
    document.body.appendChild(target);
    const guide = await createIsolatedSession();
    mountComponent(() => h(PageGuideHost, { portalTarget: portal, guide }));

    await guide.pointAt('search-input', '智慧搜尋');
    await flush();
    const ring = portal.querySelector<HTMLElement>('[data-page-guide-ring]')!;
    expect(ring.style.top).toBe('94px');
    expect(ring.style.width).toBe('92px');
    expect(portal.querySelector('[data-page-guide-label]')?.textContent?.trim()).toBe('智慧搜尋');

    const openSelect = document.createElement('div');
    openSelect.setAttribute('data-slot', 'select-content');
    openSelect.setAttribute('data-state', 'open');
    portal.appendChild(openSelect);
    const pressEscape = async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await flush();
    };
    await pressEscape();
    expect(guide.state.mode).toBe('point');

    openSelect.remove();
    await pressEscape();
    expect(guide.state.mode).toBe('idle');
    expect(portal.querySelector('[data-page-guide-ring], [data-page-guide-label]')).toBeNull();
  });

  it('opens and closes non-blocking official result preview via isolated PageGuideSession', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const guide = await createIsolatedSession({
      resultModHighlightStyle: 'subtle',
      resultModHighlightColor: 'emerald',
    });

    mountComponent(() => h(PageGuideHost, { portalTarget: portal, guide }));
    await flush();

    guide.openResultPreview();
    await flush();

    expect(guide.state.mode).toBe('preview');
    const frame = document.querySelector<HTMLElement>('[data-page-guide-mock-frame]');
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute('data-poexd-mod-highlight-style')).toBe('subtle');
    expect(frame?.getAttribute('data-poexd-mod-highlight-color')).toBe('emerald');

    portal.querySelector<HTMLElement>('[data-page-guide-preview-close]')!.click();
    await flush();

    expect(guide.state.mode).toBe('idle');
    expect(document.querySelector('[data-page-guide-mock-frame]')).toBeNull();
    portal.remove();
  });
});

describe('SettingsRow guide button', () => {
  it('appears inside the opened details and points at the target', async () => {
    const pointAt = vi.spyOn(usePageGuide(), 'pointAt').mockResolvedValue();
    mountComponent(() =>
      h(SettingsRow, { label: '價格換算', details: '說明', guideTarget: 'result-price' }),
    );
    const button = container.querySelector<HTMLElement>('[data-settings-guide]')!;
    expect(button.style.display).toBe('none');

    container.querySelector<HTMLElement>('[data-settings-details-toggle]')!.click();
    await nextTick();
    expect(button.style.display).toBe('');
    expect(button.textContent).toContain('在頁面上指出');

    button.click();
    expect(pointAt).toHaveBeenCalledWith('result-price', '價格換算');
  });

  it('reuses the feature guide summary and links to it instead of repeating the usage', async () => {
    const openGuide = vi.fn();
    mountComponent(() =>
      h(
        defineComponent((_, { slots }) => {
          provide(OPEN_FEATURE_GUIDE_KEY, openGuide);
          return () => slots.default?.();
        }),
        () =>
          h(SettingsRow, {
            label: '找相似按鈕',
            details: '釘選物品不受影響。',
            controlId: 'enable-result-similar-search',
          }),
      ),
    );
    expect(container.querySelector('[data-settings-details]')!.textContent!.trim()).toBe(
      `${t('guide.similarSearch.summary')}\n釘選物品不受影響。`,
    );
    expect(container.querySelector('[data-settings-guide]')).toBeNull();
    container.querySelector<HTMLElement>('[data-settings-how-to]')!.click();
    expect(openGuide).toHaveBeenCalledWith('similar-search');
  });

  it('is absent without a guide target', () => {
    mountComponent(() => h(SettingsRow, { label: '主題', details: '說明' }));
    expect(container.querySelector('[data-settings-guide]')).toBeNull();
  });
});

describe('PageGuideOfficialResult', () => {
  const allOn = Object.fromEntries(RESULT_FEATURE_KEYS.map((key) => [key, true])) as Record<
    keyof ResultFeatureFlags,
    boolean
  >;
  const settingsWith = (features: ResultFeatureFlags, bilingual = false) => ({
    ...readResultPreviewSettings(),
    features,
    bilingual,
  });

  it('renders an official-style row inside #trade that enhancers ignore', async () => {
    const trade = document.createElement('div');
    trade.id = 'trade';
    document.body.appendChild(trade);
    mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(allOn) }));
    await flush();

    const mock = trade.querySelector<HTMLElement>('[data-poexd-guide-mock]');
    expect(mock).not.toBeNull();
    expect(mock!.classList.contains('results')).toBe(true);
    expect(mock!.matches('.results:not([data-poexd-guide-mock])')).toBe(false);
    expect(mock!.querySelector('.poexd-pob-copy-btn')).not.toBeNull();
    expect(mock!.querySelector('.poexd-pin-btn')).not.toBeNull();
    expect(mock!.querySelector('.poexd-result-link-btn')).not.toBeNull();
    expect(mock!.querySelector('.poexd-filter-mod-highlight')).not.toBeNull();
    expect(mock!.querySelectorAll('.poexd-result-mod-actions').length).toBe(3);
    expect(mock!.querySelector('.poexd-price-comparison')).not.toBeNull();
  });

  it('follows the feature switches', async () => {
    const features = ref<Record<keyof ResultFeatureFlags, boolean>>({ ...allOn });
    mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(features.value) }));
    await flush();

    features.value = {
      ...allOn,
      enableResultPobCopy: false,
      enableResultModHighlight: false,
      enableResultModQuickFilter: false,
      enablePriceComparison: false,
    };
    await flush();

    const mock = document.querySelector<HTMLElement>('[data-poexd-guide-mock]')!;
    expect(mock.getAttribute('data-poexd-result-mod-ranges')).toBe('on');
    expect(mock.querySelector('.poexd-pob-copy-btn')).toBeNull();
    expect(mock.querySelector('.poexd-filter-mod-highlight')).toBeNull();
    expect(mock.querySelector('.poexd-result-mod-actions')).toBeNull();
    expect(mock.querySelector('.poexd-result-mod-host')).toBeNull();
    expect(mock.querySelector('.poexd-price-comparison')).toBeNull();
    expect(mock.querySelector('.poexd-pin-btn')).not.toBeNull();

    features.value = {
      ...features.value,
      enableResultModRanges: false,
    };
    await flush();
    expect(mock.getAttribute('data-poexd-result-mod-ranges')).toBeNull();
  });

  it('rebuilds the row when a feature comes back after a cleanup removed its nodes', async () => {
    const features = ref<Record<keyof ResultFeatureFlags, boolean>>({ ...allOn });
    mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(features.value) }));
    await flush();

    // 全部關掉後，結果強化的清理會掃整頁移除空的按鈕容器與快篩按鈕
    features.value = {
      ...allOn,
      sidebarModulePinnedItems: false,
      enableResultPobCopy: false,
      enableResultExternalLinks: false,
      enableResultModQuickFilter: false,
    };
    await flush();
    document
      .querySelectorAll('.poexd-left-actions, .poexd-result-mod-actions')
      .forEach((el) => el.remove());

    features.value = { ...allOn };
    await flush();
    const mock = document.querySelector<HTMLElement>('[data-poexd-guide-mock]')!;
    expect(mock.querySelector('.poexd-left-actions .poexd-pob-copy-btn')).not.toBeNull();
    expect(mock.querySelectorAll('.poexd-result-mod-actions').length).toBe(3);
  });

  it('keeps mock nodes, styles, and text untouched when enhancers clean up or translator runs', async () => {
    mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(allOn) }));
    await flush();

    removeLeftActionsByClass('poexd-pob-copy-btn');
    removeAllResultEnhancementStyles();

    const mock = document.querySelector<HTMLElement>('[data-poexd-guide-mock]')!;
    expect(mock.querySelector('.poexd-pob-copy-btn')).not.toBeNull();
    expect(mock.querySelector('.poexd-filter-mod-highlight')).not.toBeNull();
    expect(document.getElementById('poexd-result-left-actions-style')).not.toBeNull();
    expect(document.getElementById('poexd-filter-mod-highlight-style')).not.toBeNull();

    const translator = createResultTranslator({
      modLines: {},
      items: {},
      labels: { DB: '資料庫' },
    });
    translator.translate(document);
    expect(mock.querySelector('.poexd-result-link-btn')?.textContent?.trim()).toBe('DB');
  });

  it('renders English mod subtitles in the mock row when bilingual is enabled', async () => {
    mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(allOn, true) }));
    await flush();

    const mock = document.querySelector<HTMLElement>('[data-poexd-guide-mock]')!;
    const subtitles = mock.querySelectorAll('.poexd-result-mod-en');
    expect(subtitles).toHaveLength(3);
    expect(subtitles[0]?.textContent).toBe('Adds 20 to 31 Cold Damage');
  });

  it('matches official default vs compact layouts without 2x width overflow and reacts to layout changes', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    const trade = document.createElement('div');
    trade.id = 'trade';
    trade.getBoundingClientRect = () =>
      ({ left: 400, top: 0, width: 1000, height: 800, right: 1400, bottom: 800 }) as DOMRect;
    const realResults = document.createElement('div');
    realResults.className = 'results';
    trade.appendChild(realResults);
    document.body.appendChild(trade);

    mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(allOn) }));
    await flush();

    const frame = trade.querySelector<HTMLElement>('[data-page-guide-mock-frame]')!;
    const mock = trade.querySelector<HTMLElement>('[data-poexd-guide-mock]')!;
    expect(mock.classList.contains('compact')).toBe(false);
    expect(mock.classList.contains('two')).toBe(false);
    expect(mock.style.width).toBe('100%');
    expect(frame.style.width).toBe('840px');
    expect(frame.style.overflow).toBe('clip');

    realResults.className = 'results compact';
    await flush();
    expect(mock.classList.contains('compact')).toBe(true);
    expect(mock.classList.contains('two')).toBe(false);
    expect(mock.style.width).toBe('100%');
    expect(frame.style.width).toBe('620px');

    realResults.className = 'results compact two';
    await flush();
    expect(mock.classList.contains('compact')).toBe(true);
    expect(mock.classList.contains('two')).toBe(false);
    expect(frame.style.width).toBe('620px');

    realResults.className = 'results';
    await flush();
    expect(mock.classList.contains('compact')).toBe(false);
    expect(frame.style.width).toBe('840px');
  });

  it('stays clear of the left and right sidebar in default layout when #trade is narrower than 840px', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1250 });
    const trade = document.createElement('div');
    trade.id = 'trade';
    trade.getBoundingClientRect = () =>
      ({ left: 476, top: 75, width: 754, height: 500, right: 1230, bottom: 575 }) as DOMRect;
    const realResults = document.createElement('div');
    realResults.className = 'results nosort';
    trade.appendChild(realResults);
    document.body.appendChild(trade);

    sidebarOccupancy.publish({ side: 'left', width: 471, mode: 'push' });

    mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(allOn) }));
    await flush();

    const frame = trade.querySelector<HTMLElement>('[data-page-guide-mock-frame]')!;
    const mock = trade.querySelector<HTMLElement>('[data-poexd-guide-mock]')!;
    const left = Number.parseFloat(frame.style.left);
    const width = Number.parseFloat(frame.style.width);
    expect(left).toBeGreaterThanOrEqual(476);
    expect(left + width).toBeLessThanOrEqual(1230);
    expect(width).toBe(722);
    expect(mock.classList.contains('compact')).toBe(false);

    // 側邊欄切換到右側且可用寬度低於三欄門檻時，不必等 window resize 就重算並退回精簡版面
    trade.getBoundingClientRect = () =>
      ({ left: 20, top: 75, width: 640, height: 500, right: 660, bottom: 575 }) as DOMRect;
    sidebarOccupancy.publish({ side: 'right', width: 580, mode: 'push' });
    await flush();

    const rightModeLeft = Number.parseFloat(frame.style.left);
    const rightModeWidth = Number.parseFloat(frame.style.width);
    expect(rightModeLeft).toBeGreaterThanOrEqual(20);
    expect(rightModeLeft + rightModeWidth).toBeLessThanOrEqual(660);
    expect(mock.classList.contains('compact')).toBe(true);
  });

  it('follows the page when only its frame is resized and #trade merely shifts', async () => {
    const callbacks = new Map<Element, () => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe(target: Element) {
          callbacks.set(target, this.callback);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1900 });
      const pageFrame = document.createElement('div');
      pageFrame.className = 'content';
      const trade = document.createElement('div');
      trade.id = 'trade';
      trade.getBoundingClientRect = () => new DOMRect(100, 75, 1000, 500);
      pageFrame.appendChild(trade);
      document.body.appendChild(pageFrame);
      mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(allOn) }));
      await flush();
      const left = () =>
        Number.parseFloat(
          trade.querySelector<HTMLElement>('[data-page-guide-mock-frame]')!.style.left,
        );
      const before = left();

      trade.getBoundingClientRect = () => new DOMRect(300, 75, 1000, 500);
      callbacks.get(pageFrame)!();
      await flush();
      expect(left()).toBe(before + 200);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps clear of an unpinned sidebar that floats over the page', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1366 });
    sidebarOccupancy.publish({ side: 'left', width: 423, mode: 'float' });

    mountComponent(() => h(PageGuideOfficialResult, { settings: settingsWith(allOn) }));
    await flush();
    const frame = document.querySelector<HTMLElement>('[data-page-guide-mock-frame]')!;
    expect(Number.parseFloat(frame.style.left)).toBeGreaterThanOrEqual(423);
  });
});
