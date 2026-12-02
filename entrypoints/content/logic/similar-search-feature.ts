/**
 * 在市集頁（一般搜尋頁與線上搜尋主控台）接上找相似（ADR-0020）：
 * 結果列的「相似」按鈕 → 工作階段 → 面板與列標記。
 * 搜尋由頁面端以使用者自己的登入送出；每一批結果經 Cross-World RPC 交給官方 store 顯示。
 */
import { getTradeMapping } from '@/components/sidebar/mapping-registry';
import { loadModsTiersArtifact } from '@/utils/affix-lexicon';
import { requestMainWorld } from '@/utils/cross-world-rpc';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import { loadExtensionJson } from '@/utils/extension-json-cache';
import { t } from '@/utils/i18n';
import type { TradePageRole } from '@/utils/live-search-contract';
import type { Preferences } from '@/utils/preferences';
import { convertPrice, type CurrencyRateSnapshot } from '@/utils/price-comparison';
import {
  baseCurrencyOf,
  computeTierLadders,
  createCraftPlanner,
  parsePoe1BaseStats,
  withDerivedWeaponProperties,
  type CurrencyConverter,
  type Poe1BaseStats,
} from '@/utils/similar-item-search';
import { provideSimilarSearchEntry } from '@/utils/similar-search-entry';
import { pageSimilarBatchVisibility } from '@/utils/similar-search-ids';
import type { PoeVersion } from '@/utils/trade-context';
import { isPriceConversionSupported } from '@/utils/trade-realms';
import type { TradeResultCache } from '@/utils/trade-result-cache';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';
import { createPoeEventCriteriaOverlayChannel } from './criteria-overlay-manager';
import { LiveSearchFetchRateGate } from './live-search-fetch-rate-gate';
import { createOfficialRowLocator } from './result-board-dom';
import { fetchCurrencyRates } from './result-enhancement-host-port';
import type { ResultEnhancementPipeline } from './result-enhancement-pipeline';
import {
  mountSimilarSearchPanelHost,
  type SimilarPanelAppearance,
} from './similar-search-panel-host';
import {
  SimilarSearchSession,
  type SimilarPanelAnchor,
  type SimilarSessionRpc,
} from './similar-search-session';
import { RESULT_SIMILAR_LOCATE_CLASS } from './similar-search-styles';
import { createSimilarTradeTransport } from './similar-search-transport';

export interface InstallSimilarSearchInput {
  ctx: unknown;
  version: PoeVersion;
  pageRole?: TradePageRole;
  pipeline: Pick<ResultEnhancementPipeline, 'setSimilarSearchOpener' | 'setSimilarMarksView'>;
  cache: TradeResultCache;
  preferences: {
    read(): Readonly<Preferences>;
    subscribe(listener: (snapshot: Readonly<Preferences>) => void): () => void;
    update?: (patch: Partial<Preferences>) => unknown;
  };
  getLeague(): string | undefined;
  loadRates?: (league: string) => Promise<CurrencyRateSnapshot | undefined>;
  isPriceConversionSupported?: () => boolean;
}

const RPC_TIMEOUT_MS = 5000;

const BASE_STATS_PATH = 'json/poe1/base-stats.json';

const similarRpc: SimilarSessionRpc = {
  show: (request) => requestMainWorld('similar.show-batch', request, { timeoutMs: RPC_TIMEOUT_MS }),
  activate: (localId) =>
    requestMainWorld('similar.activate', { localId }, { timeoutMs: RPC_TIMEOUT_MS }),
  reorder: (request) => requestMainWorld('similar.reorder', request, { timeoutMs: RPC_TIMEOUT_MS }),
  restore: (request) => requestMainWorld('similar.restore', request, { timeoutMs: RPC_TIMEOUT_MS }),
};

/** 英文市集 stat 寫法（pseudo 總和與列標記用）；同一個陣列項取第一個 */
export async function loadEnglishStatText(
  version: PoeVersion,
  load: (path: string) => Promise<unknown> = loadExtensionJson,
): Promise<(statId: string) => string | undefined> {
  const json = (await load(`json/${version}/locales/en/trade-stats.json`)) as {
    stats?: Record<string, string | string[]>;
  } | null;
  const stats = json?.stats ?? {};
  return (statId) => {
    const text = stats[statId];
    return Array.isArray(text) ? text[0] : text;
  };
}

