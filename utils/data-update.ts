/**
 * Data Update（遊戲資料更新，ADR-0022）：背景在兩次發版之間，取得 poexd-data 較新的發布，
 * 整批取代 Bundled Data。所有 I/O 都由外部注入，方便以假鏡像站與記憶體儲存測試。
 */
import { validateBatchContent } from './data-batch-validation';
import {
  DATA_UPDATE_INDEX_KEY,
  DATA_UPDATE_INDEX_VERSION,
  DATA_UPDATE_STATE_KEY,
  SHA256,
  blobStorageKey,
  isRecord,
  parseDataUpdateIndex,
  type ActiveBatch,
  type DataUpdateIndex,
} from './data-update-store';
import type { PoeVersion } from './trade-context';

const SUPPORTED_MANIFEST_VERSION = 1;
/** 這個版本看得懂的批次 schemaVersion；資料檔形狀改變時 poexd-data 會調高 */
const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [1];
/** 同一個遊戲版本兩次自動檢查的最短間隔 */
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/**
 * 換下來的檔案保留多久才刪除。已開啟的頁面拿著舊 index 的快照，檔案被刪掉後只能改讀 Bundled Data，
 * 同一頁就會混用兩次發布；保留一段時間讓這些頁面在重新整理前都讀得到。
 */
export const RETIRED_BLOB_GRACE_MS = 24 * 60 * 60 * 1000;

export type DataUpdateBatchId = 'poe1/game' | 'poe2/game';
export const DATA_UPDATE_BATCHES: readonly DataUpdateBatchId[] = ['poe1/game', 'poe2/game'];

export interface DataUpdateStorage {
  get(keys: readonly string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: readonly string[]): Promise<void>;
}

/** 一個批次是哪次發布：先比 patch，patch 相同或缺少時比建置時間 */
export interface BatchVersion {
  builtAt: string;
  patch?: string;
}

export type BundledBatchInfo = Partial<BatchVersion>;

export interface DataUpdateDeps {
  fetch(url: string): Promise<Response>;
  storage: DataUpdateStorage;
  now(): number;
  /** 鏡像站 origin，主要來源在前 */
  mirrors: readonly string[];
  extensionVersion: string;
  enabledBatches?: readonly DataUpdateBatchId[];
  /** Bundled Data 每個批次的建置時間與 patch（打包的 data-source.json） */
  readBundledBatches(): Promise<Partial<Record<string, BundledBatchInfo>>>;
  /** 使用者是否開啟 Data Update；在佇列裡才判斷，關閉後排隊中的檢查不會再下載 */
  isEnabled?(): Promise<boolean>;
}

export type BatchCheckOutcome =
  | { result: 'updated' }
  | { result: 'up-to-date' }
  | { result: 'skipped'; reason: 'needs-extension-update' | 'unsupported-schema' }
  | { result: 'failed'; reason: string };

export type CheckOutcomes = Partial<Record<DataUpdateBatchId, BatchCheckOutcome>>;

export interface BatchStatus extends Partial<BatchVersion> {
  batch: DataUpdateBatchId;
  source: 'bundled' | 'update';
  mirror?: string;
  /** 有較新的發布，但需要更新擴充才能使用 */
  needsExtensionUpdate?: true;
}

export interface DataUpdate {
  check(request: { gameVersion: PoeVersion; force?: boolean }): Promise<CheckOutcomes>;
  status(): Promise<BatchStatus[]>;
  /** 回到 Bundled Data（關閉功能或「還原內建資料」）；檔案在保留期過後刪除 */
  reset(): Promise<void>;
  /** 移除已被較新 Bundled Data 取代的 Data Update，並刪除過了保留期的檔案；Service Worker 啟動時呼叫 */
  prune(): Promise<void>;
}

interface ManifestFile {
  path: string;
  sha256: string;
  bytes: number;
}

interface ManifestBatch extends BatchVersion {
  schemaVersion: number;
  files: ManifestFile[];
}

interface DataUpdateState {
  needsExtensionUpdate: Partial<Record<string, boolean>>;
  /** 每個遊戲版本上次成功取得 manifest 的時間（毫秒） */
  lastCheckAt: Partial<Record<string, number>>;
  /** 儲存區裡有哪些 blob，避免為了列出 key 而讀整個 chrome.storage.local；寫入 blob 前先登記 */
  storedBlobs: string[];
  /** 不再被 index 引用的 blob → 換下的時間 */
  retiredAt: Partial<Record<string, number>>;
}

