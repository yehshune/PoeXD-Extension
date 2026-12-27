import { fetchCurrencyRates } from '@/entrypoints/content/logic/result-enhancement-host-port';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import { isSimilarBatchActive, subscribeSimilarBatchActive } from '@/utils/similar-search-ids';
import { createVersionedStorageKeys } from '@/utils/storage-contracts';
import { getTradeLeague, type PoeVersion } from '@/utils/trade-context';
import { loadTradeDictionaries } from '@/utils/trade-stat-dictionary';
import type {
  ResultBoardPort,
  ResultBoardPrefKey,
  ResultBoardSourcesHost,
  ResultBoardWorkspaceHost,
} from './host';

export interface ChromeResultBoardWorkspaceHostOptions {
  /** 測試或宿主可替換匯率與字典來源 */
  loadRates?: ResultBoardSourcesHost['loadRates'];
  loadDictionaries?: ResultBoardSourcesHost['loadDictionaries'];
}

function storageLocal() {
  return typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
}

/** 正式環境 adapter：本頁的 `ResultBoardRuntime`、`chrome.storage.local`、剪貼簿與頁面事件。 */
export function createChromeResultBoardWorkspaceHost(
  board: ResultBoardPort,
  version: PoeVersion,
  options: ChromeResultBoardWorkspaceHostOptions = {},
): ResultBoardWorkspaceHost {
  const keys = createVersionedStorageKeys(version);
  const storageKeys: Record<ResultBoardPrefKey, string> = {
    loadPreset: keys.resultBoardLoadPreset,
    buyQuantity: keys.resultBoardBuyQuantity,
  };
  const prefKeys = Object.keys(storageKeys) as ResultBoardPrefKey[];

  return {
    board,
    storage: {
      async loadPrefs() {
        const storage = storageLocal();
        if (!storage?.get) return {};
        const data: Record<string, unknown> = await storage.get(Object.values(storageKeys));
        const prefs: Partial<Record<ResultBoardPrefKey, unknown>> = {};
        for (const key of prefKeys) {
          if (data?.[storageKeys[key]] !== undefined) prefs[key] = data[storageKeys[key]];
        }
        return prefs;
      },
      savePref(key, value) {
        const storage = storageLocal();
        if (!storage?.set) return;
        void storage.set({ [storageKeys[key]]: value }).catch(() => {});
      },
    },
    feedback: {
      toast(message, tone, params) {
        dispatchPoeEvent('poexd-toast', { message: t(message, params), tone });
      },
      writeClipboard: (text) => navigator.clipboard.writeText(text),
    },
    sources: {
      loadRates: options.loadRates ?? fetchCurrencyRates,
      loadDictionaries: options.loadDictionaries ?? loadTradeDictionaries,
      readUrlLeague: () => getTradeLeague(),
    },
    similar: {
      isBatchActive: isSimilarBatchActive,
      subscribeBatchActive: subscribeSimilarBatchActive,
    },
  };
}
