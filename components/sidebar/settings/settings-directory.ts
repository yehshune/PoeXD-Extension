import type { Component } from 'vue';
import {
  ArchiveRestore,
  Info,
  Languages,
  LayoutGrid,
  ListChecks,
  Palette,
  PanelsTopLeft,
  Search,
} from '@lucide/vue';
import type { SettingsSectionId } from '@/utils/sidebar-modules';

/** 設定目錄的分類；前六類放功能設定，最後兩類沒有功能開關 */
export type SettingsCategoryId = SettingsSectionId | 'backup' | 'systemInfo';

export interface SettingsCategory {
  readonly id: SettingsCategoryId;
  readonly icon: Component;
  readonly titleKey: `settings.category.${SettingsCategoryId}.title`;
  /** 目錄上的一行內容說明 */
  readonly summaryKey: `settings.category.${SettingsCategoryId}.summary`;
  /** 不顯示、只供搜尋比對的文字，包含改版前的分類名稱 */
  readonly keywordsKey: `settings.category.${SettingsCategoryId}.keywords`;
}

const category = (id: SettingsCategoryId, icon: Component): SettingsCategory => ({
  id,
  icon,
  titleKey: `settings.category.${id}.title`,
  summaryKey: `settings.category.${id}.summary`,
  keywordsKey: `settings.category.${id}.keywords`,
});

/** 依目錄顯示順序排列；目錄、內頁標題與搜尋結果共用 */
export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = Object.freeze([
  category('localization', Languages),
  category('pageLayout', PanelsTopLeft),
  category('searchHotkeys', Search),
  category('resultDisplay', ListChecks),
  category('appearance', Palette),
  category('modules', LayoutGrid),
  category('backup', ArchiveRestore),
  category('systemInfo', Info),
]);

export function getSettingsCategory(id: SettingsCategoryId): SettingsCategory {
  const found = SETTINGS_CATEGORIES.find((item) => item.id === id);
  if (!found) throw new Error(`Unknown settings category: ${id}`);
  return found;
}
