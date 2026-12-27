/**
 * 官方頁內功能的運作狀態：官方改版時只停用受影響的功能，並讓「功能狀態」說明哪些功能正常或暫停了。
 *
 * 問題分兩種來源，各自獨立增減：
 * - `error`：功能執行時出錯（{@link createFeatureGuard}）
 * - `missing`：找不到功能依賴的官方頁面位置（`official-anchor-monitor.ts`）
 *
 * 狀態只存在這個分頁的記憶體，不寫入儲存空間、不上傳。
 */
import type { I18nKey } from './i18n';
import type { TradePageKind } from './trade-page-kind';

export const PAGE_FEATURE_LABEL_KEYS = {
  'page-frame': 'pageHealth.feature.pageFrame',
  'search-form': 'pageHealth.feature.searchForm',
  'result-rows': 'pageHealth.feature.resultRows',
  'result-price': 'pageHealth.feature.resultPrice',
  'result-ordering': 'pageHealth.feature.resultOrdering',
  'result-mod-quick-filter': 'pageHealth.feature.resultModQuickFilter',
  'result-mod-display': 'pageHealth.feature.resultModDisplay',
  'result-mod-highlight': 'pageHealth.feature.resultModHighlight',
  'result-pob-copy': 'pageHealth.feature.resultPobCopy',
  'result-links': 'pageHealth.feature.resultLinks',
  'result-pin': 'pageHealth.feature.resultPin',
  'result-similar': 'pageHealth.feature.resultSimilar',
  'result-quick-filter': 'pageHealth.feature.resultQuickFilter',
  'filter-shortcuts': 'pageHealth.feature.filterShortcuts',
  'filter-affix-button': 'pageHealth.feature.filterAffixButton',
  'filter-tier': 'pageHealth.feature.filterTier',
  'filter-active-bar': 'pageHealth.feature.filterActiveBar',
  'filter-titles': 'pageHealth.feature.filterTitles',
  'filter-reorder': 'pageHealth.feature.filterReorder',
  'stat-group-button': 'pageHealth.feature.statGroupButton',
  'send-to-console': 'pageHealth.feature.sendToConsole',
  'two-column': 'pageHealth.feature.twoColumn',
  'search-record': 'pageHealth.feature.searchRecord',
  'input-helpers': 'pageHealth.feature.inputHelpers',
  'sale-capture': 'pageHealth.feature.saleCapture',
} as const satisfies Record<string, I18nKey>;

export type PageFeatureId = keyof typeof PAGE_FEATURE_LABEL_KEYS;

export interface PageFeatureIssue {
  readonly feature: PageFeatureId;
  readonly reason: 'error' | 'missing';
  /** 供回報問題用的技術細節（錯誤訊息或選擇器） */
  readonly detail: string;
}

/** 頁內功能依賴的資料 */
export type PageDataId = 'trade-data' | 'economy-rates' | 'affix-lexicon';

export interface PageDataFailure {
  readonly id: PageDataId;
  readonly detail: string;
}

export interface PageFeatureHealth {
  read(): readonly PageFeatureIssue[];
  /** 同一個功能只保留第一個錯誤 */
  reportError(feature: PageFeatureId, error: unknown): void;
  /** 以目前找不到的官方位置取代上一次的檢查結果 */
  setMissing(missing: readonly { feature: PageFeatureId; detail: string }[]): void;
  /** 在這一類頁面上確實生效過的功能；換搜尋不清除，換到別類頁面重新算 */
  readWorking(pageKind: TradePageKind): ReadonlySet<PageFeatureId>;
  /** `pageKind` 為 null：與頁面種類無關，換到別類頁面仍算（例如只安裝一次的快捷鍵） */
  reportWorking(pageKind: TradePageKind | null, features: readonly PageFeatureId[]): void;
  /** 載入失敗的資料；與功能暫停分開，匯率一時抓不到不算官方改版 */
  readDataFailures(): readonly PageDataFailure[];
  /** `error` 為 null 表示載入成功，解除先前的失敗 */
  setDataFailure(id: PageDataId, error: unknown): void;
  subscribe(listener: () => void): () => void;
}

const MAX_DETAIL_LENGTH = 200;

/** 擴充更新或重新載入後，舊頁面的 chrome API 全部失效；這不是官方改版，重新整理即可 */
export function isExtensionContextInvalidated(error: unknown): boolean {
  return error instanceof Error && error.message.includes('Extension context invalidated');
}

function describeError(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  // 錯誤訊息可能帶網址或 API 路徑，裡面有搜尋條件，不放進診斷資訊
  return text
    .replace(/(?:https?:\/\/|\/api\/|\/trade2?\/)\S+/g, '<url>')
    .slice(0, MAX_DETAIL_LENGTH);
}