/**
 * PoE 1 武器 / 防具基底數值（`poexd-data` 的 `poe1/base-stats.json`），供 Craft Plan 的 PoB 局部公式使用；
 * 檔案缺少或格式不符時回傳 undefined，找相似照常、只是不推算局部屬性。
 */
export async function loadPoe1BaseStats(
  load: (path: string) => Promise<unknown> = loadExtensionJson,
): Promise<Poe1BaseStats | undefined> {
  try {
    return parsePoe1BaseStats(await load(BASE_STATS_PATH));
  } catch (error) {
    console.warn('[PoeXD] 無法載入 PoE 1 基底數值，局部屬性不推算', error);
    return undefined;
  }
}

async function readPageStatus(): Promise<string | undefined> {
  const { snapshot } = await createPoeEventCriteriaOverlayChannel().read();
  const status = (snapshot as { status?: unknown }).status;
  if (typeof status === 'string' && status !== '') return status;
  if (status && typeof status === 'object') {
    const option = (status as { option?: unknown }).option;
    if (typeof option === 'string' && option !== '') return option;
  }
  return undefined;
}

const appearanceOf = (snapshot: Readonly<Preferences>): SimilarPanelAppearance => ({
  theme: snapshot.theme,
  themeCustomOverrides: snapshot.themeCustomOverrides,
  fontSizeScale: snapshot.fontSizeScale,
  densityScale: snapshot.densityScale,
  sidebarPosition: snapshot.sidebarPosition,
});

function anchorOf(element: Element): SimilarPanelAnchor {
  const { top, left, bottom, right } = element.getBoundingClientRect();
  return { top, left, bottom, right };
}

/**
 * 依匯率快照建立換算成指定目標通貨的通貨換算 seam（標價與 Craft Plan 成本共用）；
 * 缺少目標匯率時回傳 undefined，換算不了的通貨（沒有匯率、數量無效）回傳 undefined。
 */
function createCurrencyConverter(
  targetCurrency: string,
  rates: CurrencyRateSnapshot | undefined,
): CurrencyConverter | undefined {
  if (!rates) return undefined;
  const targetRate =
    rates.primary === targetCurrency
      ? 1
      : Object.hasOwn(rates.rates, targetCurrency)
        ? rates.rates[targetCurrency]
        : undefined;
  if (typeof targetRate !== 'number' || !Number.isFinite(targetRate) || targetRate <= 0) {
    return undefined;
  }
  return (currency, amount) => {
    if (!Number.isFinite(amount) || amount <= 0 || typeof currency !== 'string') return undefined;
    if (currency === targetCurrency) return amount;
    const primaryValue =
      currency === rates.primary ? amount : convertPrice({ amount, currency }, rates);
    return primaryValue !== undefined ? primaryValue / targetRate : undefined;
  };
}

/** 依匯率快照換算成神聖石，供價格感知排序與 Effective Cost 使用 */
export function createPriceInDivineConverter(
  rates: CurrencyRateSnapshot | undefined,
): CurrencyConverter | undefined {
  return createCurrencyConverter('divine', rates);
}

/** 依匯率快照換算成官方相對價格基準通貨（PoE 1 混沌石、PoE 2 崇高石） */
export function createPriceInBaseConverter(
  version: PoeVersion,
  rates: CurrencyRateSnapshot | undefined,
): CurrencyConverter | undefined {
  return createCurrencyConverter(baseCurrencyOf(version), rates);
}

/** 官方結果列上可點擊排序的欄位；點下去官方會帶新的 sort 重新搜尋 */
const OFFICIAL_SORT_FIELD_SELECTOR = `${TRADE_RESULTS_SELECTOR} .row .s[data-field]`;

/**
 * 顯示找相似批次時攔下官方排序欄位的點擊（document capture 階段，早於官方 Vue handler），
 * 避免官方重新搜尋取代合成批次，改交給 `onSort` 在本地排序。官方本身略過連結上的點擊，這裡也一樣。
 */
