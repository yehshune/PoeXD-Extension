/**
 * 市集漢化的 isolated world 執行期（Market Translation Isolated Runtime，ADR-0012）：
 * 統一封裝偏好解析、早期 `ui` 與完整 `payload`（或失敗時立即 `disabled`）跨世界傳訊、
 * MAIN world `request` 重播、過期／舊格式快取背景刷新觸發、`<html data-poexd-market-dropdown-locale>` 標記、
 * 官方 toast 字典與觀察器、主執行緒閒置排程（延遲讀取英文快取、結果列翻譯啟動、
 * shadow-root 額外卡片掛載、`marketTranslationResultBilingual` 即時切換訂閱）與單一 `stop()` 清理。
 */
import { resolveStoredDisplayLocale } from './preferences-contract';
import {
  clearMarketTranslationLiveStatus,
  readMarketTranslationLiveStatus,
  watchMarketTranslationLiveStatus,
  writeMarketTranslationLiveStatus,
} from './market-translation-live-status';
import {
  getMarketUiAssetPath,
  MARKET_TRANSLATION_STORAGE_KEYS,
  markMarketTranslationActive,
  resolveMarketTranslationLocale,
} from './market-translation';
import {
  loadMarketTradeDictionary,
  loadResultTranslatorData,
  parseMarketUiAsset,
} from './market-translation-assets';
import type { MarketTranslationRefreshRequest } from './market-translation-live';
import {
  createMarketLiveCache,
  type MarketLiveCache,
  type MarketLiveDataRead,
} from './market-live-cache';
import { receiveResultTranslationRequests } from './market-result-translation-request';
import { createResultTranslator } from './market-result-translator';
import { getPoeVersion, type PoeVersion } from './trade-context';
import {
  MARKET_MESSAGE_SOURCE,
  createDisabledMessage,
  createPayloadMessage,
  createUiMessage,
  type MarketTranslationMessage,
  type MarketTranslationPayload,
  type MarketTranslationPayloadLocale,
} from './market-translation-protocol';
import {
  getTradeToastUiDictionary,
  observeOfficialTradeToasts,
  setTradeToastUiDictionary,
} from './trade-toast-translation';
import { isRecord } from './is-record';

/** 等主執行緒閒置最多多久就照樣執行，避免頁面一直忙碌時結果列永遠不翻譯 */
const RESULT_TRANSLATOR_IDLE_TIMEOUT_MS = 2000;

/** 開頁後才啟用時，送出 payload 後最多等 MAIN world 多久回報；逾時就請使用者重新整理 */
const LIVE_ENABLE_TIMEOUT_MS = 3000;

export interface MarketTranslationRuntimeDeps {
  doc: Document;
  hostname: string;
  /** 決定載入 PoE1 或 PoE2 的 data 字典 */
  pathname: string;
  browserLocale: string;
  readStorage(keys: readonly string[]): Promise<Record<string, unknown>>;
  /** 訂閱 storage.local 變更；回傳取消訂閱函式 */
  subscribeStorage(
    handler: (changes: Readonly<Record<string, { newValue?: unknown }>>) => void,
  ): () => void;
  /** 讀取擴充內建檔案（相對於擴充根目錄的路徑） */
  loadJson(path: string): Promise<unknown>;
  post(message: MarketTranslationMessage): void;
  /** 訂閱來自本視窗的 postMessage 資料；回傳取消訂閱 */
  subscribe(handler: (data: unknown) => void): () => void;
  /** 背景非同步向官方 API 更新最新譯文（不阻塞開頁閘門） */
  requestLiveRefresh?(request: MarketTranslationRefreshRequest): Promise<unknown> | void;
  /** 排程主執行緒閒置任務；可回傳取消函式 */
  scheduleIdle?(task: () => void): (() => void) | void;
  now?: () => number;
}

const isRequest = (data: unknown): boolean =>
  isRecord(data) && data.source === MARKET_MESSAGE_SOURCE && data.type === 'request';

function defaultScheduleIdle(task: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(task, {
      timeout: RESULT_TRANSLATOR_IDLE_TIMEOUT_MS,
    });
    return () => {
      if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id);
    };
  }
  const timer = setTimeout(task, 0);
  return () => clearTimeout(timer);
}

interface TranslationTarget {
  locale: MarketTranslationPayloadLocale;
  bilingual: boolean;
}

interface LoadedTranslation {
  payload: MarketTranslationPayload;
  version: PoeVersion;
  dataRead: MarketLiveDataRead | null;
}

/** 依目前偏好決定要翻成哪個語系；不需要漢化時回傳 null */
async function readTranslationTarget(
  deps: MarketTranslationRuntimeDeps,
): Promise<TranslationTarget | null> {
  const stored = await deps.readStorage(MARKET_TRANSLATION_STORAGE_KEYS);
  const locale = resolveMarketTranslationLocale({
    enabled: stored.marketTranslation === true,
    displayLocale: resolveStoredDisplayLocale(stored),
    hostname: deps.hostname,
    pathname: deps.pathname,
    browserLocale: deps.browserLocale,
  });
  // 偏好沒存過時預設中英並列（與 DEFAULT_PREFERENCES 一致）
  return locale ? { locale, bilingual: stored.marketTranslationBilingual !== false } : null;
}