const pickEntries = <T>(value: unknown, keep: (item: unknown) => item is T): Record<string, T> =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).filter((entry): entry is [string, T] =>
      keep(entry[1]),
    ),
  );
const isTrue = (value: unknown): value is true => value === true;
const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);

function parseState(value: unknown): DataUpdateState {
  const record = isRecord(value) ? value : {};
  return {
    needsExtensionUpdate: pickEntries(record.needsExtensionUpdate, isTrue),
    lastCheckAt: pickEntries(record.lastCheckAt, isFiniteNumber),
    storedBlobs: Array.isArray(record.storedBlobs)
      ? record.storedBlobs.filter((hash): hash is string => typeof hash === 'string')
      : [],
    retiredAt: pickEntries(record.retiredAt, isFiniteNumber),
  };
}

/** 比較 `1.15.0`、`3.30.0.6` 這類版本號；缺的段視為 0 */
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

/** candidate 是否比 current 新：先比 patch，patch 相同或任一方缺少時比建置時間 */
function isNewer(candidate: BatchVersion, current: BundledBatchInfo | undefined): boolean {
  if (!current?.builtAt) return true;
  if (candidate.patch && current.patch) {
    const byPatch = compareVersions(candidate.patch, current.patch);
    if (byPatch !== 0) return byPatch > 0;
  }
  return Date.parse(candidate.builtAt) > Date.parse(current.builtAt);
}

/** 每段英數開頭（排除 . 與 ..），只含英數、點、底線、連字號；與 sync-data.mjs 的檢查相同 */
const SAFE_PATH = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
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

function parseManifestBatches(raw: Record<string, unknown>): Map<string, ManifestBatch> {
  const batches = new Map<string, ManifestBatch>();
  if (!isRecord(raw.batches) || !isRecord(raw.files)) return batches;
  for (const [batchId, record] of Object.entries(raw.batches)) {
    if (!isRecord(record) || typeof record.builtAt !== 'string') continue;
    if (Number.isNaN(Date.parse(record.builtAt))) continue;
    batches.set(batchId, {
      builtAt: record.builtAt,
      ...(typeof record.patch === 'string' ? { patch: record.patch } : {}),
      schemaVersion: Number.isInteger(record.schemaVersion) ? (record.schemaVersion as number) : 0,
      files: [],
    });
  }
  for (const [path, entry] of Object.entries(raw.files)) {
    if (!isRecord(entry) || typeof entry.batch !== 'string') continue;
    batches
      .get(entry.batch)
      ?.files.push({ path, sha256: String(entry.sha256), bytes: Number(entry.bytes) });
  }
  return batches;
}

const versionOf = (batch: BatchVersion): BatchVersion => ({
  builtAt: batch.builtAt,
  ...(batch.patch ? { patch: batch.patch } : {}),
});

const referencedBlobs = (index: DataUpdateIndex): Set<string> =>
  new Set(Object.values(index.batches).flatMap((batch) => Object.values(batch.files)));

