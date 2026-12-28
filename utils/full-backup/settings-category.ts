import { isRecord } from '../is-record';
import { DEFAULT_UI_RUNE_SELECTION } from '../poe2-item-normalizer';
import type { SalePollingSettings } from '../market-analytics/sale-ledger-coordinator';
import {
  parsePersistedRuneSelection,
  serializeRuneSelection,
  type PersistedRuneSelection,
} from '../poe2-normalizer/preset-storage';
import type { PreferencesModule } from '../preferences';
import type { SearchRecordClient } from '../search-record-messaging';
import {
  applyParsedSettingsImport,
  createSettingsExport,
  parseSettingsImport,
} from '../settings-transfer';
import type { PoeVersion } from '../trade-context';
import type { MarketAnalyticsCaller } from './sale-records-category';
import { BACKUP_GAME_VERSIONS, runAllThenThrow, type FullBackupCategory } from './types';

export interface SettingsCategoryDeps {
  /** 舊版設定檔（只有單一版本）套用到這個遊戲版本 */
  readonly currentVersion: PoeVersion;
  loadPreferences(): Promise<Readonly<Record<PoeVersion, PreferencesModule>>>;
  readonly runeOverride: {
    read(): Promise<PersistedRuneSelection | null>;
    apply(selection: PersistedRuneSelection): Promise<void>;
  };
  readonly searchRecords: SearchRecordClient;
  readonly callMarketAnalytics: MarketAnalyticsCaller;
}

/** 只含偏好設定的內容（舊設定檔走這個形狀進入匯入流程） */
export const settingsSectionFromPreferences = (preferences: unknown) => ({ preferences });

/** 設定：偏好設定，加上符文試算選擇、市集統計同步設定與是否記錄歷史 */
export function createSettingsCategory(deps: SettingsCategoryDeps): FullBackupCategory {
  const readHistoryEnabled = async (gameVersion: PoeVersion) => {
    const outcome = await deps.searchRecords.read({ type: 'get-history-enabled', gameVersion });
    if (!outcome.ok) throw new Error(outcome.error.message);
    return outcome.value;
  };

  return {
    id: 'settings',
    count: async () => undefined,
    async read() {
      const modules = await deps.loadPreferences();
      return {
        preferences: createSettingsExport(
          { poe1: modules.poe1.read(), poe2: modules.poe2.read() },
          deps.currentVersion,
        ),
        runeOverride: await deps.runeOverride.read(),
        marketAnalyticsSync: await deps.callMarketAnalytics('getSettings'),
        historyEnabled: {
          poe1: await readHistoryEnabled('poe1'),
          poe2: await readHistoryEnabled('poe2'),
        },
      };
    },
    inspect: (section) =>
      isRecord(section) && parseSettingsImport(section.preferences).ok ? {} : undefined,
    async merge(section, report) {
      const raw = section as Record<string, unknown>;

      const mergePreferences = async () => {
        const parsed = parseSettingsImport(raw.preferences);
        if (!parsed.ok) throw new Error(parsed.error);
        report({ invalid: parsed.unknown.length });
        await applyParsedSettingsImport(
          await deps.loadPreferences(),
          parsed.data,
          deps.currentVersion,
          ({ applied, rejected }) => report({ added: applied.length, invalid: rejected.length }),
        );
      };

      const mergeRuneOverride = async () => {
        if (raw.runeOverride === undefined) return;
        // null 代表匯出的那一端沒有調整過，也就是預設選擇
        const selection =
          raw.runeOverride === null
            ? serializeRuneSelection(DEFAULT_UI_RUNE_SELECTION)
            : parsePersistedRuneSelection(raw.runeOverride);
        if (!selection) return report({ invalid: 1 });
        await deps.runeOverride.apply(selection);
        report({ added: 1 });
      };

      const mergeSync = async () => {
        if (raw.marketAnalyticsSync === undefined) return;
        const { marketAnalyticsSync: sync } = raw;
        if (!isRecord(sync) || typeof sync.enabled !== 'boolean') return report({ invalid: 1 });
        await deps.callMarketAnalytics('setSettings', sync as unknown as SalePollingSettings);
        report({ added: 1 });
      };

      const mergeHistoryEnabled = async () => {
        if (raw.historyEnabled === undefined) return;
        const flags = isRecord(raw.historyEnabled) ? raw.historyEnabled : {};
        for (const gameVersion of BACKUP_GAME_VERSIONS) {
          const enabled = flags[gameVersion];
          if (typeof enabled !== 'boolean') {
            report({ invalid: 1 });
            continue;
          }
          const outcome = await deps.searchRecords.execute({
            type: 'set-history-enabled',
            gameVersion,
            enabled,
          });
          if (!outcome.ok) throw new Error(outcome.error.message);
          report({ added: 1 });
        }
      };

      await runAllThenThrow([mergePreferences, mergeRuneOverride, mergeSync, mergeHistoryEnabled]);
    },
  };
}
