/**
 * @internal `pobb.in` 翻譯腳本的動態註冊、選用權限同步與 background 資產白名單檢查。
 * 由 `./pobbin-translator` 重新匯出對外介面，以保持主模組精簡。
 */
import { POB_SHARE_OPTIONAL_ORIGINS } from '../pob-share-url';

export const POBBIN_ORIGIN = POB_SHARE_OPTIONAL_ORIGINS[0];

/**
 * pobb.in 翻譯腳本可以向 background 要的資料檔。資料改由 background 讀取後經訊息傳回，
 * 不把這些檔案列入 pobb.in 的 web_accessible_resources（否則網站能藉此偵測擴充是否安裝）。
 */
const POBBIN_ASSET_PATH =
  /^json\/(?:poe1|poe2)\/(?:locales\/(?:en|zh-TW|zh-CN)\/(?:items|mod-lines|stat-text-items|stat-text-passives|passive-names|result-labels|trade-stats|trade-filters)\.json|stat-aliases\.json)$|^json\/locales\/(?:zh-TW|zh-CN)\/trade-ui\.json$/;

export const isPobbinAssetPath = (value: unknown): value is string =>
  typeof value === 'string' && POBBIN_ASSET_PATH.test(value);

/** 訊息必須來自 pobb.in 分頁裡的翻譯腳本 */
export function isPobbinSenderUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).origin === 'https://pobb.in';
  } catch {
    return false;
  }
}

export const POBBIN_TRANSLATION_SCRIPT_ID = 'pobbin-translation';
export const POBBIN_TRANSLATION_SCRIPT_FILE = 'content-scripts/pobbin-translation.js';

export interface PobbinScriptingPort {
  getRegisteredContentScripts: (filter?: { ids?: string[] }) => Promise<Array<{ id: string }>>;
  registerContentScripts: (
    scripts: Array<{
      id: string;
      matches: string[];
      js: string[];
      runAt?: 'document_start' | 'document_end' | 'document_idle';
      persistAcrossSessions?: boolean;
    }>,
  ) => Promise<void>;
  unregisterContentScripts: (filter: { ids: string[] }) => Promise<void>;
}

/** 依 `https://pobb.in/*` 選用權限狀態，動態註冊或移除 pobb.in 翻譯腳本 */
export async function syncPobbinTranslationContentScript(deps: {
  hasPermission: (origin: string) => Promise<boolean>;
  scripting?: PobbinScriptingPort;
}): Promise<void> {
  const scripting = deps.scripting;
  if (!scripting) return;
  try {
    const [granted, registered] = await Promise.all([
      deps.hasPermission(POBBIN_ORIGIN).catch(() => false),
      scripting
        .getRegisteredContentScripts({ ids: [POBBIN_TRANSLATION_SCRIPT_ID] })
        .catch(() => []),
    ]);
    const isRegistered = registered.some((script) => script.id === POBBIN_TRANSLATION_SCRIPT_ID);
    if (granted && !isRegistered) {
      await scripting.registerContentScripts([
        {
          id: POBBIN_TRANSLATION_SCRIPT_ID,
          matches: [POBBIN_ORIGIN],
          js: [POBBIN_TRANSLATION_SCRIPT_FILE],
          runAt: 'document_idle',
          persistAcrossSessions: true,
        },
      ]);
    } else if (!granted && isRegistered) {
      await scripting.unregisterContentScripts({ ids: [POBBIN_TRANSLATION_SCRIPT_ID] });
    }
  } catch (error) {
    console.warn('[PoeXD] 無法同步 pobb.in 翻譯腳本註冊狀態:', error);
  }
}

export function registerPobbinBackgroundHandlers(options?: {
  hasPermission?: (origin: string) => Promise<boolean>;
  scripting?: PobbinScriptingPort;
}): () => void {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome;
  const hasPermission =
    options?.hasPermission ??
    ((origin: string) =>
      chromeApi?.permissions?.contains({ origins: [origin] }) ?? Promise.resolve(false));
  const scripting = options?.scripting ?? chromeApi?.scripting;
  const syncScript = () => {
    void syncPobbinTranslationContentScript({
      hasPermission,
      scripting,
    });
  };

  syncScript();
  chromeApi?.permissions?.onAdded?.addListener(syncScript);
  chromeApi?.permissions?.onRemoved?.addListener(syncScript);
  return () => {
    chromeApi?.permissions?.onAdded?.removeListener(syncScript);
    chromeApi?.permissions?.onRemoved?.removeListener(syncScript);
  };
}