export function installSimilarSortClickInterceptor(
  doc: Document,
  options: { isActive(): boolean; onSort(field: string): void },
): () => void {
  const handler = (event: MouseEvent) => {
    if (!options.isActive()) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('a')) return;
    const field = target.closest(OFFICIAL_SORT_FIELD_SELECTOR)?.getAttribute('data-field');
    if (!field) return;
    event.preventDefault();
    event.stopPropagation();
    options.onSort(field);
  };
  doc.addEventListener('click', handler, true);
  return () => doc.removeEventListener('click', handler, true);
}

function resolveJewelMainKeyPoe1(baseType: string | undefined): string {
  const lower = (baseType ?? '').toLowerCase();
  if (lower.includes('cluster jewel')) return 'cluster_jewel';
  if (lower.includes('eye jewel')) return 'abyss_jewel';
  return 'jewel';
}

/** 將官方市集類別（如 `armour.chest`、`weapon.wand`、`jewel`）展開為 `mods-tiers.json` `typeTable` 對應的所有基底鍵 */
export function modTypesForTradeCategory(
  version: PoeVersion,
  category: string,
  baseType?: string,
): Set<string> {
  const mapping = getTradeMapping(version);
  if (!mapping) return new Set();
  const normalized = category.toLowerCase();
  const mainKey =
    mapping.machineOptionLookup?.[normalized] ??
    (version === 'poe1' && normalized === 'jewel' ? resolveJewelMainKeyPoe1(baseType) : undefined);
  if (!mainKey) return new Set();
  const keys = new Set<string>([mainKey]);
  const row = mapping.typeRowConfigs.find((candidate) => candidate.mainKey === mainKey);
  if (row) {
    Object.keys(row.subKeys).forEach((subKey) => keys.add(subKey));
  }
  return keys;
}

