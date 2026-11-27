/**
 * 找相似面板（ADR-0020）的 shadow host：浮在觸發的結果列附近，狀態全部來自工作階段。
 * 樣式與主題跟提示框（toast-host.ts）同一套做法。
 */
import { createApp, h, shallowRef, watch, type App } from 'vue';
import { ConfigProvider } from 'reka-ui';
import SimilarSearchPanel from '@/components/similar-search/SimilarSearchPanel.vue';
import { applyThemeToHost, type ThemeOverridesInput } from '@/lib/theme/theme-runtime';
import { DEFAULT_THEME_ID } from '@/lib/theme/theme-contract';
import { LAYOUT_TOKENS, syncUiRuntimeTokens } from '@/lib/tokens';
import { listenPoeEvent } from '@/utils/event-contracts';
import { loadExtensionJson } from '@/utils/extension-json-cache';
import { getActiveDisplayLocaleRef } from '@/utils/i18n';
import { loadModLineTranslator, type ModLineTranslator } from '@/utils/pob-mod-translator';
import {
  readSidebarViewportInsets,
  type SidebarViewportInsets,
} from '@/utils/sidebar-viewport-insets';
import type { PoeVersion } from '@/utils/trade-context';
import { appendShadowHostStyle } from './shadow-host-style';
import {
  HOME_BATCH_KEY,
  type SimilarPanelAnchor,
  type SimilarSearchSession,
  type SimilarSessionState,
} from './similar-search-session';

export const SIMILAR_PANEL_HOST_TAG = 'poexd-similar-search-panel';

export interface SimilarPanelAppearance {
  theme?: unknown;
  themeCustomOverrides?: unknown;
  fontSizeScale?: number;
  densityScale?: number;
}

export interface SimilarPanelHost {
  syncAppearance(appearance: SimilarPanelAppearance): void;
  dispose(): void;
}

const GAP = 6;
const MARGIN = 8;
/** 一側至少要有這麼高才往那一側開，否則佔滿視窗高度 */
const MIN_COMFORT_HEIGHT = 360;

const HOST_CSS = `
  :host {
    display: block !important;
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;
    width: 0 !important;
    height: 0 !important;
    overflow: visible !important;
    /* 高於側邊欄（2147483645）、低於全域 Toast（2147483647），不依賴 DOM 掛載順序 */
    z-index: 2147483646 !important;
  }
`;

export type SimilarPanelPlacement = { left: number; maxHeight: number } & (
  | { top: number }
  | { bottom: number }
);

function clampHorizontal(left: number, viewportWidth: number, panelWidth: number): number {
  return Math.max(MARGIN, Math.min(left, viewportWidth - panelWidth - MARGIN));
}

/**
 * 計算面板位置：
 * - `placement === 'sidebar'`（從釘選物品或結果看板開啟）：貼齊側邊欄外側（靠左時放右側、靠右時放左側），
 *   垂直與被點列上緣對齊；下方空間不足時改貼齊被點列下緣往上開，兩邊都不夠則佔滿視窗高度。
 * - 一般結果列：放在列的下方；下方放不下時往上開、貼齊列的上緣；兩邊都放不下時佔滿視窗高度。
 * 最大高度就是那一側的可用空間，內容在面板裡捲動，不會超出視窗。
 */
