/**
 * Data Update（遊戲資料更新，ADR-0022）：背景在兩次發版之間，取得 poexd-data 較新的發布，
 * 整批取代 Bundled Data。所有 I/O 都由外部注入，方便以假鏡像站與記憶體儲存測試。
 */
import { validateBatchContent } from './data-batch-validation';
import {
  DATA_UPDATE_INDEX_KEY,
  DATA_UPDATE_INDEX_VERSION,
  DATA_UPDATE_STATE_KEY,
  blobStorageKey,
  parseDataUpdateIndex,
  type ActiveBatch,
  type DataUpdateIndex,
} from './data-update-store';

const SUPPORTED_MANIFEST_VERSION = 1;
/** 這個版本看得懂的批次 schemaVersion；資料檔形狀改變時 poexd-data 會調高 */
const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [1];
/** 同一個遊戲版本兩次自動檢查的最短間隔 */
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export type DataUpdateBatchId = 'poe1/game' | 'poe2/game';
export const DATA_UPDATE_BATCHES: readonly DataUpdateBatchId[] = ['poe1/game', 'poe2/game'];

export interface DataUpdateStorage {
  get(keys: readonly string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: readonly string[]): Promise<void>;
}

export interface BundledBatchInfo {
  builtAt?: string;
}

export interface DataUpdateDeps {
  fetch(url: string): Promise<Response>;
  storage: DataUpdateStorage;
  now(): number;
  /** 鏡像站 origin，主要來源在前 */
  mirrors: readonly string[];
  extensionVersion: string;
  enabledBatches?: readonly DataUpdateBatchId[];
  /** Bundled Data 每個批次的建置時間（打包的 data-source.json） */
  readBundledBatches(): Promise<Partial<Record<string, BundledBatchInfo>>>;
}

export type BatchCheckOutcome =
  | { result: 'updated' }
  | { result: 'up-to-date' }
  | { result: 'skipped'; reason: 'needs-extension-update' | 'unsupported-schema' }
  | { result: 'failed'; reason: string };

export interface BatchStatus {
  batch: DataUpdateBatchId;
  source: 'bundled' | 'update';
  builtAt?: string;
  patch?: string;
  mirror?: string;
  /** 有較新的發布，但需要更新擴充才能使用 */
  needsExtensionUpdate?: true;
}

export interface DataUpdate {
  check(request: {
    gameVersion: 'poe1' | 'poe2';
    force?: boolean;
  }): Promise<Partial<Record<DataUpdateBatchId, BatchCheckOutcome>>>;
  status(): Promise<BatchStatus[]>;
  /** 刪除所有 Data Update，回到 Bundled Data（關閉功能或「還原內建資料」） */
  reset(): Promise<void>;
  /** 移除已被較新 Bundled Data 取代的 Data Update；擴充更新後立即呼叫 */
  prune(): Promise<void>;
}

interface ManifestFile {
  path: string;
  sha256: string;
  bytes: number;
}

