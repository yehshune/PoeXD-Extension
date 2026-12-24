import { extensionMessaging } from './extension-protocol';
import { detectTradeContextFromUrl } from './trade-context';
import { isTradePagePath } from './trade-route-boundary';

export const DEFAULT_ACTION_POPUP = 'popup.html';

export interface ActionTabLike {
  id?: number;
  url?: string;
  pendingUrl?: string;
}

export interface ActionApiLike {
  setPopup(details: { tabId?: number; popup: string }): Promise<void> | void;
  /** Chrome 127+／Firefox 才有；開啟目前分頁設定的 popup */
  openPopup?(): Promise<void> | void;
  onClicked: {
    addListener(callback: (tab: ActionTabLike) => void): void;
    removeListener?(callback: (tab: ActionTabLike) => void): void;
  };
}

export interface ActionTabsApiLike {
  get(tabId: number): Promise<ActionTabLike | undefined>;
  query(queryInfo: Record<string, unknown>): Promise<ActionTabLike[]>;
  onCreated: {
    addListener(callback: (tab: ActionTabLike) => void): void;
    removeListener?(callback: (tab: ActionTabLike) => void): void;
  };
  onUpdated: {
    addListener(
      callback: (
        tabId: number,
        changeInfo: { url?: string; status?: string },
        tab: ActionTabLike,
      ) => void,
    ): void;
    removeListener?(
      callback: (
        tabId: number,
        changeInfo: { url?: string; status?: string },
        tab: ActionTabLike,
      ) => void,
    ): void;
  };
  onActivated: {
    addListener(callback: (activeInfo: { tabId: number }) => void): void;
    removeListener?(callback: (activeInfo: { tabId: number }) => void): void;
  };
  onReplaced?: {
    addListener(callback: (addedTabId: number, removedTabId: number) => void): void;
    removeListener?(callback: (addedTabId: number, removedTabId: number) => void): void;
  };
}

export interface ActionRuntimeApiLike {
  onInstalled?: {
    addListener(callback: () => void): void;
    removeListener?(callback: () => void): void;
  };
  onStartup?: {
    addListener(callback: () => void): void;
    removeListener?(callback: () => void): void;
  };
}

export interface ActionSidebarToggleOptions {
  action?: ActionApiLike;
  tabs?: ActionTabsApiLike;
  runtime?: ActionRuntimeApiLike;
  /** 通知指定分頁切換側邊欄；預設透過 extensionMessaging 送往該分頁 */
  sendToggle?: (tabId: number) => Promise<void> | void;
}

function pickTabUrl(...candidates: Array<string | undefined>): string | undefined {
  for (const candidate of candidates) {
    if (candidate) return candidate;
  }
  return undefined;
}

function isSidebarTradeUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    if (!isTradePagePath(new URL(rawUrl).pathname)) {
      return false;
    }
  } catch {
    return false;
  }
  return detectTradeContextFromUrl(rawUrl).isTradePage;
}

/**
 * 市集分頁移除 popup（改由 action.onClicked 直接切換該分頁的側邊欄），非市集分頁保留快速入口 popup。
 */
export function resolveActionPopupForUrl(url?: string): string {
  return isSidebarTradeUrl(url) ? '' : DEFAULT_ACTION_POPUP;
}

export async function syncTabActionPopup(
  tabId: number | undefined,
  url: string | undefined,
  action: ActionApiLike,
): Promise<void> {
  if (tabId === undefined) return;
  const popup = resolveActionPopupForUrl(url);
  try {
    await action.setPopup({ tabId, popup });
  } catch {
    // 分頁可能在非同步更新期間已關閉
  }
}

/** 瀏覽器在分頁沒有可接收訊息的 content script 時回報的錯誤 */
function isMissingReceiverError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /receiving end does not exist/i.test(message);
}