export function panelPosition(
  anchor: SimilarPanelAnchor,
  viewport: { width: number; height: number },
  panelWidth: number = LAYOUT_TOKENS.similarPanelWidthPx,
  sidebarInsets: SidebarViewportInsets = { left: 0, right: 0 },
): SimilarPanelPlacement {
  if (anchor.placement === 'sidebar') {
    const preferredLeft =
      sidebarInsets.left > 0
        ? sidebarInsets.left + GAP
        : sidebarInsets.right > 0
          ? viewport.width - sidebarInsets.right - GAP - panelWidth
          : anchor.right + GAP + panelWidth + MARGIN <= viewport.width
            ? anchor.right + GAP
            : anchor.left - GAP - panelWidth;
    const left = clampHorizontal(preferredLeft, viewport.width, panelWidth);
    const alignedTop = Math.max(MARGIN, anchor.top);
    const availBelow = viewport.height - alignedTop - MARGIN;
    if (availBelow >= MIN_COMFORT_HEIGHT) {
      return { top: alignedTop, left, maxHeight: availBelow };
    }
    const alignedBottom = Math.max(MARGIN, viewport.height - anchor.bottom);
    const availAbove = viewport.height - alignedBottom - MARGIN;
    if (availAbove >= MIN_COMFORT_HEIGHT) {
      return { bottom: alignedBottom, left, maxHeight: availAbove };
    }
    return { top: MARGIN, left, maxHeight: viewport.height - MARGIN * 2 };
  }
  const left = clampHorizontal(anchor.left, viewport.width, panelWidth);
  const topBelow = Math.max(MARGIN, anchor.bottom + GAP);
  const below = viewport.height - topBelow - MARGIN;
  if (below >= MIN_COMFORT_HEIGHT) return { top: topBelow, left, maxHeight: below };
  const bottomAbove = Math.max(MARGIN, viewport.height - anchor.top + GAP);
  const above = viewport.height - bottomAbove - MARGIN;
  if (above >= MIN_COMFORT_HEIGHT) {
    return { bottom: bottomAbove, left, maxHeight: above };
  }
  return { top: MARGIN, left, maxHeight: Math.max(0, viewport.height - MARGIN * 2) };
}

function placementStyle(placement: SimilarPanelPlacement): Record<string, string> {
  const [edge, offset] = 'top' in placement ? ['top', placement.top] : ['bottom', placement.bottom];
  return { position: 'fixed', left: `${placement.left}px`, [edge]: `${offset}px` };
}

interface MountedPanel {
  app: App;
  host: HTMLElement;
  remove(): void;
}

const modTranslatorCache = new Map<string, Promise<ModLineTranslator | undefined>>();

function loadCachedModLineTranslator(
  version: PoeVersion,
  locale: string,
): Promise<ModLineTranslator | undefined> {
  const key = `${version}|${locale}`;
  const cached = modTranslatorCache.get(key);
  if (cached) return cached;
  const task = loadModLineTranslator(loadExtensionJson, { version, locale }).catch(() => {
    if (modTranslatorCache.get(key) === task) modTranslatorCache.delete(key);
    return undefined;
  });
  modTranslatorCache.set(key, task);
  return task;
}

