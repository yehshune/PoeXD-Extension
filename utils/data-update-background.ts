/**
 * Data Update 的背景接線（ADR-0022）：把 Data Update 模組接上 chrome.storage、fetch、
 * 打包的 data-source.json 與擴充訊息。檢查只在 Service Worker 啟動或開啟市集頁時觸發，
 * 沒有定時器；`enableDataUpdate` 關閉時不發任何請求，並刪除已下載的資料。
 */
import { extensionMessaging } from './extension-protocol';
import {
  createDataUpdate,
  type BatchStatus,
  type BundledBatchInfo,
  type DataUpdate,
  type DataUpdateStorage,
} from './data-update';
import type { PoeVersion } from './trade-context';

/** 主要來源在前；兩邊的檔案結構相同 */
export const DATA_UPDATE_MIRRORS = Object.freeze([
  'https://poexd-data.poexd.workers.dev',
  'https://yehshune.github.io/poexd-data-dist',
]);

const ENABLE_KEY = 'enableDataUpdate';
const GAME_VERSIONS_KEY = 'dataUpdate:gameVersions';
const POE_VERSIONS: readonly PoeVersion[] = ['poe1', 'poe2'];

export interface DataUpdateStatusReport {
  enabled: boolean;
  batches: BatchStatus[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 打包的 data-source.json 記錄每個批次的建置時間（`pnpm data:sync` 寫入） */
async function readBundledBatches(): Promise<Partial<Record<string, BundledBatchInfo>>> {
  try {
    const response = await fetch(chrome.runtime.getURL('/json/data-source.json'));
    const source = (await response.json()) as unknown;
    if (!isRecord(source)) return {};
    const fallback = typeof source.generatedAt === 'string' ? source.generatedAt : undefined;
    const batches = isRecord(source.batches) ? source.batches : {};
    return Object.fromEntries(
      ['poe1/game', 'poe2/game'].map((batchId) => {
        const record = batches[batchId];
        const builtAt =
          isRecord(record) && typeof record.builtAt === 'string' ? record.builtAt : fallback;
        return [batchId, builtAt ? { builtAt } : {}];
      }),
    );
  } catch {
    return {};
  }
}

function chromeStorage(): DataUpdateStorage {
  return {
    get: (keys) => chrome.storage.local.get([...keys]),
    set: (items) => chrome.storage.local.set(items),
    remove: (keys) => chrome.storage.local.remove([...keys]),
  };
}

export function createChromeDataUpdate(): DataUpdate {
  return createDataUpdate({
    fetch: (url) => fetch(url, { credentials: 'omit', cache: 'no-cache' }),
    storage: chromeStorage(),
    now: () => Date.now(),
    mirrors: DATA_UPDATE_MIRRORS,
    extensionVersion: chrome.runtime.getManifest().version,
    readBundledBatches,
  });
}

async function isEnabled(): Promise<boolean> {
  const stored = await chrome.storage.local.get([ENABLE_KEY]);
  return stored[ENABLE_KEY] !== false;
}

async function readGameVersions(): Promise<PoeVersion[]> {
  const stored = await chrome.storage.local.get([GAME_VERSIONS_KEY]);
  const value = stored[GAME_VERSIONS_KEY];
  return Array.isArray(value) ? POE_VERSIONS.filter((version) => value.includes(version)) : [];
}

async function rememberGameVersion(version: PoeVersion): Promise<void> {
  const known = await readGameVersions();
  if (!known.includes(version)) {
    await chrome.storage.local.set({ [GAME_VERSIONS_KEY]: [...known, version] });
  }
}

export function registerDataUpdateBackgroundHandlers(
  dataUpdate: DataUpdate = createChromeDataUpdate(),
): DataUpdate {
  const report = async (): Promise<DataUpdateStatusReport> => ({
    enabled: await isEnabled(),
    batches: await dataUpdate.status(),
  });
  const resetAll = async () => {
    await dataUpdate.reset();
    await chrome.storage.local.remove([GAME_VERSIONS_KEY]);
  };
  const checkKnownVersions = async (force: boolean) => {
    if (!(await isEnabled())) return;
    for (const gameVersion of await readGameVersions()) {
      await dataUpdate.check({ gameVersion, force });
    }
  };
  const logFailure = (error: unknown) => console.warn('[DataUpdate] 檢查失敗:', error);

  extensionMessaging.onMessage('dataUpdate:tradePageOpened', ({ data }) => {
    const gameVersion = data?.gameVersion;
    if (!gameVersion || !POE_VERSIONS.includes(gameVersion)) return;
    void (async () => {
      if (!(await isEnabled())) return;
      await rememberGameVersion(gameVersion);
      await dataUpdate.check({ gameVersion });
    })().catch(logFailure);
  });
  extensionMessaging.onMessage('dataUpdate:status', () => report());
  extensionMessaging.onMessage('dataUpdate:checkNow', async () => {
    await checkKnownVersions(true);
    return report();
  });
  extensionMessaging.onMessage('dataUpdate:reset', async () => {
    await resetAll();
    return report();
  });

  chrome.storage.onChanged.addListener(
    (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === 'local' && changes[ENABLE_KEY]?.newValue === false) {
        void resetAll().catch(logFailure);
      }
    },
  );

  // Service Worker 啟動：先移除被新版 Bundled Data 取代的資料，再檢查開過的遊戲版本
  void dataUpdate
    .prune()
    .then(() => checkKnownVersions(false))
    .catch(logFailure);
  return dataUpdate;
}
