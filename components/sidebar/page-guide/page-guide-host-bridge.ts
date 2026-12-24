import { requestMainWorld, type PageGuideDemoAction } from '@/utils/cross-world-rpc';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { clearResultReveal, revealResultWith } from '@/utils/page-guide-reveal';
import type { PreferencesModule } from '@/utils/preferences';
import { TWO_COLUMN_ATTR, TWO_COLUMN_COLLAPSED_ATTR } from '@/utils/two-column-dom-contract';
import type { Ref } from 'vue';

const PAGE_GUIDE_DEMO_TIMEOUT_MS = 3000;

/**
 * Page Guide Session 唯一的外部依賴縫隙：
 * 正式環境由 Sidebar 透過 `attachHost` 注入殼層與瀏覽器配接器，測試則直接傳入 fake host。
 */
export interface PageGuideHost {
  preferences?: PreferencesModule | null;

  requestDemo?: (action: PageGuideDemoAction) => Promise<boolean>;
  notify?: (message: string) => void;
  scrollIntoView?: (el: Element) => void;
  /** 固定顯示含有這些目標的結果；null 代表還原 */
  revealResults?: (selectors: readonly string[] | null) => void;
  /** 雙欄模式下暫時展開／還原被收合的左側篩選欄；傳入 true 時回傳是否真的執行了暫時展開 */
  revealTwoColumnFilters?: (enabled: boolean) => boolean | void;

  wait?: (ms: number) => Promise<void>;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

const isTwoColumnCollapsed = (): boolean => {
  const root = document.documentElement;
  return (
    root.getAttribute(TWO_COLUMN_ATTR) === 'active' &&
    root.getAttribute(TWO_COLUMN_COLLAPSED_ATTR) === 'true'
  );
};

/** 正式環境對官方頁面 DOM 與主世界 RPC 的操作 */
const PAGE_HOST: Required<Omit<PageGuideHost, 'preferences'>> = {
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  requestDemo: async (action) => {
    const options = { timeoutMs: PAGE_GUIDE_DEMO_TIMEOUT_MS };
    return (await requestMainWorld('page-guide.demo', { action }, options)).ok;
  },
  notify: (message) => dispatchPoeEvent('poexd-toast', { message }),
  scrollIntoView: (el) =>
    el.scrollIntoView?.({
      block: 'center',
      inline: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    }),
  revealResults: (selectors) => {
    if (selectors) revealResultWith(selectors);
    else clearResultReveal();
  },
  revealTwoColumnFilters: (enabled) => {
    if (enabled && !isTwoColumnCollapsed()) return false;
    dispatchPoeEvent('poexd-reveal-two-column-filters', enabled);
    return enabled;
  },
};

/** 指出位置時對官方頁面的操作；host 有提供的項目以 host 為準（測試逐項替換） */
export function createPageGuideHostBridge(attachedHost: Readonly<Ref<PageGuideHost | null>>) {
  let revealedTwoColumnFilters = false;
  const operation = <K extends keyof typeof PAGE_HOST>(name: K): (typeof PAGE_HOST)[K] =>
    (attachedHost.value?.[name] as (typeof PAGE_HOST)[K] | undefined) ?? PAGE_HOST[name];

  return {
    wait: (ms: number) => operation('wait')(ms),
    requestDemo: (action: PageGuideDemoAction) => operation('requestDemo')(action),
    notify: (message: string) => operation('notify')(message),
    scrollIntoView: (el: Element) => operation('scrollIntoView')(el),
    revealResults: (selectors: readonly string[] | null) => operation('revealResults')(selectors),
    ensureTwoColumnFiltersVisible(): void {
      if (revealedTwoColumnFilters) return;
      revealedTwoColumnFilters = operation('revealTwoColumnFilters')(true) === true;
    },
    restoreTwoColumnFilters(): void {
      if (!revealedTwoColumnFilters) return;
      revealedTwoColumnFilters = false;
      operation('revealTwoColumnFilters')(false);
    },
  };
}
