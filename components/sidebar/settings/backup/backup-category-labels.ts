import type { FullBackupCategoryId } from '@/utils/full-backup';
import { t, type I18nKey } from '@/utils/i18n';
import { PINNED_ITEM_LIMIT } from '@/utils/pinned-items';
import { MAX_POB_BUILDS } from '@/utils/pob-build-store';
import { MAX_HISTORY_ENTRIES } from '@/utils/search-record-history';

interface CategoryText {
  readonly label: I18nKey;
  /** 匯入這一類會怎麼處理本機已有的資料 */
  readonly effect: I18nKey;
  readonly limit?: number;
}

const CATEGORY_TEXT: Readonly<Record<FullBackupCategoryId, CategoryText>> = {
  settings: { label: 'backup.category.settings', effect: 'backup.effect.settings' },
  bookmarks: { label: 'sidebar.nav.bookmarks', effect: 'backup.effect.bookmarks' },
  statGroupTemplates: {
    label: 'sidebar.nav.statGroupTemplates',
    effect: 'backup.effect.statGroupTemplates',
  },
  history: {
    label: 'sidebar.nav.history',
    effect: 'backup.effect.history',
    limit: MAX_HISTORY_ENTRIES,
  },
  pinnedItems: {
    label: 'sidebar.nav.pinnedItems',
    effect: 'backup.effect.fillFreeSpace',
    limit: PINNED_ITEM_LIMIT,
  },
  pobBuilds: {
    label: 'sidebar.nav.pobBuild',
    effect: 'backup.effect.fillFreeSpace',
    limit: MAX_POB_BUILDS,
  },
  saleRecords: { label: 'marketAnalytics.module.sales', effect: 'backup.effect.saleRecords' },
};

export const backupCategoryLabel = (id: FullBackupCategoryId): string => t(CATEGORY_TEXT[id].label);

export function backupCategoryEffect(id: FullBackupCategoryId): string {
  const { effect, limit } = CATEGORY_TEXT[id];
  return limit === undefined ? t(effect) : t(effect, { limit });
}
