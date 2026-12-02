import { readonly, ref } from 'vue';
import type { PobBookmarkFolder } from '../pob-build/pob-bookmark-bridge';

const rowId = (buildId: string, key: string) => `${buildId}\u0000${key}`;

/**
 * Workspace 內部的選單部件：項目的「更多動作」選單（含書籤資料夾）、build 的操作選單與整體搜尋設定。
 * 每次開啟項目選單都重新讀資料夾，書籤面板的變動才會反映；較早送出的讀取晚回來時不覆蓋目前的選單。
 */
export function createPobMenus(listBookmarkFolders: () => Promise<PobBookmarkFolder[]>) {
  const openRowId = ref<string | null>(null);
  const openBuildMenuId = ref<string | null>(null);
  const openSettingsId = ref<string | null>(null);
  /** 書籤資料夾；null 表示載入中 */
  const bookmarkFolders = ref<PobBookmarkFolder[] | null>(null);

  const isRowMenuOpen = (buildId: string, key: string) => openRowId.value === rowId(buildId, key);

  const setRowMenuOpen = (buildId: string, key: string, open: boolean) => {
    const id = rowId(buildId, key);
    if (!open) {
      if (openRowId.value === id) openRowId.value = null;
      return;
    }
    openRowId.value = id;
    bookmarkFolders.value = null;
    void listBookmarkFolders().then((folders) => {
      if (openRowId.value === id) bookmarkFolders.value = folders;
    });
  };

  const isBuildMenuOpen = (buildId: string) => openBuildMenuId.value === buildId;

  const setBuildMenuOpen = (buildId: string, open: boolean) => {
    if (open) openBuildMenuId.value = buildId;
    else if (openBuildMenuId.value === buildId) openBuildMenuId.value = null;
  };

  const isSettingsOpen = (buildId: string) => openSettingsId.value === buildId;

  const setSettingsOpen = (buildId: string, open: boolean) => {
    if (open) openSettingsId.value = buildId;
    else if (openSettingsId.value === buildId) openSettingsId.value = null;
  };

  /** 標題的懸停操作在選單或設定開啟時保持顯示 */
  const isHeaderActive = (buildId: string) => isBuildMenuOpen(buildId) || isSettingsOpen(buildId);

  return {
    bookmarkFolders: readonly(bookmarkFolders),
    isRowMenuOpen,
    setRowMenuOpen,
    isBuildMenuOpen,
    setBuildMenuOpen,
    isSettingsOpen,
    setSettingsOpen,
    isHeaderActive,
  };
}
