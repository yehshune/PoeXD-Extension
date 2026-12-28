/** 完整備份檔的外層格式，以及辨認使用者選了哪一種檔案 */
import { isTftBookmarkExport } from '../bookmark-transfer-tft';
import { isRecord } from '../is-record';
import { MARKET_ANALYTICS_BACKUP_FORMAT } from '../market-analytics/ledger-backup';
import { SETTINGS_EXPORT_FORMAT } from '../settings-transfer';
import { STAT_GROUP_TEMPLATE_TRANSFER_FORMAT } from '../stat-group-template-store';
import { settingsSectionFromPreferences } from './settings-category';
import type { FullBackupCategoryId } from './types';

export const FULL_BACKUP_FORMAT = 'poexd-full-backup';
export const FULL_BACKUP_SCHEMA_VERSION = 1;
const NEWEST_SETTINGS_SCHEMA_VERSION = 2;

export type FullBackupSections = Partial<Record<FullBackupCategoryId, unknown>>;

/** 其他分頁各自匯出的檔案：認得，但要回到原本的位置匯入 */
export type StandaloneFileKind = 'bookmarks' | 'statGroupTemplates' | 'saleRecords';

export type FullBackupFileError =
  | { readonly code: 'invalid-json' | 'unrelated' | 'malformed' | 'newer-version' }
  | { readonly code: 'standalone'; readonly kind: StandaloneFileKind };

export type FullBackupFile =
  | { readonly ok: true; readonly exportedAt?: string; readonly sections: FullBackupSections }
  | { readonly ok: false; readonly error: FullBackupFileError };

const fail = (error: FullBackupFileError): FullBackupFile => ({ ok: false, error });

export function serializeFullBackup(sections: FullBackupSections, now: Date) {
  const exportedAt = now.toISOString();
  return {
    filename: `poexd_backup_${exportedAt.split('T')[0]}.json`,
    content: JSON.stringify({
      format: FULL_BACKUP_FORMAT,
      schemaVersion: FULL_BACKUP_SCHEMA_VERSION,
      exportedAt,
      sections,
    }),
  };
}

function standaloneKind(value: Record<string, unknown>): StandaloneFileKind | undefined {
  if (value.kind === 'poexd-bookmarks' || isTftBookmarkExport(value)) return 'bookmarks';
  if (value.format === STAT_GROUP_TEMPLATE_TRANSFER_FORMAT) return 'statGroupTemplates';
  if (value.format === MARKET_ANALYTICS_BACKUP_FORMAT) return 'saleRecords';
  return undefined;
}

const isNewer = (version: unknown, supported: number) =>
  typeof version === 'number' && version > supported;

export function parseFullBackupFile(text: string): FullBackupFile {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return fail({ code: 'invalid-json' });
  }
  if (!isRecord(value)) return fail({ code: 'unrelated' });
  const exportedAt =
    typeof value.exportedAt === 'string' && !Number.isNaN(Date.parse(value.exportedAt))
      ? { exportedAt: value.exportedAt }
      : {};

  if (value.format === SETTINGS_EXPORT_FORMAT) {
    if (isNewer(value.schemaVersion, NEWEST_SETTINGS_SCHEMA_VERSION)) {
      return fail({ code: 'newer-version' });
    }
    return {
      ok: true,
      ...exportedAt,
      sections: { settings: settingsSectionFromPreferences(value) },
    };
  }
  if (value.format !== FULL_BACKUP_FORMAT) {
    const kind = standaloneKind(value);
    return fail(kind ? { code: 'standalone', kind } : { code: 'unrelated' });
  }
  if (isNewer(value.schemaVersion, FULL_BACKUP_SCHEMA_VERSION)) {
    return fail({ code: 'newer-version' });
  }
  if (value.schemaVersion !== FULL_BACKUP_SCHEMA_VERSION || !isRecord(value.sections)) {
    return fail({ code: 'malformed' });
  }
  return { ok: true, ...exportedAt, sections: value.sections as FullBackupSections };
}
