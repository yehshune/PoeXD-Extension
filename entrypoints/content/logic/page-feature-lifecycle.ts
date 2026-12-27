/**
 * 頁內功能的共用生命週期（ADR-0029）：功能只說明自己何時啟用、如何安裝與套用偏好；
 * 開關、故障隔離與釋放由這裡負責。功能之間互不依賴，安裝順序沒有意義。
 */
import type { TradePageRole } from '@/utils/live-search-contract';
import { isExtensionContextInvalidated, type PageFeatureHealth } from '@/utils/page-feature-health';
import type { PageFeatureId } from '@/utils/page-feature-status';
import type { Preferences } from '@/utils/preferences';
import { createDisposableStack, type DisposableStack } from './disposable-stack';

export interface PageFeatureContext {
  readonly pageRole: TradePageRole;
  readonly preferences: Readonly<Preferences>;
}

export interface PageFeatureInstallContext extends PageFeatureContext {
  /** 每取得一項資源就登記清理；安裝到一半失敗時，已登記的照樣清理 */
  readonly onRelease: (cleanup: () => void) => void;
}

type ApplyPreferences = (preferences: Readonly<Preferences>) => void;

export interface PageFeature {
  /** 錯誤紀錄用的名稱 */
  readonly name: string;
  /** 「功能狀態」裡的項目；null 表示不顯示，但仍與其他功能隔離 */
  readonly statusId: PageFeatureId | null;
  isActive(context: PageFeatureContext): boolean;
  /**
   * 事件監聽必須在這裡同步註冊：側邊欄掛載後就不再補送早期事件。
   * 需要跟著偏好更新時回傳套用函式，不要自行訂閱偏好；套用時顯示語言已經更新。
   */
  install(context: PageFeatureInstallContext): ApplyPreferences | void;
}

export interface PageFeatureLifecycle {
  /** 知道頁面角色後呼叫一次；在這之前的偏好變更不會觸發任何功能 */
  install(pageRole: TradePageRole, preferences: Readonly<Preferences>): void;
  applyPreferences(preferences: Readonly<Preferences>): void;
  dispose(): void;
}

interface FeatureEntry {
  readonly feature: PageFeature;
  installation: {
    readonly resources: DisposableStack;
    readonly apply: ApplyPreferences | void;
  } | null;
  /** 出錯一次就不再安裝，直到重新整理頁面 */
  isPaused: boolean;
}

export function createPageFeatureLifecycle(
  features: readonly PageFeature[],
  health: PageFeatureHealth,
): PageFeatureLifecycle {
  const entries: FeatureEntry[] = features.map((feature) => ({
    feature,
    installation: null,
    isPaused: false,
  }));
  let pageRole: TradePageRole | null = null;
  let isDisposed = false;

  const release = (entry: FeatureEntry) => {
    const { installation } = entry;
    entry.installation = null;
    installation?.resources.dispose();
  };

  const install = (entry: FeatureEntry, context: PageFeatureContext) => {
    const resources = createDisposableStack();
    try {
      const apply = entry.feature.install({
        ...context,
        onRelease: (cleanup) => void resources.add(cleanup),
      });
      entry.installation = { resources, apply };
    } catch (error) {
      resources.dispose();
      throw error;
    }
  };

  const sync = (entry: FeatureEntry, context: PageFeatureContext) => {
    if (entry.isPaused) return;
    const { feature } = entry;
    try {
      if (!feature.isActive(context)) release(entry);
      else if (entry.installation) entry.installation.apply?.(context.preferences);
      else install(entry, context);
    } catch (error) {
      entry.isPaused = true;
      release(entry);
      if (isExtensionContextInvalidated(error)) throw error;
      console.error(`[PoeXD] 頁內功能「${feature.name}」出錯，已停用:`, error);
      if (feature.statusId) health.reportError(feature.statusId, error);
    }
  };

  const syncAll = (preferences: Readonly<Preferences>) => {
    if (isDisposed || pageRole === null) return;
    for (const entry of entries) sync(entry, { pageRole, preferences });
  };

  return {
    install(role, preferences) {
      pageRole = role;
      syncAll(preferences);
    },
    applyPreferences: syncAll,
    dispose() {
      if (isDisposed) return;
      isDisposed = true;
      for (const entry of [...entries].reverse()) release(entry);
    },
  };
}