export function installSimilarSearch(input: InstallSimilarSearchInput): () => void {
  const { version, pipeline, cache, preferences } = input;
  const pageRole: TradePageRole = input.pageRole ?? 'normal';
  const supportsPriceConversion = input.isPriceConversionSupported ?? isPriceConversionSupported;
  const rawLoadRates = input.loadRates ?? ((league: string) => fetchCurrencyRates(version, league));
  const inFlightRates = new Map<string, Promise<CurrencyRateSnapshot | undefined>>();
  const loadRates = (league: string): Promise<CurrencyRateSnapshot | undefined> => {
    const existing = inFlightRates.get(league);
    if (existing) return existing;
    const pending = rawLoadRates(league).finally(() => {
      if (inFlightRates.get(league) === pending) inFlightRates.delete(league);
    });
    inFlightRates.set(league, pending);
    return pending;
  };
  const searchGate = new LiveSearchFetchRateGate({ maxRateLimitRetries: 0 });
  const fetchGate = new LiveSearchFetchRateGate({ maxRateLimitRetries: 0 });
  const rowLocator = createOfficialRowLocator(document, RESULT_SIMILAR_LOCATE_CLASS);
  let baseStatsPromise: Promise<Poe1BaseStats | undefined> | undefined;
  const session = new SimilarSearchSession({
    version,
    cache,
    getLeague: input.getLeague,
    loadEnglishStats: () => loadEnglishStatText(version),
    readStatus: pageRole === 'normal' ? readPageStatus : async () => undefined,
    readPreferences: () => {
      const snapshot = preferences.read();
      return {
        tolerance: snapshot.similarSearchTolerance,
        scope: snapshot.similarSearchScope,
        goal: snapshot.similarSearchGoal,
        weaponMode: snapshot.similarSearchWeaponMode,
        compareDefences: snapshot.similarSearchCompareDefences,
      };
    },
    savePreferences: (patch) => {
      void preferences.update?.({
        ...(patch.tolerance !== undefined ? { similarSearchTolerance: patch.tolerance } : {}),
        ...(patch.scope !== undefined ? { similarSearchScope: patch.scope } : {}),
        ...(patch.goal !== undefined ? { similarSearchGoal: patch.goal } : {}),
        ...(patch.weaponMode !== undefined ? { similarSearchWeaponMode: patch.weaponMode } : {}),
        ...(patch.compareDefences !== undefined
          ? { similarSearchCompareDefences: patch.compareDefences }
          : {}),
      });
    },
    loadPriceInDivine: async (league) => {
      // 與結果列「價格換算」偏好解綁：國際服只要能取得匯率就提供性價比／價格排序
      if (!supportsPriceConversion()) return undefined;
      return createPriceInDivineConverter(await loadRates(league));
    },
    loadPriceInBase: async (league) => {
      if (!supportsPriceConversion()) return undefined;
      return createPriceInBaseConverter(version, await loadRates(league));
    },
    // PoB 購物清單的武器沒有官方 DPS：以 PoE 1 基底數值＋局部詞綴推算，讓武器能以 DPS／單次傷害比較
    ...(version === 'poe1'
      ? {
          prepareSource: async (item: Record<string, unknown>) =>
            withDerivedWeaponProperties(item, await (baseStatsPromise ??= loadPoe1BaseStats())),
        }
      : {}),
    loadTierLadders: async (draft) => {
      const artifact = await loadModsTiersArtifact(version);
      return computeTierLadders(
        draft,
        artifact,
        modTypesForTradeCategory(version, draft.category, draft.baseType),
      );
    },
    // PoE 1 Craft Plan：同一份 mods-tiers.json 的工藝台池（session 只在 PoE 1 呼叫）
    loadCraftPlanner: async (draft, englishStatText, source) => {
      const [artifact, baseStats] = await Promise.all([
        loadModsTiersArtifact(version),
        version === 'poe1' ? loadPoe1BaseStats() : undefined,
      ]);
      return createCraftPlanner({
        artifact,
        allowedTypes: modTypesForTradeCategory(version, draft.category, draft.baseType),
        englishStatText,
        baseStats,
        ...(source ? { source } : {}),
      });
    },
    locateResult: (id) => rowLocator.locate(id),
    createTransport: (league) =>
      createSimilarTradeTransport({
        origin: window.location.origin,
        version,
        league,
        searchGate,
        fetchGate,
      }),
    rpc: similarRpc,
    batchVisibility: pageSimilarBatchVisibility,
    notify: (message, tone) => dispatchPoeEvent('poexd-toast', { message, tone }),
    translate: (key) => t(`similarSearch.${key}`),
  });
  // 結果列標記沿用面板的共用詞綴翻譯（ADR-0011），讓 Craft Plan 提示與面板同語系
  const syncMarks = () => {
    const view = session.activeView();
    pipeline.setSimilarMarksView(
      view ? { ...view, translateLine: (line: string) => panel.translateLine(line) } : undefined,
    );
  };
  const panel = mountSimilarSearchPanelHost({
    ctx: input.ctx,
    version,
    session,
    onTranslatorChange: syncMarks,
  });
  panel.syncAppearance(appearanceOf(preferences.read()));

  const stopPreferences = preferences.subscribe((snapshot) =>
    panel.syncAppearance(appearanceOf(snapshot)),
  );
  const stopMarks = session.subscribe(syncMarks);
  const stopOfficialSearch = listenPoeEvent('poexd-search-triggered', () => {
    void session.handleOfficialSearch();
  });
  const stopRemoved = listenPoeEvent('poexd-similar-search-removed', (payload) => {
    if (payload && typeof payload.localId === 'string')
      session.handleSimilarSearchRemoved(payload.localId);
  });
  const stopSortClicks = installSimilarSortClickInterceptor(document, {
    isActive: () => session.activeView() !== undefined,
    onSort: (field) => void session.sortActiveByField(field),
  });
  pipeline.setSimilarSearchOpener((resultId, row) => {
    void session.open(resultId, anchorOf(row));
  });
  // 釘選物品與結果看板的入口（一般搜尋頁與線上搜尋主控台皆提供）：面板貼齊側邊欄外側
  const stopEntry = provideSimilarSearchEntry({
    version,
    open: (item, anchor, options) =>
      void session.openItem(item, { ...anchorOf(anchor), placement: 'sidebar' }, options?.league),
  });

  return () => {
    stopEntry();
    stopSortClicks();
    pipeline.setSimilarSearchOpener(undefined);
    pipeline.setSimilarMarksView(undefined);
    stopOfficialSearch();
    stopRemoved();
    stopMarks();
    stopPreferences();
    void session.close();
    session.dispose();
    rowLocator.clear();
    searchGate.dispose();
    fetchGate.dispose();
    panel.dispose();
  };
}