async function loadTranslation(
  deps: MarketTranslationRuntimeDeps,
  cache: MarketLiveCache,
  { locale, bilingual }: TranslationTarget,
  onUiReady?: (ui: Record<string, string>) => void,
): Promise<LoadedTranslation> {
  const version = getPoeVersion(deps.pathname, deps.hostname);

  // 介面字典（~56 KB）與大型 data 分片／快取並行載入，前者備妥就立刻送給 MAIN world 註冊至 localeContext，
  // 避免官網已快取的 JS 模組在 data 載完前就先求值模組頂層的 translate() 而鎖死英文。
  // 介面字典只用打包（或 Data Update）的 trade-ui.json；官方新字由 MAIN world 讀 /dist/zh_*.json 補上
  const uiPromise = deps.loadJson(getMarketUiAssetPath(locale)).then((uiAsset) => {
    const ui = parseMarketUiAsset(uiAsset, locale);
    onUiReady?.(ui);
    return ui;
  });

  const companionLocale: MarketTranslationPayloadLocale = locale === 'zh-TW' ? 'zh-CN' : 'zh-TW';

  const dataPromise = Promise.all([
    loadMarketTradeDictionary(deps.loadJson, { version, locale }),
    cache.readData(version, locale).catch(() => null),
    loadMarketTradeDictionary(deps.loadJson, { version, locale: companionLocale }).catch(
      () => null,
    ),
  ]).then(([bundledData, dataRead, aliasData]) => ({ bundledData, dataRead, aliasData }));

  // 介面字典失敗就整個停用；data 字典與本機快取各自容錯
  const [ui, { bundledData, dataRead, aliasData }] = await Promise.all([uiPromise, dataPromise]);

  if (!dataRead || dataRead.needsRefresh) {
    try {
      void Promise.resolve(deps.requestLiveRefresh?.({ version, locale })).catch(() => undefined);
    } catch {
      // 背景刷新失敗不影響使用打包與既有快取
    }
  }

  const data = cache.mergeTradeDictionary(bundledData, dataRead?.entry ?? null);
  const hasAliasData =
    aliasData !== null &&
    Boolean(
      aliasData.items ||
      aliasData.stats ||
      aliasData.static ||
      aliasData.filters ||
      aliasData.tradeItems,
    );
  return {
    payload: {
      locale,
      ui,
      bilingual,
      data,
      ...(hasAliasData && aliasData ? { searchAliasData: aliasData } : {}),
    },
    version,
    dataRead,
  };
}

