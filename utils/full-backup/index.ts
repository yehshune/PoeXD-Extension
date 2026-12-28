/**
 * Full Backup（完整備份）：把設定與使用者資料搬到另一台電腦或瀏覽器。見 GLOSSARY.md、ADR-0030。
 *
 * 匯出選定的類別、檢視檔案內容（不寫入）、匯入選定的類別。各類別怎麼讀、怎麼合併由
 * `FullBackupCategory` 各自負責，並一律經過該資料原本的擁有者。
 */
import type { BookmarkClient } from '../bookmark-messaging';
import { isRecord } from '../is-record';
import type { PinnedItemClient } from '../pinned-item-client';
import { decodePobBuildCode } from '../pob-build-code';
import type { PobBuildStore } from '../pob-build-store';
import { planHistoryMerge } from '../search-record-history';
import type { StatGroupTemplateStore } from '../stat-group-template-store';
import type { PoeVersion } from '../trade-context';
import { createBookmarksCategory } from './bookmarks-category';
import {
  parseFullBackupFile,
  serializeFullBackup,
  type FullBackupFileError,
  type FullBackupSections,
} from './file';
import { createSaleRecordsCategory } from './sale-records-category';
import { createSettingsCategory, type SettingsCategoryDeps } from './settings-category';
import { createTemplatesCategory } from './templates-category';
import {
  FULL_BACKUP_CATEGORY_IDS,
  type FullBackupCategory,
  type FullBackupCategoryId,
  type FullBackupCounts,
} from './types';
import { createListCategory } from './versioned-category';

export { FULL_BACKUP_CATEGORY_IDS } from './types';
export type { FullBackupCategoryId, FullBackupCounts } from './types';
export type { FullBackupFileError, StandaloneFileKind } from './file';

export interface FullBackupDeps extends SettingsCategoryDeps {
  bookmarks(version: PoeVersion): BookmarkClient;
  statGroupTemplates(version: PoeVersion): StatGroupTemplateStore;
  pinnedItems(version: PoeVersion): PinnedItemClient;
  pobBuilds(version: PoeVersion): PobBuildStore;
  now?(): number;
}

export interface FullBackupInspection {
  readonly exportedAt?: string;
  readonly categories: readonly { readonly id: FullBackupCategoryId; readonly count?: number }[];
  /** 尚未驗證各項目的檔案內容，只給 `importBackup` 使用 */
  readonly sections: FullBackupSections;
}

export type FullBackupInspectOutcome =
  | { readonly ok: true; readonly value: FullBackupInspection }
  | { readonly ok: false; readonly error: FullBackupFileError };

export interface FullBackupCategoryResult extends FullBackupCounts {
  readonly id: FullBackupCategoryId;
  /** 這個類別中途失敗的原因；其餘欄位是失敗前已完成的筆數 */
  readonly error?: string;
}

export interface FullBackup {
  /** 本機各類別的筆數；讀不到或沒有筆數概念的類別不列出 */
  counts(): Promise<Partial<Record<FullBackupCategoryId, number>>>;
  /** 任何一個選定的類別讀不到就整份失敗，不產生不完整的檔案 */
  exportBackup(
    selected: readonly FullBackupCategoryId[],
  ): Promise<{ filename: string; content: string }>;
  inspect(text: string): FullBackupInspectOutcome;
  /** 依固定順序逐類匯入；一類失敗不影響其他類別 */
  importBackup(
    inspection: FullBackupInspection,
    selected: readonly FullBackupCategoryId[],
  ): Promise<FullBackupCategoryResult[]>;
}

const NO_COUNTS: FullBackupCounts = {
  added: 0,
  duplicate: 0,
  overflow: 0,
  invalid: 0,
  legacy: 0,
};

const addCounts = (a: FullBackupCounts, b: Partial<FullBackupCounts>): FullBackupCounts => ({
  added: a.added + (b.added ?? 0),
  duplicate: a.duplicate + (b.duplicate ?? 0),
  overflow: a.overflow + (b.overflow ?? 0),
  invalid: a.invalid + (b.invalid ?? 0),
  legacy: a.legacy + (b.legacy ?? 0),
});

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** 解不開的代碼不會出現在購物清單，卻會佔掉名額，所以和手動匯入一樣先解碼 */
async function hasReadablePobCode(build: unknown): Promise<boolean> {
  if (!isRecord(build) || typeof build.code !== 'string') return false;
  try {
    return (await decodePobBuildCode(build.code)).includes('<PathOfBuilding');
  } catch {
    return false;
  }
}

