import { computed, readonly, shallowReadonly, shallowRef } from 'vue';
import { downloadTextFile } from '@/utils/download-file';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import {
  FULL_BACKUP_CATEGORY_IDS,
  type FullBackupCategoryId,
  type FullBackupCategoryResult,
  type FullBackupFileError,
  type FullBackupInspection,
} from '@/utils/full-backup';
import { createChromeFullBackup, loadAllPreferences } from '@/utils/full-backup/chrome';
import { t, type I18nKey } from '@/utils/i18n';
import { resetSettingsToDefaults } from '@/utils/settings-transfer';
import type { PoeVersion } from '@/utils/trade-context';

type DialogWindow = Window & {
  poexdConfirm?: (message: string, title?: string) => Promise<boolean>;
  poexdAlert?: (message: string, title?: string) => Promise<void>;
};

type BusyAction = 'export' | 'inspect' | 'import' | 'reset';

const FILE_ERROR_KEYS: Readonly<
  Record<Exclude<FullBackupFileError['code'], 'standalone'>, I18nKey>
> = {
  'invalid-json': 'backup.error.invalidJson',
  unrelated: 'backup.error.unrelated',
  malformed: 'backup.error.malformed',
  'newer-version': 'backup.error.newerVersion',
};
const STANDALONE_KEYS = {
  bookmarks: 'backup.error.standalone.bookmarks',
  statGroupTemplates: 'backup.error.standalone.statGroupTemplates',
  saleRecords: 'backup.error.standalone.saleRecords',
} as const satisfies Record<string, I18nKey>;

const describeFileError = (error: FullBackupFileError) =>
  t(error.code === 'standalone' ? STANDALONE_KEYS[error.kind] : FILE_ERROR_KEYS[error.code]);

/** 設定頁「備份與還原」的流程：匯出、檢視檔案後匯入、恢復預設值；同一時間只跑一件 */
export function useFullBackup(version: PoeVersion) {
  const backup = createChromeFullBackup(version);
  const busy = shallowRef<BusyAction | null>(null);
  const counts = shallowRef<Partial<Record<FullBackupCategoryId, number>>>({});
  const inspection = shallowRef<FullBackupInspection | null>(null);
  const results = shallowRef<readonly FullBackupCategoryResult[] | null>(null);

  const toast = (message: string) => dispatchPoeEvent('poexd-toast', { message });
  const alertError = async (message: string) => {
    const dialog = (window as DialogWindow).poexdAlert;
    if (typeof dialog === 'function') await dialog(message, t('settings.category.backup.title'));
    else toast(message);
  };

  const run = async (action: BusyAction, task: () => Promise<void>) => {
    if (busy.value) return;
    busy.value = action;
    let failure: string | undefined;
    try {
      await task();
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    } finally {
      busy.value = null;
    }
    if (failure !== undefined) await alertError(t('backup.error.failed', { message: failure }));
  };

  const refreshCounts = async () => {
    counts.value = await backup.counts();
  };

  const exportSelected = (selected: readonly FullBackupCategoryId[]) =>
    run('export', async () => {
      const file = await backup.exportBackup(selected);
      downloadTextFile({ ...file, mimeType: 'application/json' });
      toast(t('backup.toast.exported'));
    });

  const inspectFile = async (file: File) => {
    let error: FullBackupFileError | undefined;
    await run('inspect', async () => {
      const outcome = backup.inspect(await file.text());
      if (!outcome.ok) {
        error = outcome.error;
        return;
      }
      results.value = null;
      inspection.value = outcome.value;
    });
    if (error) await alertError(describeFileError(error));
  };

  const importSelected = (selected: readonly FullBackupCategoryId[]) =>
    run('import', async () => {
      if (!inspection.value) return;
      results.value = await backup.importBackup(inspection.value, selected);
      void refreshCounts();
    });

  const closeImport = () => {
    if (busy.value === 'import') return;
    inspection.value = null;
    results.value = null;
  };

  const resetSettings = async () => {
    if (busy.value) return;
    const confirm = (window as DialogWindow).poexdConfirm;
    const confirmed = await confirm?.(t('backup.reset.confirm'), t('backup.reset.label'));
    if (!confirmed) return;
    await run('reset', async () => {
      const outcome = await resetSettingsToDefaults(await loadAllPreferences());
      if (!outcome.ok) throw new Error(outcome.error.message);
      toast(t('backup.toast.reset'));
    });
  };

  return {
    categoryIds: FULL_BACKUP_CATEGORY_IDS,
    busy: readonly(busy),
    isBusy: computed(() => busy.value !== null),
    counts: shallowReadonly(counts),
    inspection: shallowReadonly(inspection),
    results: shallowReadonly(results),
    refreshCounts,
    exportSelected,
    inspectFile,
    importSelected,
    closeImport,
    resetSettings,
  };
}