/** 啟動市集漢化 isolated world 執行期；回傳的 Promise 在第一次送出結果後完成，值為完整停止函式。 */
export async function startMarketTranslationRuntime(
  deps: MarketTranslationRuntimeDeps,
): Promise<() => void> {
  const cache = createMarketLiveCache({
    storage: { get: deps.readStorage },
    now: deps.now,
  });
  const scheduleIdle = deps.scheduleIdle ?? defaultScheduleIdle;

  let stopped = false;
  const cleanups: Array<() => void> = [];
  const addCleanup = (fn: (() => void) | void) => {
    if (!fn) return;
    if (stopped) {
      fn();
      return;
    }
    cleanups.push(fn);
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    for (let i = cleanups.length - 1; i >= 0; i -= 1) {
      cleanups[i]();
    }
    cleanups.length = 0;
  };

  let latestUi: MarketTranslationMessage | null = null;
  let latest: MarketTranslationMessage | null = null;
  // 先訂閱：MAIN world 可能比這裡早啟動，它的 request 要在準備好之後得到回應
  addCleanup(
    deps.subscribe((data) => {
      if (stopped || !isRequest(data)) return;
      if (latest) {
        deps.post(latest);
      } else if (latestUi) {
        deps.post(latestUi);
      }
    }),
  );

  // Sidebar 釘選物品等自己畫的官方樣式卡片在 shadow root 內，先收集請求待翻譯器啟動後掛載
  const extraRoots = receiveResultTranslationRequests(deps.doc);
  addCleanup(() => extraRoots.dispose());

  /** 翻譯官方 toast 與結果列；payload 送給 MAIN world 後呼叫，每頁只會有一次 */
  const activate = ({ payload, version, dataRead }: LoadedTranslation) => {
    markMarketTranslationActive(deps.doc, payload);
    setTradeToastUiDictionary(payload.ui);
    addCleanup(() => {
      if (getTradeToastUiDictionary() === payload.ui) {
        setTradeToastUiDictionary(undefined);
      }
    });
    addCleanup(
      observeOfficialTradeToasts(deps.doc, {
        locale: payload.locale,
        ui: payload.ui,
        bilingual: payload.bilingual,
      }),
    );

    // 結果列翻譯資料約 3 MB，只有結果列用得到；等主執行緒閒置再讀取英文快取並解析，
    // observe() 啟動時會補翻已出現的結果列與待處理的額外卡片根元素
    const bootResultTranslator = async () => {
      if (stopped) return;
      try {
        let liveEn = dataRead?.legacyEnglish;
        try {
          liveEn = await cache.readEnglish(version, payload.locale, dataRead?.entry ?? null);
        } catch (error) {
          console.warn('[PoeXD] 讀取市集漢化英文快取失敗，結果列改用打包資料:', error);
        }
        if (stopped) return;

        const data = await loadResultTranslatorData(deps.loadJson, {
          version,
          locale: payload.locale,
          dictionary: payload.data ?? {},
          ui: payload.ui,
          liveEn,
        });
        if (stopped) return;

        const stored = await deps
          .readStorage(['marketTranslationResultBilingual'])
          .catch(() => ({}) as Record<string, unknown>);
        if (stopped) return;

        const translator = createResultTranslator(data, {
          resultBilingual: stored.marketTranslationResultBilingual === true,
        });
        addCleanup(translator.observe(deps.doc.documentElement ?? deps.doc));
        extraRoots.attach((root) => {
          if (stopped) return;
          addCleanup(translator.observe(root));
        });
        addCleanup(
          deps.subscribeStorage((changes) => {
            if (stopped || !('marketTranslationResultBilingual' in changes)) return;
            translator.setResultBilingual(
              changes.marketTranslationResultBilingual?.newValue === true,
            );
          }),
        );
      } catch (error) {
        console.warn('[PoeXD] 市集漢化結果列翻譯啟動失敗:', error);
      }
    };

    addCleanup(
      scheduleIdle(() => {
        void bootResultTranslator();
      }),
    );
  };

  /**
   * 等 MAIN world 換好官方資料才啟用：官方介面沒有換成中文時，結果列與通知也維持英文。
   * 逾時先請使用者重新整理；頁面忙完後才換好的話照樣啟用。
   */
  const activateWhenApplied = (loaded: LoadedTranslation) => {
    const check = () => {
      if (stopped || readMarketTranslationLiveStatus(deps.doc)?.status !== 'applied') return;
      stopWatching();
      clearTimeout(timer);
      activate(loaded);
    };
    const timer = setTimeout(() => {
      if (readMarketTranslationLiveStatus(deps.doc)?.status !== 'applying') return;
      writeMarketTranslationLiveStatus(deps.doc, { status: 'failed' });
    }, LIVE_ENABLE_TIMEOUT_MS);
    const stopWatching = watchMarketTranslationLiveStatus(deps.doc, check);
    addCleanup(() => {
      clearTimeout(timer);
      stopWatching();
    });
    check();
  };

  /** 開頁時沒啟用：之後偏好改成需要漢化時載入字典並套用到目前頁面，失敗可再試 */
  const enableOnPreferenceChange = () => {
    let busy = false;
    let posted = false;
    const tryEnable = async () => {
      busy = true;
      writeMarketTranslationLiveStatus(deps.doc, { status: 'applying' });
      try {
        let target = await readTranslationTarget(deps);
        let loaded: LoadedTranslation | null = null;
        while (target && !loaded && !stopped) {
          const candidate = await loadTranslation(deps, cache, target);
          // 載入期間使用者可能又改了語言或關掉漢化，以最新的偏好為準
          const current = await readTranslationTarget(deps);
          if (current?.locale === target.locale && current.bilingual === target.bilingual) {
            loaded = candidate;
          }
          target = current;
        }
        if (stopped) return;
        if (!loaded) {
          clearMarketTranslationLiveStatus(deps.doc);
          return;
        }
        latest = createPayloadMessage(loaded.payload);
        posted = true;
        deps.post(latest);
        activateWhenApplied(loaded);
      } catch (error) {
        console.warn('[PoeXD] 市集漢化套用到目前頁面失敗，需要重新整理:', error);
        if (!stopped) writeMarketTranslationLiveStatus(deps.doc, { status: 'failed' });
      } finally {
        busy = false;
      }
    };
    addCleanup(
      deps.subscribeStorage((changes) => {
        if (stopped || busy || posted) return;
        if (changes.marketTranslation?.newValue === false) {
          clearMarketTranslationLiveStatus(deps.doc);
          return;
        }
        if (MARKET_TRANSLATION_STORAGE_KEYS.some((key) => key in changes)) void tryEnable();
      }),
    );
  };

  let startup: LoadedTranslation | null = null;
  try {
    const target = await readTranslationTarget(deps);
    if (target) {
      startup = await loadTranslation(deps, cache, target, (ui) => {
        if (stopped) return;
        latestUi = createUiMessage(ui, target.locale);
        deps.post(latestUi);
      });
    }
  } catch (error) {
    console.warn('[PoeXD] 市集漢化資料載入失敗，維持英文顯示:', error);
  }

  if (stopped) return stop;

  latest = startup ? createPayloadMessage(startup.payload) : createDisabledMessage();
  deps.post(latest);
  if (startup) activate(startup);
  else enableOnPreferenceChange();

  return stop;
}
