import type { Preferences } from './preferences-contract';

/** 開關側邊欄的快捷鍵；停用快捷鍵或沒有設定時為空字串 */
export const resolveToggleHotkey = (
  snapshot: Readonly<Pick<Preferences, 'enableHotkeys' | 'hotkeyToggleSidebar'>> | null,
): string => (snapshot?.enableHotkeys === false ? '' : (snapshot?.hotkeyToggleSidebar ?? ''));

/** 按鈕提示後面附上快捷鍵 */
export const withHotkeyHint = (text: string, hotkey: string): string =>
  hotkey ? `${text} · ${hotkey}` : text;
