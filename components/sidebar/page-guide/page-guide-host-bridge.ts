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

/**
 * 封裝指出位置時對官方頁面 DOM 與主世界 RPC 的操作，測試可由 host 逐項替換。
 */
export function createPageGuideHostBridge(attachedHost: Readonly<Ref<PageGuideHost | null>>) {
  let revealedTwoColumnFilters = false;

  const wait = (ms: number): Promise<void> =>
    attachedHost.value?.wait
      ? attachedHost.value.wait(ms)
      : new Promise((resolve) => setTimeout(resolve, ms));

  const requestDemo = async (action: PageGuideDemoAction): Promise<boolean> => {
    if (attachedHost.value?.requestDemo) {
      return attachedHost.value.requestDemo(action);
    }
    return (
      await requestMainWorld(
        'page-guide.demo',
        { action },
        { timeoutMs: PAGE_GUIDE_DEMO_TIMEOUT_MS },
      )
    ).ok;
  };

  const notify = (message: string): void => {
    if (attachedHost.value?.notify) {
      attachedHost.value.notify(message);
      return;
    }
    dispatchPoeEvent('poexd-toast', { message });
  };

  const scrollIntoView = (el: Element): void => {
    if (attachedHost.value?.scrollIntoView) {
      attachedHost.value.scrollIntoView(el);
      return;
    }
    el.scrollIntoView?.({
      block: 'center',
      inline: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  const revealResults = (selectors: readonly string[] | null): void => {
    if (attachedHost.value?.revealResults) {
      attachedHost.value.revealResults(selectors);
      return;
    }
    if (selectors) revealResultWith(selectors);
    else clearResultReveal();
  };

  const isTwoColumnCollapsed = (): boolean => {
    if (typeof document === 'undefined') return false;
    const root = document.documentElement;
    return (
      root.getAttribute(TWO_COLUMN_ATTR) === 'active' &&
      root.getAttribute(TWO_COLUMN_COLLAPSED_ATTR) === 'true'
    );
  };

  const ensureTwoColumnFiltersVisible = (): void => {
    if (revealedTwoColumnFilters) return;
    if (attachedHost.value?.revealTwoColumnFilters) {
      if (attachedHost.value.revealTwoColumnFilters(true) === true) revealedTwoColumnFilters = true;
      return;
    }
    if (!isTwoColumnCollapsed()) return;
    dispatchPoeEvent('poexd-reveal-two-column-filters', true);
    revealedTwoColumnFilters = true;
  };

  const restoreTwoColumnFilters = (): void => {
    if (!revealedTwoColumnFilters) return;
    revealedTwoColumnFilters = false;
    if (attachedHost.value?.revealTwoColumnFilters) {
      attachedHost.value.revealTwoColumnFilters(false);
      return;
    }
    dispatchPoeEvent('poexd-reveal-two-column-filters', false);
  };

  return {
    wait,
    requestDemo,
    notify,
    scrollIntoView,
    revealResults,
    ensureTwoColumnFiltersVisible,
    restoreTwoColumnFilters,
  };
}

export type PageGuideHostBridge = ReturnType<typeof createPageGuideHostBridge>;