interface ManifestBatch {
  builtAt: string;
  patch?: string;
  schemaVersion: number;
  files: ManifestFile[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

interface DataUpdateState {
  needsExtensionUpdate: Partial<Record<string, boolean>>;
  /** 每個遊戲版本上次檢查的時間（毫秒） */
  lastCheckAt: Partial<Record<string, number>>;
  /** 儲存區裡有哪些 blob，避免為了列出 key 而讀整個 chrome.storage.local */
  storedBlobs: string[];
}

function parseState(value: unknown): DataUpdateState {
  const record = isRecord(value) ? value : {};
  const needs = isRecord(record.needsExtensionUpdate) ? record.needsExtensionUpdate : {};
  const lastCheck = isRecord(record.lastCheckAt) ? record.lastCheckAt : {};
  return {
    needsExtensionUpdate: Object.fromEntries(
      Object.entries(needs).filter((entry): entry is [string, boolean] => entry[1] === true),
    ),
    lastCheckAt: Object.fromEntries(
      Object.entries(lastCheck).filter((entry): entry is [string, number] =>
        Number.isFinite(entry[1]),
      ),
    ),
    storedBlobs: Array.isArray(record.storedBlobs)
      ? record.storedBlobs.filter((hash): hash is string => typeof hash === 'string')
      : [],
  };
}

/** 比較 `1.15.0` 這類版本號；缺的段視為 0 */
function compareVersions(left: string, right: string): number {
  const parts = (version: string) =>
    version.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const a = parts(left);
  const b = parts(right);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** 每段英數開頭（排除 . 與 ..），只含英數、點、底線、連字號；與 sync-data.mjs 的檢查相同 */
const SAFE_PATH = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const SHA256 = /^[0-9a-f]{64}$/;
const MAX_FILE_BYTES = 32 * 1024 * 1024;

/** 檔案必須在批次自己的遊戲目錄底下、是 JSON，且 hash 與大小合理 */
function isValidFileEntry(batchId: DataUpdateBatchId, file: ManifestFile): boolean {
  const root = `${batchId.split('/')[0]}/`;
  return (
    SAFE_PATH.test(file.path) &&
    file.path.startsWith(root) &&
    file.path.endsWith('.json') &&
    SHA256.test(file.sha256) &&
    Number.isInteger(file.bytes) &&
    file.bytes > 0 &&
    file.bytes <= MAX_FILE_BYTES
  );
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function parseManifestBatches(raw: unknown): Map<string, ManifestBatch> {
  const batches = new Map<string, ManifestBatch>();
  if (!isRecord(raw) || !isRecord(raw.batches) || !isRecord(raw.files)) return batches;
  for (const [batchId, record] of Object.entries(raw.batches)) {
    if (!isRecord(record) || typeof record.builtAt !== 'string') continue;
    batches.set(batchId, {
      builtAt: record.builtAt,
      ...(typeof record.patch === 'string' ? { patch: record.patch } : {}),
      schemaVersion: Number.isInteger(record.schemaVersion) ? (record.schemaVersion as number) : 0,
      files: [],
    });
  }
  for (const [path, entry] of Object.entries(raw.files)) {
    if (!isRecord(entry) || typeof entry.batch !== 'string') continue;
    const batch = batches.get(entry.batch);
    if (!batch) continue;
    batch.files.push({ path, sha256: String(entry.sha256), bytes: Number(entry.bytes) });
  }
  return batches;
}

export function createDataUpdate(deps: DataUpdateDeps): DataUpdate {
  const enabled = deps.enabledBatches ?? DATA_UPDATE_BATCHES;

  async function readState(): Promise<DataUpdateState> {
    const stored = await deps.storage.get([DATA_UPDATE_STATE_KEY]);
    return parseState(stored[DATA_UPDATE_STATE_KEY]);
  }

  async function writeState(state: DataUpdateState): Promise<void> {
    await deps.storage.set({ [DATA_UPDATE_STATE_KEY]: state });
  }

  async function readIndex(): Promise<DataUpdateIndex> {
    const stored = await deps.storage.get([DATA_UPDATE_INDEX_KEY]);
    return parseDataUpdateIndex(stored[DATA_UPDATE_INDEX_KEY]);
  }

  /** 依序試每個鏡像站，回傳第一份可用的 manifest；HTML 驗證頁、錯誤頁或格式不符都換下一個 */
  async function loadManifest(): Promise<{ mirror: string; manifest: Record<string, unknown> }> {
    const failures: string[] = [];
    for (const mirror of deps.mirrors) {
      try {
        const response = await deps.fetch(`${mirror}/manifest.json`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const manifest = JSON.parse(await response.text()) as unknown;
        if (!isRecord(manifest) || manifest.manifestVersion !== SUPPORTED_MANIFEST_VERSION) {
          throw new Error('manifest 格式不符');
        }
        return { mirror, manifest };
      } catch (error) {
        failures.push(`${mirror}: ${errorMessage(error)}`);
      }
    }
    throw new Error(`沒有可用的鏡像站（${failures.join('; ')}）`);
  }

  async function fetchBlobFrom(mirror: string, file: ManifestFile): Promise<string> {
    const response = await deps.fetch(`${mirror}/blobs/${file.sha256}.json`);
    if (!response.ok) throw new Error(`${file.path}: HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== file.bytes) throw new Error(`${file.path}: 大小不符`);
    if ((await sha256Hex(bytes)) !== file.sha256) throw new Error(`${file.path}: sha256 不符`);
    return new TextDecoder().decode(bytes);
  }

  /** blob 內容定址，主要鏡像取不到時可以從其他鏡像取同一份 */
  async function fetchBlob(preferred: string, file: ManifestFile): Promise<string> {
    const order = [preferred, ...deps.mirrors.filter((mirror) => mirror !== preferred)];
    let lastError: unknown;
    for (const mirror of order) {
      try {
        return await fetchBlobFrom(mirror, file);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  /** 已存過的 blob 直接從儲存區讀，只下載內容變動的檔案 */
  async function collectTexts(
    mirror: string,
    files: readonly ManifestFile[],
    storedBlobs: ReadonlySet<string>,
  ): Promise<{ texts: Map<string, string>; downloaded: ManifestFile[] }> {
    const reusable = files.filter((file) => storedBlobs.has(file.sha256));
    const stored = await deps.storage.get(reusable.map((file) => blobStorageKey(file.sha256)));
    const texts = new Map<string, string>();
    const downloaded: ManifestFile[] = [];
    for (const file of files) {
      const cached = stored[blobStorageKey(file.sha256)];
      if (typeof cached === 'string') {
        texts.set(file.path, cached);
      } else {
        texts.set(file.path, await fetchBlob(mirror, file));
        downloaded.push(file);
      }
    }
    return { texts, downloaded };
  }

  /** 下載、檢查並啟用一個批次；回傳結果與這次新寫入的 blob */
  async function updateBatch(
    mirror: string,
    batchId: DataUpdateBatchId,
    batch: ManifestBatch,
    storedBlobs: ReadonlySet<string>,
  ): Promise<{ outcome: BatchCheckOutcome; written: string[] }> {
    const invalid = batch.files.filter((file) => !isValidFileEntry(batchId, file));
    if (invalid.length > 0) {
      const paths = invalid.map((file) => file.path).join(', ');
      return { outcome: { result: 'failed', reason: `檔案項目不合法：${paths}` }, written: [] };
    }
    const { texts, downloaded } = await collectTexts(mirror, batch.files, storedBlobs);
    const parsed = Object.fromEntries(
      [...texts].map(([path, text]) => [path, JSON.parse(text) as unknown]),
    );
    const errors = validateBatchContent(batchId, parsed);
    if (errors.length > 0) {
      return { outcome: { result: 'failed', reason: errors.join('; ') }, written: [] };
    }

    const blobs = Object.fromEntries(
      downloaded.map((file) => [blobStorageKey(file.sha256), texts.get(file.path)]),
    );
    if (downloaded.length > 0) await deps.storage.set(blobs);

    const index = await readIndex();
    const active: ActiveBatch = {
      builtAt: batch.builtAt,
      ...(batch.patch ? { patch: batch.patch } : {}),
      schemaVersion: batch.schemaVersion,
      mirror,
      files: Object.fromEntries(batch.files.map((file) => [file.path, file.sha256])),
    };
    const next: DataUpdateIndex = {
      version: DATA_UPDATE_INDEX_VERSION,
      batches: { ...index.batches, [batchId]: active },
    };
    await deps.storage.set({ [DATA_UPDATE_INDEX_KEY]: next });
    return { outcome: { result: 'updated' }, written: downloaded.map((file) => file.sha256) };
  }

  /**
   * 移除不再被引用的 blob。保留上一代 index 引用的檔案：已開啟的頁面可能還拿著舊 index，
   * 讀到一半被刪會讓同一頁混用兩次發布。
   */
  async function collectGarbage(
    previous: DataUpdateIndex,
    storedBlobs: ReadonlySet<string>,
  ): Promise<string[]> {
    const current = await readIndex();
    const keep = new Set(
      [current, previous].flatMap((index) =>
        Object.values(index.batches).flatMap((batch) => Object.values(batch.files)),
      ),
    );
    const unused = [...storedBlobs].filter((hash) => !keep.has(hash));
    if (unused.length > 0) await deps.storage.remove(unused.map(blobStorageKey));
    return [...storedBlobs].filter((hash) => keep.has(hash));
  }

  /** 擴充更新帶來較新的 Bundled Data 後，比它舊的 Data Update 不再使用 */
  async function pruneSuperseded(): Promise<DataUpdateIndex> {
    const [index, bundled] = await Promise.all([readIndex(), deps.readBundledBatches()]);
    const superseded = Object.entries(index.batches).filter(([batchId, batch]) => {
      const bundledBuiltAt = bundled[batchId]?.builtAt;
      return (
        bundledBuiltAt !== undefined && Date.parse(bundledBuiltAt) >= Date.parse(batch.builtAt)
      );
    });
    if (superseded.length === 0) return index;
    const dropped = new Set(superseded.map(([batchId]) => batchId));
    const next: DataUpdateIndex = {
      version: DATA_UPDATE_INDEX_VERSION,
      batches: Object.fromEntries(
        Object.entries(index.batches).filter(([batchId]) => !dropped.has(batchId)),
      ),
    };
    await deps.storage.set({ [DATA_UPDATE_INDEX_KEY]: next });
    return next;
  }

  async function failAll(
    targets: readonly DataUpdateBatchId[],
    error: unknown,
  ): Promise<Partial<Record<DataUpdateBatchId, BatchCheckOutcome>>> {
    return Object.fromEntries(
      targets.map((batchId) => [batchId, { result: 'failed', reason: errorMessage(error) }]),
    );
  }

  /** 檢查、重設依序執行：Service Worker 啟動與開啟市集頁可能同時觸發 */
  let queue: Promise<unknown> = Promise.resolve();
  function serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  async function runCheck({
    gameVersion,
    force = false,
  }: {
    gameVersion: 'poe1' | 'poe2';
    force?: boolean;
  }): Promise<Partial<Record<DataUpdateBatchId, BatchCheckOutcome>>> {
    const targets = enabled.filter((batchId) => batchId.startsWith(`${gameVersion}/`));
    const state = await readState();
    const lastCheck = state.lastCheckAt[gameVersion];
    if (!force && lastCheck !== undefined && deps.now() - lastCheck < CHECK_INTERVAL_MS) {
      return {};
    }
    await writeState({
      ...state,
      lastCheckAt: { ...state.lastCheckAt, [gameVersion]: deps.now() },
    });

    const outcomes: Partial<Record<DataUpdateBatchId, BatchCheckOutcome>> = {};
    let loaded: Awaited<ReturnType<typeof loadManifest>>;
    try {
      loaded = await loadManifest();
    } catch (error) {
      return failAll(targets, error);
    }
    const { mirror, manifest } = loaded;
    const batches = parseManifestBatches(manifest);
    const tooOld =
      typeof manifest.minExtensionVersion === 'string' &&
      compareVersions(deps.extensionVersion, manifest.minExtensionVersion) < 0;
    const [index, bundled] = await Promise.all([pruneSuperseded(), deps.readBundledBatches()]);
    const needsUpdate = { ...state.needsExtensionUpdate };
    let storedBlobs: ReadonlySet<string> = new Set(state.storedBlobs);
    for (const batchId of targets) {
      const batch = batches.get(batchId);
      if (!batch) continue;
      needsUpdate[batchId] = false;
      if (tooOld || !SUPPORTED_SCHEMA_VERSIONS.includes(batch.schemaVersion)) {
        needsUpdate[batchId] = true;
        outcomes[batchId] = {
          result: 'skipped',
          reason: tooOld ? 'needs-extension-update' : 'unsupported-schema',
        };
        continue;
      }
      const current = index.batches[batchId]?.builtAt ?? bundled[batchId]?.builtAt;
      if (current && Date.parse(batch.builtAt) <= Date.parse(current)) {
        outcomes[batchId] = { result: 'up-to-date' };
        continue;
      }
      try {
        const { outcome, written } = await updateBatch(mirror, batchId, batch, storedBlobs);
        outcomes[batchId] = outcome;
        storedBlobs = new Set([...storedBlobs, ...written]);
      } catch (error) {
        outcomes[batchId] = { result: 'failed', reason: errorMessage(error) };
      }
    }
    const kept = await collectGarbage(index, storedBlobs);
    const latest = await readState();
    await writeState({ ...latest, needsExtensionUpdate: needsUpdate, storedBlobs: kept });
    return outcomes;
  }

  return {
    check: (request) => serialized(() => runCheck(request)),

    prune: () =>
      serialized(async () => {
        await pruneSuperseded();
      }),

    reset: () =>
      serialized(async () => {
        const state = await readState();
        await deps.storage.remove([
          DATA_UPDATE_INDEX_KEY,
          DATA_UPDATE_STATE_KEY,
          ...state.storedBlobs.map(blobStorageKey),
        ]);
      }),

    status: () => serialized(() => readStatus()),
  };

  async function readStatus(): Promise<BatchStatus[]> {
    const [index, bundled, state] = await Promise.all([
      pruneSuperseded(),
      deps.readBundledBatches(),
      readState(),
    ]);
    return enabled.map((batchId): BatchStatus => {
      const needsExtensionUpdate = state.needsExtensionUpdate[batchId]
        ? { needsExtensionUpdate: true as const }
        : {};
      const active = index.batches[batchId];
      if (active) {
        return {
          batch: batchId,
          source: 'update',
          builtAt: active.builtAt,
          ...(active.patch ? { patch: active.patch } : {}),
          mirror: active.mirror,
          ...needsExtensionUpdate,
        };
      }
      const builtAt = bundled[batchId]?.builtAt;
      return {
        batch: batchId,
        source: 'bundled',
        ...(builtAt ? { builtAt } : {}),
        ...needsExtensionUpdate,
      };
    });
  }
}