export function createPageFeatureHealth(): PageFeatureHealth {
  let errors: readonly PageFeatureIssue[] = [];
  let missing: readonly PageFeatureIssue[] = [];
  let issues: readonly PageFeatureIssue[] = [];
  let working: {
    readonly pageKind: TradePageKind | null;
    readonly features: ReadonlySet<PageFeatureId>;
  } = { pageKind: null, features: new Set() };
  let workingEverywhere: ReadonlySet<PageFeatureId> = new Set();
  let dataFailures: readonly PageDataFailure[] = [];
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const readWorking = (pageKind: TradePageKind): ReadonlySet<PageFeatureId> =>
    working.pageKind === pageKind
      ? new Set([...workingEverywhere, ...working.features])
      : workingEverywhere;

  const publish = () => {
    const failed = new Set(errors.map((issue) => issue.feature));
    issues = [...errors, ...missing.filter((issue) => !failed.has(issue.feature))];
    notify();
  };

  return {
    read: () => issues,
    reportError(feature, error) {
      if (errors.some((issue) => issue.feature === feature)) return;
      errors = [...errors, { feature, reason: 'error', detail: describeError(error) }];
      publish();
    },
    setMissing(next) {
      const key = (list: readonly { feature: string; detail: string }[]) =>
        list.map((item) => `${item.feature}:${item.detail}`).join('|');
      if (key(next) === key(missing)) return;
      missing = next.map(({ feature, detail }) => ({
        feature,
        reason: 'missing',
        detail,
      }));
      publish();
    },
    readWorking,
    reportWorking(pageKind, features) {
      const known =
        pageKind === null
          ? workingEverywhere
          : working.pageKind === pageKind
            ? working.features
            : new Set<PageFeatureId>();
      if (features.every((feature) => known.has(feature))) return;
      const next = new Set([...known, ...features]);
      if (pageKind === null) workingEverywhere = next;
      else working = { pageKind, features: next };
      notify();
    },
    readDataFailures: () => dataFailures,
    setDataFailure(id, error) {
      const current = dataFailures.find((failure) => failure.id === id);
      const detail = error === null ? undefined : describeError(error);
      if (current?.detail === detail) return;
      const others = dataFailures.filter((failure) => failure.id !== id);
      dataFailures = detail === undefined ? others : [...others, { id, detail }];
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** content script 內共用的單一實例（側邊欄與頁內功能在同一個 isolated world） */
export const pageFeatureHealth = createPageFeatureHealth();

/** 重複執行的功能連續失敗幾次就停用；單次失敗可能只是官方正在重繪 */
const MAX_CONSECUTIVE_FAILURES = 3;

export interface FeatureRunOptions {
  /** 停用時移除這個功能已經放進頁面的東西 */
  cleanup?: () => void;
  /** 同一功能有多個觸發時機時分開計數，避免其中一個成功蓋掉另一個的持續失敗 */
  step?: string;
}

export interface FeatureGuard {
  /**
   * 執行會重複觸發的工作：出錯不外拋，同一步驟連續失敗達上限後停用整個功能並執行 `cleanup`。
   * 已停用的功能直接略過。
   */
  run(feature: PageFeatureId, action: () => void, options?: FeatureRunOptions): void;
  runAsync(
    feature: PageFeatureId,
    action: () => Promise<void> | void,
    options?: FeatureRunOptions,
  ): Promise<void>;
  /** 執行只做一次的安裝：出錯立即記錄並回傳 undefined；擴充已被重新載入時照樣拋出 */
  install<T>(feature: PageFeatureId, action: () => T): T | undefined;
}

export function createFeatureGuard(health: PageFeatureHealth = pageFeatureHealth): FeatureGuard {
  const failures = new Map<string, number>();
  const suspended = new Set<PageFeatureId>();

  const stepKey = (feature: PageFeatureId, { step = '' }: FeatureRunOptions) =>
    `${feature}/${step}`;

  const fail = (feature: PageFeatureId, error: unknown, options: FeatureRunOptions) => {
    if (suspended.has(feature) || isExtensionContextInvalidated(error)) return;
    console.error(`[PoeXD] 頁內功能「${feature}」執行失敗:`, error);
    const key = stepKey(feature, options);
    const count = (failures.get(key) ?? 0) + 1;
    failures.set(key, count);
    if (count < MAX_CONSECUTIVE_FAILURES) return;
    suspended.add(feature);
    health.reportError(feature, error);
    try {
      options.cleanup?.();
    } catch (cleanupError) {
      console.error(`[PoeXD] 停用「${feature}」時清理失敗:`, cleanupError);
    }
  };

  return {
    run(feature, action, options = {}) {
      if (suspended.has(feature)) return;
      try {
        action();
        failures.delete(stepKey(feature, options));
      } catch (error) {
        fail(feature, error, options);
      }
    },
    async runAsync(feature, action, options = {}) {
      if (suspended.has(feature)) return;
      try {
        await action();
        failures.delete(stepKey(feature, options));
      } catch (error) {
        fail(feature, error, options);
      }
    },
    install(feature, action) {
      try {
        return action();
      } catch (error) {
        if (isExtensionContextInvalidated(error)) throw error;
        console.error(`[PoeXD] 頁內功能「${feature}」安裝失敗:`, error);
        health.reportError(feature, error);
        return undefined;
      }
    },
  };
}