export function mountSimilarSearchPanelHost(input: {
  ctx: unknown;
  version: PoeVersion;
  session: SimilarSearchSession;
  loadModTranslator?: (
    version: PoeVersion,
    locale: string,
  ) => Promise<ModLineTranslator | undefined>;
}): SimilarPanelHost {
  const { session, version } = input;
  const loadModTranslator = input.loadModTranslator ?? loadCachedModLineTranslator;
  const state = shallowRef<SimilarSessionState>(session.getState());
  const portal = shallowRef<HTMLElement | null>(null);
  const modTranslator = shallowRef<ModLineTranslator | undefined>(undefined);
  const displayLocale = getActiveDisplayLocaleRef();
  const viewport = shallowRef({ width: window.innerWidth, height: window.innerHeight });
  const onResize = () => {
    viewport.value = { width: window.innerWidth, height: window.innerHeight };
  };
  window.addEventListener('resize', onResize);
  const scale = shallowRef(1);
  const layoutTick = shallowRef(0);
  const bumpLayout = () => {
    layoutTick.value += 1;
  };
  const stopWidthPreview = listenPoeEvent('poexd-sidebar-width-preview', bumpLayout);
  let appearance: SimilarPanelAppearance = {};
  let mounted: MountedPanel | null = null;
  let disposed = false;
  let translatorToken = 0;
  let loadedLocale: string | undefined;

  // 只在面板開啟時依目前顯示語系載入共用詞綴翻譯；未開啟前零開銷，切換語系即時更新
  const stopTranslatorWatch = watch(
    [() => state.value.open, displayLocale],
    ([open, locale]) => {
      if (!open) return;
      if (loadedLocale === locale) return;
      const token = ++translatorToken;
      modTranslator.value = undefined;
      loadedLocale = undefined;
      void Promise.resolve(loadModTranslator(version, locale))
        .catch(() => undefined)
        .then((loaded) => {
          if (disposed || token !== translatorToken) return;
          loadedLocale = locale;
          modTranslator.value = loaded;
        });
    },
    { immediate: true },
  );

  const applyAppearance = () => {
    scale.value = appearance.fontSizeScale ?? 1;
    bumpLayout();
    if (!mounted) return;
    applyThemeToHost(
      mounted.host,
      appearance.theme ?? DEFAULT_THEME_ID,
      appearance.themeCustomOverrides as ThemeOverridesInput,
    );
    syncUiRuntimeTokens(mounted.host, {
      scale: scale.value,
      density: appearance.densityScale ?? 1,
    });
  };

  const render = () => {
    const current = state.value;
    void layoutTick.value;
    if (!current.open || !current.anchor) return null;
    const panelWidth = LAYOUT_TOKENS.similarPanelWidthPx * scale.value;
    const panelMaxHeight = LAYOUT_TOKENS.similarPanelMaxHeightPx * scale.value;
    const placement = panelPosition(
      current.anchor,
      viewport.value,
      panelWidth,
      current.anchor.placement === 'sidebar' ? readSidebarViewportInsets() : undefined,
    );
    const activeTranslator = modTranslator.value;
    const translateLine = activeTranslator
      ? (line: string) => activeTranslator.translate(line)
      : undefined;
    return h(ConfigProvider, { teleportTo: portal.value ?? undefined, scrollBody: false }, () =>
      h('div', { style: placementStyle(placement) }, [
        h(SimilarSearchPanel, {
          state: current,
          maxHeight: Math.min(placement.maxHeight, panelMaxHeight),
          version,
          homeKey: HOME_BATCH_KEY,
          translateLine,
          onUpdateDraft: (update: Parameters<SimilarSearchSession['updateDraft']>[0]) =>
            session.updateDraft(update),
          onStart: () => void session.start(),
          onActivate: (key: string) => void session.activate(key),
          onSetSortMode: (mode: Parameters<SimilarSearchSession['setSortMode']>[0]) =>
            void session.setSortMode(mode),
          onBack: () => void session.backToMySearch(),
          onClose: () => void session.close(),
        }),
      ]),
    );
  };

  const onMount = (container: HTMLElement, shadow: ShadowRoot, host: HTMLElement) => {
    appendShadowHostStyle(shadow, HOST_CSS);
    container.style.fontFamily = "'Microsoft JhengHei', '微軟正黑體', sans-serif";
    container.style.fontSize = 'var(--pxd-font-secondary)';
    container.style.color = 'var(--foreground)';
    const portalTarget = document.createElement('div');
    shadow.appendChild(portalTarget);
    portal.value = portalTarget;
    const app = createApp({ setup: () => render });
    app.mount(container);
    return { app, host };
  };

  const stopState = session.subscribe((next) => {
    state.value = next;
  });

  void mountPanel(input.ctx, onMount).then((panel) => {
    if (disposed) {
      panel?.remove();
      return;
    }
    mounted = panel;
    applyAppearance();
  });

  return {
    syncAppearance(next) {
      appearance = { ...appearance, ...next };
      applyAppearance();
    },
    dispose() {
      disposed = true;
      window.removeEventListener('resize', onResize);
      stopWidthPreview();
      stopTranslatorWatch();
      stopState();
      mounted?.remove();
      mounted = null;
    },
  };
}

type OnMount = (
  container: HTMLElement,
  shadow: ShadowRoot,
  host: HTMLElement,
) => { app: App; host: HTMLElement };

async function mountPanel(ctx: unknown, onMount: OnMount): Promise<MountedPanel | null> {
  if (typeof document === 'undefined') return null;
  if (typeof createShadowRootUi === 'function' && ctx) {
    let app: App | null = null;
    const ui = await createShadowRootUi(ctx as Parameters<typeof createShadowRootUi>[0], {
      name: SIMILAR_PANEL_HOST_TAG,
      position: 'inline',
      anchor: 'body',
      onMount: (container, shadow, host) => {
        app = onMount(container, shadow, host).app;
      },
      onRemove: () => app?.unmount(),
    });
    ui.mount();
    return { app: app!, host: ui.shadowHost, remove: () => ui.remove() };
  }
  const host = document.createElement(SIMILAR_PANEL_HOST_TAG);
  const shadow = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div');
  shadow.appendChild(container);
  document.body.appendChild(host);
  const { app } = onMount(container, shadow, host);
  return {
    app,
    host,
    remove: () => {
      app.unmount();
      host.remove();
    },
  };
}