export function registerActionSidebarToggle(options: ActionSidebarToggleOptions = {}): () => void {
  const action: ActionApiLike | undefined =
    options.action ?? (typeof chrome !== 'undefined' ? chrome?.action : undefined);
  const tabs: ActionTabsApiLike | undefined =
    options.tabs ?? (typeof chrome !== 'undefined' ? chrome?.tabs : undefined);
  const runtime: ActionRuntimeApiLike | undefined =
    options.runtime ?? (typeof chrome !== 'undefined' ? chrome?.runtime : undefined);
  const sendToggle =
    options.sendToggle ??
    ((tabId: number) => extensionMessaging.sendMessage('sidebar:toggle', undefined, tabId));

  if (!action || !tabs) {
    return () => {};
  }

  const syncTabById = async (tabId: number) => {
    try {
      const tab = await tabs.get(tabId);
      if (!tab) return;
      await syncTabActionPopup(tab.id ?? tabId, pickTabUrl(tab.url, tab.pendingUrl), action);
    } catch {
      // 分頁可能已關閉
    }
  };

  const syncAllTabs = async () => {
    try {
      const allTabs = await tabs.query({});
      await Promise.all(
        allTabs.map((tab) =>
          syncTabActionPopup(tab.id, pickTabUrl(tab.url, tab.pendingUrl), action),
        ),
      );
    } catch {
      // 忽略啟動／關閉期間的暫時性查詢錯誤
    }
  };

  const handleActionClicked = (tab: ActionTabLike) => {
    const url = pickTabUrl(tab?.url, tab?.pendingUrl);
    if (!isSidebarTradeUrl(url)) {
      void syncTabActionPopup(tab?.id, url, action);
      return;
    }
    const tabId = tab?.id;
    if (tabId === undefined) return;
    void Promise.resolve()
      .then(() => sendToggle(tabId))
      .catch((error: unknown) => {
        // 只有分頁真的沒有 content script 才改開 popup；側欄還在載入（沒回應）時維持原樣，免得市集分頁卡在 popup
        if (isMissingReceiverError(error)) void openPopupFallback(tabId);
      });
  };

  /**
   * 分頁沒有可接收的 content script（擴充剛更新、分頁還沒重新整理或在驗證頁）：
   * 改回快速入口 popup 並嘗試直接打開，點了才不會毫無反應；分頁重新載入後會再依網址同步回來。
   */
  const openPopupFallback = async (tabId: number) => {
    try {
      await action.setPopup({ tabId, popup: DEFAULT_ACTION_POPUP });
      await action.openPopup?.();
    } catch {
      // openPopup 需要使用者手勢或瀏覽器不支援時，至少下次點擊會開 popup
    }
  };

  const handleTabCreated = (tab: ActionTabLike) => {
    void syncTabActionPopup(tab.id, pickTabUrl(tab.url, tab.pendingUrl), action);
  };

  const handleTabUpdated = (
    tabId: number,
    changeInfo: { url?: string; status?: string },
    tab: ActionTabLike,
  ) => {
    if (changeInfo.url === undefined && changeInfo.status === undefined) return;
    void syncTabActionPopup(tabId, pickTabUrl(changeInfo.url, tab?.url, tab?.pendingUrl), action);
  };

  const handleTabActivated = (activeInfo: { tabId: number }) => {
    void syncTabById(activeInfo.tabId);
  };

  const handleTabReplaced = (addedTabId: number) => {
    void syncTabById(addedTabId);
  };

  const handleRuntimeEvent = () => {
    void syncAllTabs();
  };

  action.onClicked.addListener(handleActionClicked);
  tabs.onCreated.addListener(handleTabCreated);
  tabs.onUpdated.addListener(handleTabUpdated);
  tabs.onActivated.addListener(handleTabActivated);
  tabs.onReplaced?.addListener(handleTabReplaced);
  runtime?.onInstalled?.addListener(handleRuntimeEvent);
  runtime?.onStartup?.addListener(handleRuntimeEvent);

  void syncAllTabs();

  return () => {
    action.onClicked.removeListener?.(handleActionClicked);
    tabs.onCreated.removeListener?.(handleTabCreated);
    tabs.onUpdated.removeListener?.(handleTabUpdated);
    tabs.onActivated.removeListener?.(handleTabActivated);
    tabs.onReplaced?.removeListener?.(handleTabReplaced);
    runtime?.onInstalled?.removeListener?.(handleRuntimeEvent);
    runtime?.onStartup?.removeListener?.(handleRuntimeEvent);
  };
}