export function createDataUpdate(deps: DataUpdateDeps): DataUpdate {
  const enabled = deps.enabledBatches ?? DATA_UPDATE_BATCHES;

  async function readState(): Promise<DataUpdateState> {
    const stored = await deps.storage.get([DATA_UPDATE_STATE_KEY]);
    return parseState(stored[DATA_UPDATE_STATE_KEY]);
  }

  async function updateState(change: (state: DataUpdateState) => DataUpdateState): Promise<void> {
    const next = change(await readState());
    await deps.storage.set({ [DATA_UPDATE_STATE_KEY]: next });
  }

  async function readIndex(): Promise<DataUpdateIndex> {
    const stored = await deps.storage.get([DATA_UPDATE_INDEX_KEY]);
    return parseDataUpdateIndex(stored[DATA_UPDATE_INDEX_KEY]);
  }

  async function writeIndex(batches: Record<string, ActiveBatch>): Promise<void> {
    const next: DataUpdateIndex = { version: DATA_UPDATE_INDEX_VERSION, batches };
    await deps.storage.set({ [DATA_UPDATE_INDEX_KEY]: next });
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
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== file.bytes) throw new Error('大小不符');
    if ((await sha256Hex(bytes)) !== file.sha256) throw new Error('sha256 不符');
    return new TextDecoder().decode(bytes);
  }

  /** blob 內容定址，主要鏡像取不到時可以從其他鏡像取同一份 */
  async function fetchBlob(preferred: string, file: ManifestFile): Promise<string> {
    const order = [preferred, ...deps.mirrors.filter((mirror) => mirror !== preferred)];
    const failures: string[] = [];
    for (const mirror of order) {
      try {
        return await fetchBlobFrom(mirror, file);
      } catch (error) {
        failures.push(`${mirror}: ${errorMessage(error)}`);
      }
    }
    throw new Error(`${file.path}（${failures.join('; ')}）`);
  }

  /** 已存過的 blob 直接從儲存區讀，只下載內容變動的檔案 */
  async function collectTexts(
    mirror: string,
    files: readonly ManifestFile[],
  ): Promise<{ texts: Map<string, string>; downloaded: ManifestFile[] }> {
    const storedBlobs = new Set((await readState()).storedBlobs);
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

  /** 先登記再寫入：寫到一半中斷時，之後的清理仍找得到這些 blob */
  async function storeBlobs(files: readonly ManifestFile[], texts: Map<string, string>) {
    if (files.length === 0) return;
    const hashes = files.map((file) => file.sha256);
    await updateState((state) => ({
      ...state,
      storedBlobs: [...new Set([...state.storedBlobs, ...hashes])],
    }));
    await deps.storage.set(
      Object.fromEntries(files.map((file) => [blobStorageKey(file.sha256), texts.get(file.path)])),
    );
  }

  /** 下載、檢查並啟用一個批次；index 最後才寫，失敗時不會啟用不完整的批次 */
  async function updateBatch(
    mirror: string,
    batchId: DataUpdateBatchId,
    batch: ManifestBatch,
  ): Promise<BatchCheckOutcome> {
    const invalid = batch.files.filter((file) => !isValidFileEntry(batchId, file));
    if (invalid.length > 0) {
      const paths = invalid.map((file) => file.path).join(', ');
      return { result: 'failed', reason: `檔案項目不合法：${paths}` };
    }
    const { texts, downloaded } = await collectTexts(mirror, batch.files);
    const parsed = Object.fromEntries(
      [...texts].map(([path, text]) => [path, JSON.parse(text) as unknown]),
    );
    const errors = validateBatchContent(batchId, parsed);
    if (errors.length > 0) return { result: 'failed', reason: errors.join('; ') };

    await storeBlobs(downloaded, texts);
    const index = await readIndex();
    const active: ActiveBatch = {
      ...versionOf(batch),
      schemaVersion: batch.schemaVersion,
      mirror,
      files: Object.fromEntries(batch.files.map((file) => [file.path, file.sha256])),
    };
    await writeIndex({ ...index.batches, [batchId]: active });
    return { result: 'updated' };
  }

  /**
   * 刪除不再被 index 引用、且換下超過保留期的 blob。剛換下的先記下時間，
   * 讓還拿著舊 index 的頁面在重新整理前都讀得到。
   */
  async function collectGarbage(): Promise<void> {
    const [index, state] = await Promise.all([readIndex(), readState()]);
    const referenced = referencedBlobs(index);
    const now = deps.now();
    const retiredAt: Partial<Record<string, number>> = {};
    const expired: string[] = [];
    for (const hash of state.storedBlobs) {
      if (referenced.has(hash)) continue;
      const since = state.retiredAt[hash] ?? now;
      if (now - since >= RETIRED_BLOB_GRACE_MS) expired.push(hash);
      else retiredAt[hash] = since;
    }
    if (expired.length > 0) await deps.storage.remove(expired.map(blobStorageKey));
    const gone = new Set(expired);
    await updateState((latest) => ({
      ...latest,
      storedBlobs: latest.storedBlobs.filter((hash) => !gone.has(hash)),
      retiredAt,
    }));
  }

  /** 擴充更新帶來較新的 Bundled Data 後，不比它新的 Data Update 不再使用 */
  async function pruneSuperseded(): Promise<DataUpdateIndex> {
    const [index, bundled] = await Promise.all([readIndex(), deps.readBundledBatches()]);
    const kept = Object.entries(index.batches).filter(([batchId, batch]) =>
      isNewer(batch, bundled[batchId]),
    );
    if (kept.length === Object.keys(index.batches).length) return index;
    await writeIndex(Object.fromEntries(kept));
    return readIndex();
  }

  /** 檢查、重設依序執行：Service Worker 啟動與開啟市集頁可能同時觸發 */
  let queue: Promise<unknown> = Promise.resolve();
  function serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  interface CheckContext {
    mirror: string;
    tooOld: boolean;
    index: DataUpdateIndex;
    bundled: Partial<Record<string, BundledBatchInfo>>;
  }

  /** 一個批次的檢查結果，以及是否「有較新的發布但需要更新擴充」 */
  async function checkBatch(
    batchId: DataUpdateBatchId,
    batch: ManifestBatch,
    context: CheckContext,
  ): Promise<{ outcome: BatchCheckOutcome; needsExtensionUpdate: boolean }> {
    const newer = isNewer(batch, context.index.batches[batchId] ?? context.bundled[batchId]);
    if (context.tooOld || !SUPPORTED_SCHEMA_VERSIONS.includes(batch.schemaVersion)) {
      const reason = context.tooOld ? 'needs-extension-update' : 'unsupported-schema';
      return { outcome: { result: 'skipped', reason }, needsExtensionUpdate: newer };
    }
    if (!newer) return { outcome: { result: 'up-to-date' }, needsExtensionUpdate: false };
    try {
      return {
        outcome: await updateBatch(context.mirror, batchId, batch),
        needsExtensionUpdate: false,
      };
    } catch (error) {
      return {
        outcome: { result: 'failed', reason: errorMessage(error) },
        needsExtensionUpdate: false,
      };
    }
  }

  async function runCheck({
    gameVersion,
    force = false,
  }: {
    gameVersion: PoeVersion;
    force?: boolean;
  }): Promise<CheckOutcomes> {
    if (deps.isEnabled && !(await deps.isEnabled())) return {};
    const targets = enabled.filter((batchId) => batchId.startsWith(`${gameVersion}/`));
    const lastCheck = (await readState()).lastCheckAt[gameVersion];
    if (!force && lastCheck !== undefined && deps.now() - lastCheck < CHECK_INTERVAL_MS) {
      return {};
    }

    let loaded: Awaited<ReturnType<typeof loadManifest>>;
    try {
      loaded = await loadManifest();
    } catch (error) {
      const failed: BatchCheckOutcome = { result: 'failed', reason: errorMessage(error) };
      return Object.fromEntries(targets.map((batchId) => [batchId, failed]));
    }
    await updateState((state) => ({
      ...state,
      lastCheckAt: { ...state.lastCheckAt, [gameVersion]: deps.now() },
    }));

    const { mirror, manifest } = loaded;
    const batches = parseManifestBatches(manifest);
    const [index, bundled] = await Promise.all([pruneSuperseded(), deps.readBundledBatches()]);
    const context: CheckContext = {
      mirror,
      index,
      bundled,
      tooOld:
        typeof manifest.minExtensionVersion === 'string' &&
        compareVersions(deps.extensionVersion, manifest.minExtensionVersion) < 0,
    };
    const outcomes: CheckOutcomes = {};
    const needsUpdate: Partial<Record<string, boolean>> = {};
    for (const batchId of targets) {
      const batch = batches.get(batchId);
      if (!batch) continue;
      const result = await checkBatch(batchId, batch, context);
      outcomes[batchId] = result.outcome;
      needsUpdate[batchId] = result.needsExtensionUpdate;
    }
    await collectGarbage();
    await updateState((state) => ({
      ...state,
      needsExtensionUpdate: { ...state.needsExtensionUpdate, ...needsUpdate },
    }));
    return outcomes;
  }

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
          ...versionOf(active),
          mirror: active.mirror,
          ...needsExtensionUpdate,
        };
      }
      const info = bundled[batchId];
      return {
        batch: batchId,
        source: 'bundled',
        ...(info?.builtAt ? versionOf({ builtAt: info.builtAt, patch: info.patch }) : {}),
        ...needsExtensionUpdate,
      };
    });
  }

  return {
    check: (request) => serialized(() => runCheck(request)),

    prune: () =>
      serialized(async () => {
        await pruneSuperseded();
        await collectGarbage();
      }),

    reset: () =>
      serialized(async () => {
        await deps.storage.remove([DATA_UPDATE_INDEX_KEY]);
        await updateState((state) => ({ ...state, needsExtensionUpdate: {}, lastCheckAt: {} }));
        await collectGarbage();
      }),

    status: () => serialized(() => readStatus()),
  };
}
