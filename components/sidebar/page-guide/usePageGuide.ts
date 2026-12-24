import { computed, effectScope, reactive, readonly, shallowRef } from 'vue';
import type { PageGuideDemoAction } from '@/utils/cross-world-rpc';
import { t } from '@/utils/i18n';
import { hasSearchResults } from '@/utils/page-guide-reveal';
import { createPageGuideHostBridge, type PageGuideHost } from './page-guide-host-bridge';
import { readResultPreviewSettings } from './page-guide-result-preview';
import {
  findPageGuideElement,
  getPageGuideTarget,
  type PageGuideNeed,
  type PageGuideTargetId,
} from './page-guide-targets';

export type { PageGuideHost };

/** 單點指出的外框停留時間 */
const POINT_DURATION_MS = 3200;
/** 示範條件加入後，等官方與 T 階按鈕重新渲染 */
const DEMO_RENDER_WAIT_MS = 160;

/** point：框出頁面上的位置；preview：在頁面上顯示示意結果列 */
export type GuideMode = 'idle' | 'point' | 'preview';

type ActiveDemoAction = Exclude<PageGuideDemoAction, 'restore'>;

/** 需要先在官方頁面暫時補出元素的位置，對應要送出的示範動作 */
const DEMO_ACTION_BY_NEED: Partial<Record<PageGuideNeed, ActiveDemoAction>> = {
  filters: 'show-filters',
  'stat-filter': 'add-stat-filter',
};

/** 「在頁面上指出」與示意結果預覽的共用狀態；結束時還原為了指位置而暫時改動的官方頁面。 */
export function createPageGuideSession(initialHost?: PageGuideHost) {
  const scope = effectScope(true);

  return scope.run(() => {
    const attachedHost = shallowRef<PageGuideHost | null>(null);
    const bridge = createPageGuideHostBridge(attachedHost);
    const stateWritable = reactive({ mode: 'idle' as GuideMode, label: '' });
    const elementWritable = shallowRef<Element | null>(null);
    const previewSettings = shallowRef(readResultPreviewSettings());

    let stopPreferences: (() => void) | undefined;
    /** 官方頁面目前有暫時改動，結束時要還原 */
    let demoApplied = false;
    /** 最近一次要求示範的是哪一次指出 */
    let demoOwner = 0;
    let pointTimer: ReturnType<typeof setTimeout> | undefined;
    let runToken = 0;

    const requestDemo = async (action: ActiveDemoAction, token: number): Promise<void> => {
      demoOwner = token;
      if (!(await bridge.requestDemo(action))) return;
      demoApplied = true;
      // 等待期間已經停止：沒有人會再還原，這裡補做；若已改指別處且也用到示範，留給它結束時一起還原
      if (token !== runToken && demoOwner !== runToken) await restoreDemo();
    };

    const restoreDemo = async () => {
      bridge.restoreTwoColumnFilters();
      if (!demoApplied) return;
      demoApplied = false;
      await bridge.requestDemo('restore');
    };

    const locate = async (targetId: PageGuideTargetId, token: number): Promise<Element | null> => {
      const target = getPageGuideTarget(targetId);
      bridge.revealResults(target.needs === 'results' ? target.selectors : null);
      const demoAction = target.needs ? DEMO_ACTION_BY_NEED[target.needs] : undefined;
      if (target.needs && target.needs !== 'results') bridge.ensureTwoColumnFiltersVisible();
      const found = findPageGuideElement(target);
      if (found || !demoAction) return found;
      await requestDemo(demoAction, token);
      if (token !== runToken) return null;
      await bridge.wait(DEMO_RENDER_WAIT_MS);
      return token === runToken ? findPageGuideElement(target) : null;
    };

    const stop = async () => {
      runToken += 1;
      clearTimeout(pointTimer);
      stateWritable.mode = 'idle';
      stateWritable.label = '';
      elementWritable.value = null;
      bridge.revealResults(null);
      await restoreDemo();
    };

    /** 「在頁面上指出」：捲過去、框一下，幾秒後自動消失。 */
    const pointAt = async (targetId: PageGuideTargetId, label: string) => {
      const token = runToken + 1;
      await stop();
      if (token !== runToken) return;
      const found = await locate(targetId, token);
      if (token !== runToken) return;
      if (!found) {
        await stop();
        const needsResults = getPageGuideTarget(targetId).needs === 'results';
        bridge.notify(
          t(
            !needsResults
              ? 'pageGuide.point.notFound'
              : hasSearchResults()
                ? 'pageGuide.point.notInResults'
                : 'pageGuide.point.needsResults',
          ),
        );
        return;
      }
      bridge.scrollIntoView(found);
      elementWritable.value = found;
      stateWritable.label = label;
      stateWritable.mode = 'point';
      pointTimer = setTimeout(() => {
        if (token === runToken) void stop();
      }, POINT_DURATION_MS);
    };

    /** 設定頁借用示意結果列當作即時預覽：不蓋遮罩、不阻擋側邊欄操作 */
    const openResultPreview = () => {
      void stop();
      stateWritable.mode = 'preview';
    };

    /** 關閉示意結果預覽；進行中的指出不受影響 */
    const closeResultPreview = () => {
      if (stateWritable.mode === 'preview') void stop();
    };

    const attachHost = (host: PageGuideHost) => {
      stopPreferences?.();
      attachedHost.value = host;
      previewSettings.value = readResultPreviewSettings();
      stopPreferences = host.preferences?.subscribe((snapshot) => {
        previewSettings.value = readResultPreviewSettings(snapshot);
      });
    };

    const detachHost = () => {
      void stop();
      stopPreferences?.();
      stopPreferences = undefined;
      attachedHost.value = null;
    };

    if (initialHost) attachHost(initialHost);

    return {
      state: readonly(stateWritable),
      element: computed(() => elementWritable.value),
      previewSettings: computed(() => previewSettings.value),
      attachHost,
      detachHost,
      dispose: () => {
        detachHost();
        scope.stop();
      },
      openResultPreview,
      closeResultPreview,
      pointAt,
      stop,
    };
  })!;
}

export type PageGuideSession = ReturnType<typeof createPageGuideSession>;

let sharedGuide: PageGuideSession | null = null;

/** 整個側欄共用的單例。 */
export function usePageGuide(): PageGuideSession {
  sharedGuide ??= createPageGuideSession();
  return sharedGuide;
}