function createCategories(deps: FullBackupDeps, now: () => number): FullBackupCategory[] {
  const { searchRecords } = deps;
  const readHistory = async (gameVersion: PoeVersion) => {
    const outcome = await searchRecords.read({ type: 'get-history-view', gameVersion });
    if (!outcome.ok) throw new Error(outcome.error.message);
    return outcome.value;
  };
  return [
    createSettingsCategory(deps),
    createBookmarksCategory(deps.bookmarks),
    createTemplatesCategory(deps.statGroupTemplates),
    createListCategory({
      id: 'history',
      read: readHistory,
      async merge(gameVersion, entries, report) {
        const { counts } = planHistoryMerge(await readHistory(gameVersion), entries, gameVersion);
        const outcome = await searchRecords.execute({
          type: 'merge-history-entries',
          gameVersion,
          entries,
        });
        if (!outcome.ok) throw new Error(outcome.error.message);
        report(counts);
      },
    }),
    createListCategory({
      id: 'pinnedItems',
      read: (version) => deps.pinnedItems(version).list(),
      async merge(version, snapshots, report) {
        const outcome = await deps.pinnedItems(version).merge(snapshots);
        if (!outcome.ok) throw new Error(outcome.error.message);
        report(outcome.merged ?? {});
      },
    }),
    createListCategory({
      id: 'pobBuilds',
      read: (version) => deps.pobBuilds(version).list(),
      async merge(version, builds, report) {
        const readable = await Promise.all(
          builds.map(async (build) => ((await hasReadablePobCode(build)) ? build : undefined)),
        );
        report(await deps.pobBuilds(version).merge(readable));
      },
    }),
    createSaleRecordsCategory(deps.callMarketAnalytics, now),
  ];
}

export function createFullBackup(deps: FullBackupDeps): FullBackup {
  const now = deps.now ?? Date.now;
  const categories = createCategories(deps, now);
  const inOrder = (ids: Iterable<string>) => {
    const wanted = new Set(ids);
    return categories.filter((category) => wanted.has(category.id));
  };

  return {
    async counts() {
      const entries = await Promise.all(
        categories.map(async (category) => {
          const count = await category.count().catch(() => undefined);
          return count === undefined ? [] : [[category.id, count] as const];
        }),
      );
      return Object.fromEntries(entries.flat());
    },

    async exportBackup(selected) {
      const sections: FullBackupSections = {};
      for (const category of inOrder(selected)) sections[category.id] = await category.read();
      return serializeFullBackup(sections, new Date(now()));
    },

    inspect(text) {
      const file = parseFullBackupFile(text);
      if (!file.ok) return file;
      const present = inOrder(
        FULL_BACKUP_CATEGORY_IDS.filter((id) => file.sections[id] !== undefined),
      );
      const inspected = present.map((category) => ({
        id: category.id,
        summary: category.inspect(file.sections[category.id]),
      }));
      if (inspected.length === 0 || inspected.some(({ summary }) => !summary)) {
        return { ok: false, error: { code: 'malformed' } };
      }
      return {
        ok: true,
        value: {
          ...(file.exportedAt ? { exportedAt: file.exportedAt } : {}),
          categories: inspected.map(({ id, summary }) => ({ id, ...summary })),
          sections: file.sections,
        },
      };
    },

    async importBackup(inspection, selected) {
      const available = new Set(inspection.categories.map(({ id }) => id));
      const results: FullBackupCategoryResult[] = [];
      for (const category of inOrder(selected.filter((id) => available.has(id)))) {
        let counts = NO_COUNTS;
        try {
          await category.merge(inspection.sections[category.id], (part) => {
            counts = addCounts(counts, part);
          });
          results.push({ id: category.id, ...counts });
        } catch (error) {
          results.push({ id: category.id, ...counts, error: messageOf(error) });
        }
      }
      return results;
    },
  };
}
