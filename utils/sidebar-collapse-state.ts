import type { TradePageRole } from './live-search-contract';
import type { PoeVersion } from './trade-context';

const SESSION_KEY_PREFIX = 'poexd:sidebarCollapsed:';

function getSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function tabStorageKey(version: PoeVersion): string {
  return `${SESSION_KEY_PREFIX}${version}`;
}

/** 讀取目前分頁在 sessionStorage 記憶的側邊欄收合狀態；尚未記錄時回傳 null */
export function readTabSidebarCollapsed(version: PoeVersion): boolean | null {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(tabStorageKey(version));
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

/** 記錄目前分頁（釘住模式）的側邊欄收合狀態，同分頁重整或跳轉時保留本分頁自己的狀態 */
export function writeTabSidebarCollapsed(version: PoeVersion, collapsed: boolean): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(tabStorageKey(version), String(collapsed));
  } catch {
    // 忽略無痕或受限環境下的 sessionStorage 寫入失敗
  }
}

/** 清除目前分頁的側邊欄收合記憶（例如切到未釘住模式時） */
export function clearTabSidebarCollapsed(version: PoeVersion): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(tabStorageKey(version));
  } catch {
    // 忽略受限環境錯誤
  }
}

export interface ResolveInitialSidebarCollapsedInput {
  version: PoeVersion;
  pageRole: TradePageRole;
  pinned: boolean;
  storedCollapsed: boolean;
}

/**
 * 決定頁面載入時側邊欄的初始收合狀態：
 * - 線上搜尋主控台：一律展開，不讀寫一般分頁的收合狀態
 * - 未釘住（浮動抽屜）：每次載入一律收合
 * - 釘住的一般分頁：優先沿用本分頁的 sessionStorage，新分頁再繼承 chrome.storage.local 的最後選擇
 */
export function resolveInitialSidebarCollapsed({
  version,
  pageRole,
  pinned,
  storedCollapsed,
}: ResolveInitialSidebarCollapsedInput): boolean {
  if (pageRole === 'live-search-primary') return false;
  if (!pinned) return true;
  return readTabSidebarCollapsed(version) ?? storedCollapsed;
}
