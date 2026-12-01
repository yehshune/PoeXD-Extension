/**
 * Similar Item Search（找相似，ADR-0020）在市集頁的工作階段：面板的狀態都在這裡。
 *
 * 從結果列開啟 → 依 Source Item 建立草稿 → 使用者按開始 → 執行搜尋，每一批結果交給
 * MAIN world 變成官方 store 的合成 search → 分頁切換批次 → 回到我的搜尋或關閉面板時移除合成 search。
 * 使用者按官方「搜尋」時停止執行，並移除剩下的合成 search。草稿不寫進儲存（ADR-0008）。
 */
import type { RpcOutcome } from '@/utils/cross-world-rpc';
import {
  baseCurrencyOf,
  buildParetoChart,
  createSimilarSearchDraft,
  nextFieldSortDirection,
  orderByField,
  orderBySimilarity,
  runDeeperSimilarSearch,
  listingPriceIn,
  runSimilarSearch,
  relaxedSoftFloors,
  REFERENCE_TIER_LIMIT,
  withLadderTiers,
  sameCurrencyConverter,
  scoreCandidate,
  type CraftPlanner,
  type CurrencyConverter,
  type FetchedResult,
  type ParetoChartData,
  type ResultFieldSort,
  type SimilarBatch,
  type SimilarPriceAxis,
  type SimilarRunContinuation,
  type SimilarRunDeps,
  type SimilarRunResult,
  type SimilarSearchDraft,
  type SimilarSearchGoal,
  type SimilarSearchPhase,
  type SimilarSearchScope,
  type SimilarSortMode,
  type SimilarStopReason,
  type TierLadder,
  type WeaponModePreference,
} from '@/utils/similar-item-search';
import {
  SIMILAR_SEARCH_LOCAL_ID_PREFIX,
  SIMILAR_SEARCH_MISSING,
  type SimilarBatchItem,
  type SimilarReorderRequest,
  type SimilarRestoreRequest,
  type SimilarRestoreResponse,
  type SimilarShowBatchRequest,
  type SimilarShowBatchResponse,
} from '@/utils/similar-search-rpc';
import { markSimilarSearchId, setSimilarBatchActive } from '@/utils/similar-search-ids';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeResultCache } from '@/utils/trade-result-cache';
import type { DisposableSimilarTransport } from './similar-search-transport';

export const HOME_BATCH_KEY = 'home';

export type SimilarSessionPhase = 'editing' | 'running' | 'done';

export interface SimilarPanelAnchor {
  top: number;
  left: number;
  bottom: number;
  right: number;
  /** 觸發來源位於側邊欄時貼齊側邊欄外側（ADR-0020）；預設為結果列上下展開 */
  placement?: 'row' | 'sidebar';
}

export interface SimilarSessionState {
  open: boolean;
  anchor?: SimilarPanelAnchor;
  sourceName?: string;
  draft?: SimilarSearchDraft;
  /** 草稿是否已偏離初始推導狀態（供顯示「重設條件」） */
  draftModified: boolean;
  phase: SimilarSessionPhase;
  progress?: {
    search: number;
    maxSearches: number;
    phase: SimilarSearchPhase;
    priceMin?: number;
    priceMax?: number;
  };
  batches: SimilarBatch[];
  /** 顯示中的批次；`home` 是使用者自己的搜尋 */
  activeKey: string;
  reason?: SimilarStopReason;
  /** 官方搜尋取代了找相似的結果 */
  replaced: boolean;
  dropped: string[];
  /** 是否提供性價比／價格排序（國際服且匯率可用時提供，與結果列價格換算設定解綁） */
  priceOrderAvailable: boolean;
  /** 彙整批次的排序方式（相似度／性價比／價格） */
  sortMode: SimilarSortMode;
  /** 各批次目前套用的官方欄位排序（點結果列上的官方排序欄位，本地排序）；沒有時依批次預設順序 */
  fieldSorts: Readonly<Record<string, ResultFieldSort>>;
  /** 是否有值得補查的價位缺口或放寬空間，供面板顯示「深入搜尋」 */
  canSearchDeeper: boolean;
  /** 2D 價格 vs 相似度散佈圖與 Pareto 前緣資料（帶價結果 ≥ 2 筆時提供） */
  paretoChart?: ParetoChartData;
  /** 草稿詞綴的階級表（由 mods-tiers.json 非同步推導），供面板的階級選單使用 */
  tierLadders: Readonly<Record<string, TierLadder>>;
}

export interface SimilarSessionPreferences {
  tolerance: number;
  scope: SimilarSearchScope;
  goal?: SimilarSearchGoal;
  weaponMode: WeaponModePreference;
  /** 防具是否比較防禦屬性；省略時比較 */
  compareDefences?: boolean;
}

export interface SimilarSessionRpc {
  show(request: SimilarShowBatchRequest): Promise<RpcOutcome<SimilarShowBatchResponse>>;
  activate(localId: string): Promise<RpcOutcome<null>>;
  reorder?(request: SimilarReorderRequest): Promise<RpcOutcome<null>>;
  restore(request: SimilarRestoreRequest): Promise<RpcOutcome<SimilarRestoreResponse>>;
}

export interface SimilarSessionDeps {
  version: PoeVersion;
  cache: TradeResultCache;
  getLeague(): string | undefined;
  loadEnglishStats(): Promise<(statId: string) => string | undefined>;
  /** 頁面目前的販售狀態（`securable`、`available`…） */
  readStatus(): Promise<string | undefined>;
  readPreferences(): SimilarSessionPreferences;
  savePreferences?: (patch: Partial<SimilarSessionPreferences>) => void;
  /**
   * 可換算價格時回傳換算成神聖石的通貨換算 seam（標價與 Craft Plan 成本共用）；
   * 不支援或沒有匯率時回傳 undefined
   */
  loadPriceInDivine?: (league: string) => Promise<CurrencyConverter | undefined>;
  /**
   * 可換算價格時回傳換算成官方基準通貨（PoE1 混沌石／PoE2 崇高石）的通貨換算 seam，
   * 用於預算階梯、市場權重與 Pareto 圖
   */
  loadPriceInBase?: (league: string) => Promise<CurrencyConverter | undefined>;
  /**
   * PoE 1 的 CraftPlanner（依 `mods-tiers.json` 的工藝台池）；載入失敗或沒有資料時回傳 undefined，執行照常、不加工。
   * PoE 2 不會呼叫。
   */
  loadCraftPlanner?: (
    draft: SimilarSearchDraft,
    englishStatText: (statId: string) => string | undefined,
    source: Record<string, unknown> | undefined,
  ) => Promise<CraftPlanner | undefined>;
  /**
   * 建立草稿前補齊 Source Item（例如 PoB 裝備沒有官方武器數值時，以基底推算 DPS）；
   * 失敗時沿用原物品
   */
  prepareSource?: (item: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** 依 mods-tiers 計算草稿各詞綴的階級表 */
  loadTierLadders?: (draft: SimilarSearchDraft) => Promise<Record<string, TierLadder>>;
  /** 將畫面捲動並高亮對應的官方結果列（供 Pareto 散佈圖點擊定位） */
  locateResult?: (id: string) => boolean;
  createTransport(league: string): DisposableSimilarTransport;
  rpc: SimilarSessionRpc;
  notify(message: string, tone: 'default' | 'error'): void;
  translate(key: 'notEligible' | 'renderFailed'): string;
  now?: () => number;
}

const INITIAL_STATE: SimilarSessionState = {
  open: false,
  draftModified: false,
  phase: 'editing',
  batches: [],
  activeKey: HOME_BATCH_KEY,
  replaced: false,
  dropped: [],
  priceOrderAvailable: false,
  // 買家通常要「夠像又便宜」：預設性價比；沒有匯率時開始搜尋會退回純相似度
  sortMode: 'value',
  fieldSorts: {},
  canSearchDeeper: false,
  tierLadders: {},
};

/** 沒有官方欄位排序：寫到合成 search 讓官方不顯示排序箭頭 */
const NO_OFFICIAL_SORT = {};

function withoutKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  if (!Object.hasOwn(record, key)) return { ...record };
  return Object.fromEntries(Object.entries(record).filter(([candidate]) => candidate !== key));
}

const localIdOf = (key: string): string => `${SIMILAR_SEARCH_LOCAL_ID_PREFIX}${key}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function nameOf(item: unknown): string {
  if (!isRecord(item)) return '';
  return [item.name, item.typeLine]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(' ');
}

/** 草稿目前的武器比較偏好：不比較時是 `none` */
const weaponModePreferenceOf = (draft: SimilarSearchDraft): WeaponModePreference | undefined =>
  draft.propertiesOff ? 'none' : draft.weaponMode;

/** 開啟時的偏好是否本來就要求不比較（武器 `none`、防具 `compareDefences: false`） */
const prefersCompareOff = (
  draft: SimilarSearchDraft,
  prefs: Pick<SimilarSessionPreferences, 'weaponMode' | 'compareDefences'>,
): boolean => (draft.weaponMode ? prefs.weaponMode === 'none' : prefs.compareDefences === false);

function draftEquals(left: SimilarSearchDraft, right: SimilarSearchDraft): boolean {
  if (
    left.scope !== right.scope ||
    left.goal !== right.goal ||
    left.tolerance !== right.tolerance ||
    left.weaponMode !== right.weaponMode ||
    left.propertiesOff !== right.propertiesOff ||
    left.budget?.max !== right.budget?.max ||
    left.budget?.currency !== right.budget?.currency ||
    left.stats.length !== right.stats.length ||
    left.properties.length !== right.properties.length
  ) {
    return false;
  }
  for (let i = 0; i < left.stats.length; i += 1) {
    const a = left.stats[i];
    const b = right.stats[i];
    if (
      a.key !== b.key ||
      a.role !== b.role ||
      a.domain !== b.domain ||
      a.threshold !== b.threshold ||
      a.limit !== b.limit ||
      a.customized !== b.customized
    ) {
      return false;
    }
  }
  for (let i = 0; i < left.properties.length; i += 1) {
    const a = left.properties[i];
    const b = right.properties[i];
    if (
      a.id !== b.id ||
      a.enabled !== b.enabled ||
      a.threshold !== b.threshold ||
      a.limit !== b.limit ||
      a.customized !== b.customized
    ) {
      return false;
    }
  }
  return true;
}

export class SimilarSearchSession {
  private state: SimilarSessionState = INITIAL_STATE;
  private readonly listeners = new Set<(state: SimilarSessionState) => void>();
  private controller?: AbortController;
  private transport?: DisposableSimilarTransport;
  private englishStatText?: (statId: string) => string | undefined;
  private homeLocalId?: string;
  private sourceLeague?: string;
  private runLeague?: string;
  private initialDraft?: SimilarSearchDraft;
  /** 目前面板的 Source Item（CraftPlanner 依它放寬局部武器 / 防具屬性下限） */
  private sourceItem?: Record<string, unknown>;
  /** 換算成神聖石的通貨換算 seam（沒有匯率時為 undefined） */
  private convertToDivine?: CurrencyConverter;
  /** 換算成官方基準通貨的通貨換算 seam（沒有匯率時為 undefined） */
  private convertToBase?: CurrencyConverter;
  /** 這次執行的 PoE 1 CraftPlanner（PoE 2 或載入失敗時為 undefined） */
  private craftPlanner?: CraftPlanner;
  /** 沒有匯率時，取回的帶價物品中過半的通貨（同幣別價格軸；判定後本次執行不再變動） */
  private sameCurrency?: string;
  private continuation?: SimilarRunContinuation;
  /** 這次執行依取得順序去重後的全部候選物品，切換排序模式時從同一份基準重排 */
  private readonly fetchedEntries = new Map<string, FetchedResult>();
  /** 這次執行第一個官方 search id；依 Similarity 排序的那一批沒有自己的 id，用它換藏身處 token */
  private runSearchId?: string;
  private runToken = 0;
  private draftToken = 0;
  /** 分離分頁切換與排序的遞增序號，避免快速連點時舊回應覆寫較新切換或中斷排序退回 */
  private activateToken = 0;
  private sortToken = 0;
  /** 最後一次經官方 store RPC 確認的狀態（作為失敗回滾基準與 ADR-0020 Decision 8 守衛） */
  private committedActiveKey: string = HOME_BATCH_KEY;
  /** 初始草稿的「不比」是依物品自動判斷（不是偏好） */
  private initialPropertiesOffAuto = false;
  private committedSortMode: SimilarSortMode = 'similarity';
  private committedSimilarityBatch?: SimilarBatch;

  constructor(private readonly deps: SimilarSessionDeps) {}

  getState(): SimilarSessionState {
    return this.state;
  }

  subscribe(listener: (state: SimilarSessionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * 同步合成批次啟用旗標（ADR-0020 Decision 8）：
   * - 切進合成批次時提早暫停結果看板與排序（activeView 立即生效）。
   * - 切回使用者搜尋時須待官方 store 確認離開合成批次（committedActiveKey === HOME_BATCH_KEY）才恢復。
   */
  private syncSimilarBatchActive(): void {
    setSimilarBatchActive(
      this.committedActiveKey !== HOME_BATCH_KEY || this.activeView() !== undefined,
    );
  }

  private setState(patch: Partial<SimilarSessionState>): void {
    this.state = { ...this.state, ...patch };
    this.syncSimilarBatchActive();
    this.listeners.forEach((listener) => listener(this.state));
  }

  /** 正在顯示的批次與它的英文 stat 寫法（列標記用）；顯示使用者的搜尋時為 undefined */
  activeView() {
    const batch = this.state.batches.find((candidate) => candidate.key === this.state.activeKey);
    if (!batch || !this.state.draft || !this.englishStatText) return undefined;
    return { batch, draft: this.state.draft, englishStatText: this.englishStatText };
  }

  private async prepareSource(item: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.deps.prepareSource) return item;
    try {
      return await this.deps.prepareSource(item);
    } catch (error) {
      // 推算只是補強：失敗時照原物品找相似（武器沒有 DPS 可比）
      console.warn('[PoeXD] 無法推算來源物品的武器數值，改用原物品', error);
      return item;
    }
  }

  /** 從結果列開啟；物品不適用時提示並回傳 false */
  async open(resultId: string, anchor: SimilarPanelAnchor): Promise<boolean> {
    const cached = this.deps.cache.get(resultId);
    return this.openItem(cached?.item, anchor, cached?.league);
  }

  /** 從釘選物品或結果看板開啟：直接用物品 JSON 當 Source Item */
  async openItem(raw: unknown, anchor: SimilarPanelAnchor, league?: string): Promise<boolean> {
    if (!isRecord(raw)) return false;
    await this.reset();
    const item = await this.prepareSource(raw);
    this.englishStatText ??= await this.deps.loadEnglishStats();
    const prefs = this.deps.readPreferences();
    const status = await this.deps.readStatus().catch(() => undefined);
    const draft = createSimilarSearchDraft(item, {
      version: this.deps.version,
      englishStatText: this.englishStatText,
      tolerance: prefs.tolerance,
      scope: prefs.scope,
      ...(prefs.goal ? { goal: prefs.goal } : {}),
      weaponMode: prefs.weaponMode,
      ...(prefs.compareDefences !== undefined ? { compareDefences: prefs.compareDefences } : {}),
      ...(status ? { status } : {}),
    });
    if (!draft) {
      this.deps.notify(this.deps.translate('notEligible'), 'default');
      return false;
    }
    const itemLeague =
      typeof item.league === 'string' && item.league.trim() ? item.league : undefined;
    this.sourceLeague = league ?? itemLeague;
    this.runLeague = undefined;
    this.initialDraft = draft;
    this.initialPropertiesOffAuto =
      Boolean(draft.propertiesOff) && !prefersCompareOff(draft, prefs);
    this.sourceItem = item;
    this.convertToDivine = undefined;
    this.convertToBase = undefined;
    this.sameCurrency = undefined;
    this.continuation = undefined;
    this.committedActiveKey = HOME_BATCH_KEY;
    this.committedSortMode = 'similarity';
    this.committedSimilarityBatch = undefined;
    this.fetchedEntries.clear();
    this.setState({
      ...INITIAL_STATE,
      open: true,
      anchor,
      draft,
      draftModified: false,
      sourceName: nameOf(item),
    });
    const draftToken = ++this.draftToken;
    if (this.deps.loadTierLadders) {
      void this.deps
        .loadTierLadders(draft)
        .then((ladders) => {
          if (draftToken !== this.draftToken || !this.state.open) return;
          // PoB 裝備沒有詞綴階級：以階級表補上，並比照市集物品不帶入低階隨機詞綴（使用者還沒改過時才套用）
          const tiered = this.state.draft
            ? withLadderTiers(this.state.draft, ladders, REFERENCE_TIER_LIMIT[this.deps.version])
            : undefined;
          if (
            tiered &&
            tiered !== this.state.draft &&
            !this.state.draftModified &&
            this.state.phase === 'editing'
          ) {
            this.initialDraft = tiered;
            this.setState({ tierLadders: ladders, draft: tiered });
          } else {
            this.setState({ tierLadders: ladders });
          }
        })
        .catch((error: unknown) => {
          // 階級表只是輔助：失敗時面板仍可手動輸入門檻
          console.warn('[PoeXD] 無法載入階級表，找相似改用手動門檻', error);
        });
    }
    return true;
  }

  updateDraft(update: (draft: SimilarSearchDraft) => SimilarSearchDraft): void {
    const prev = this.state.draft;
    if (!prev || this.state.phase === 'running') return;
    const next = update(prev);
    const draftModified = this.initialDraft ? !draftEquals(next, this.initialDraft) : false;
    this.continuation = undefined;
    this.setState({ draft: next, draftModified, canSearchDeeper: false });
    this.syncDraftPreferences(prev, next);
  }

  /** 將草稿還原成剛開啟此物品時的初始條件 */
  resetDraft(): void {
    if (!this.initialDraft || this.state.phase === 'running') return;
    const prev = this.state.draft;
    const next = this.initialDraft;
    this.continuation = undefined;
    this.setState({ draft: next, draftModified: false, canSearchDeeper: false });
    // 初始的「不比」是依物品自動判斷時不是使用者的選擇，重設不寫回比較偏好
    if (prev) this.syncDraftPreferences(prev, next, !this.initialPropertiesOffAuto);
  }

  private syncDraftPreferences(
    prev: SimilarSearchDraft,
    next: SimilarSearchDraft,
    syncComparison = true,
  ): void {
    const patch: Partial<SimilarSessionPreferences> = {};
    if (next.tolerance !== prev.tolerance) patch.tolerance = next.tolerance;
    if (next.scope !== prev.scope) patch.scope = next.scope;
    if (next.goal !== prev.goal) patch.goal = next.goal;
    if (syncComparison && next.weaponMode) {
      const mode = weaponModePreferenceOf(next);
      if (mode !== weaponModePreferenceOf(prev)) patch.weaponMode = mode;
    } else if (syncComparison && Boolean(next.propertiesOff) !== Boolean(prev.propertiesOff)) {
      patch.compareDefences = !next.propertiesOff;
    }
    if (Object.keys(patch).length > 0) this.deps.savePreferences?.(patch);
  }

  /** 停止進行中的搜尋並保留已找到的批次（仍會彙整已取得的結果） */
  stop(): void {
    if (this.state.phase !== 'running') return;
    this.controller?.abort();
  }

  /** 新的一次執行：先移除上一次的合成 search */
  async start(): Promise<void> {
    const draft = this.state.draft;
    const league = this.deps.getLeague() ?? this.sourceLeague;
    if (!draft || !league || this.state.phase === 'running' || !this.englishStatText) return;
    await this.removeBatches();
    const token = ++this.runToken;
    this.activateToken += 1;
    this.sortToken += 1;
    const controller = new AbortController();
    this.controller = controller;
    this.transport?.dispose();
    this.transport = this.deps.createTransport(league);
    this.runSearchId = undefined;
    this.runLeague = league;
    this.continuation = undefined;
    this.committedActiveKey = HOME_BATCH_KEY;
    this.committedSimilarityBatch = undefined;
    this.fetchedEntries.clear();
    this.sameCurrency = undefined;
    this.setState({
      phase: 'running',
      batches: [],
      fieldSorts: {},
      activeKey: HOME_BATCH_KEY,
      replaced: false,
      reason: undefined,
      dropped: [],
      progress: undefined,
      canSearchDeeper: false,
      paretoChart: undefined,
    });
    const englishStatText = this.englishStatText;
    const [convertToDivine, convertToBase, craftPlanner] = await Promise.all([
      this.deps.loadPriceInDivine?.(league).catch(() => undefined),
      this.deps.loadPriceInBase?.(league).catch(() => undefined),
      this.deps.version === 'poe1'
        ? this.deps
            .loadCraftPlanner?.(draft, englishStatText, this.sourceItem)
            .catch((error: unknown) => {
              // 載入失敗只影響 Craft Plan：記錄後照常執行、不加工
              console.warn('[PoeXD] 無法載入 CraftPlanner，本次找相似不加工', error);
              return undefined;
            })
        : undefined,
    ]);
    if (token !== this.runToken) return;
    this.convertToDivine = convertToDivine;
    this.convertToBase = convertToBase;
    this.craftPlanner = craftPlanner;
    const priceOrderAvailable = Boolean(convertToDivine);
    const sortMode: SimilarSortMode = priceOrderAvailable ? this.state.sortMode : 'similarity';
    this.committedSortMode = sortMode;
    this.setState({ priceOrderAvailable, sortMode });
    await this.executeRun(token, league, sortMode, controller.signal, (deps) =>
      runSimilarSearch(draft, deps),
    );
  }

  /** 手動深入搜尋：保留既有批次，補查價位缺口或再放寬一階並更新彙整排序批次 */
  async searchDeeper(): Promise<void> {
    const draft = this.state.draft;
    const continuation = this.continuation;
    const league = this.runLeague ?? this.deps.getLeague() ?? this.sourceLeague;
    if (
      !draft ||
      !continuation ||
      !league ||
      !this.englishStatText ||
      this.state.phase !== 'done' ||
      !this.state.canSearchDeeper
    ) {
      return;
    }
    const token = ++this.runToken;
    this.activateToken += 1;
    this.sortToken += 1;
    const controller = new AbortController();
    this.controller = controller;
    this.transport ??= this.deps.createTransport(league);
    this.setState({
      phase: 'running',
      reason: undefined,
      progress: undefined,
      canSearchDeeper: false,
    });
    await this.executeRun(token, league, this.state.sortMode, controller.signal, (deps) =>
      runDeeperSimilarSearch(draft, continuation, deps),
    );
  }

  /** 共用的搜尋執行管線：處理快取寫入、進度事件、批次串列顯示與結束收尾 */
  private async executeRun(
    token: number,
    league: string,
    sortMode: SimilarSortMode,
    signal: AbortSignal,
    invoke: (deps: SimilarRunDeps) => Promise<SimilarRunResult>,
  ): Promise<void> {
    if (!this.transport || !this.englishStatText) return;
    let queue = Promise.resolve();
    const result = await invoke({
      transport: this.transport,
      englishStatText: this.englishStatText,
      sortMode,
      ...(this.convertToDivine
        ? {
            priceInDivine: listingPriceIn(this.convertToDivine),
            convertToDivine: this.convertToDivine,
          }
        : {}),
      ...(this.convertToBase ? { priceInBase: listingPriceIn(this.convertToBase) } : {}),
      ...(this.craftPlanner ? { craftPlanner: this.craftPlanner } : {}),
      ...(this.state.draft && this.state.tierLadders
        ? { softFloors: relaxedSoftFloors(this.state.draft, this.state.tierLadders) }
        : {}),
      signal,
      ...(this.deps.now ? { now: this.deps.now } : {}),
      remember: (results, searchId) => {
        results.forEach((entry) => {
          if (!this.fetchedEntries.has(entry.id)) this.fetchedEntries.set(entry.id, entry);
        });
        this.deps.cache.ingestBatch(results, {
          sourceSearchId: searchId,
          league,
          preserveExistingSourceSearchId: true,
        });
      },
      onEvent: (event) => {
        if (token !== this.runToken) return;
        if (event.type === 'searching') {
          this.setState({
            progress: {
              search: event.search,
              maxSearches: event.maxSearches,
              phase: event.phase,
              ...(event.priceMin !== undefined ? { priceMin: event.priceMin } : {}),
              ...(event.priceMax !== undefined ? { priceMax: event.priceMax } : {}),
            },
          });
        } else if (event.type === 'batch') {
          this.adoptPriceAxis(event.priceAxis);
          this.runSearchId ??= event.batch.searchId;
          // 每一批的官方 search id 都要讓結果看板略過（官方會用它換藏身處 token）
          if (event.batch.searchId) markSimilarSearchId(event.batch.searchId);
          queue = queue.then(() => this.showBatch(event.batch, league, token));
        }
      },
    });
    await queue;
    if (token !== this.runToken) return;
    this.continuation = result.continuation;
    this.adoptPriceAxis(result.priceAxis);
    this.setState({
      phase: 'done',
      reason: result.reason,
      dropped: result.dropped.length > 0 ? result.dropped : this.state.dropped,
      progress: undefined,
      canSearchDeeper: result.canSearchDeeper,
    });
  }

  /** 切換彙整批次的排序方式（相似度／性價比／價格）；樂觀更新 UI，優先原地重排並於失敗時退回完整寫入 */
  async setSortMode(mode: SimilarSortMode): Promise<void> {
    if (
      (mode !== 'similarity' && !this.state.priceOrderAvailable) ||
      !this.state.draft ||
      !this.englishStatText ||
      this.state.phase === 'running'
    ) {
      return;
    }
    const existing = this.state.batches.find((batch) => batch.kind === 'similarity');
    const hasFieldSort = existing ? Object.hasOwn(this.state.fieldSorts, existing.key) : false;
    if (mode === this.state.sortMode && !hasFieldSort) {
      if (existing && this.state.activeKey !== existing.key) {
        await this.activate(existing.key);
      }
      return;
    }
    const league = this.runLeague ?? this.deps.getLeague() ?? this.sourceLeague;
    if (!existing || !league) {
      this.setState({ sortMode: mode });
      return;
    }
    const baseEntries =
      this.fetchedEntries.size > 0
        ? [...this.fetchedEntries.values()]
        : existing.results.map((item) => item.entry);
    const ordering = this.convertToDivine ?? this.sameCurrencyConvert();
    // 沿用執行流程已算好的分數與 Craft Plan（加工後的 Similarity 與 Effective Cost）；
    // 批次沒收錄的候選物品（例如新批次寫入失敗）同樣以 CraftPlanner 加工後的狀態補算
    const scoredById = new Map(existing.results.map((item) => [item.id, item]));
    const draft = this.state.draft;
    const englishStatText = this.englishStatText;
    const craftPlanner = this.craftPlanner;
    const results = orderBySimilarity(draft, baseEntries, {
      englishStatText,
      sortMode: mode,
      ...(ordering ? { priceOf: listingPriceIn(ordering), convertCost: ordering } : {}),
      evaluate: (entry) =>
        scoredById.get(entry.id) ??
        scoreCandidate(draft, entry, {
          englishStatText,
          ...(craftPlanner ? { craftPlanner } : {}),
        }),
    });
    const updated: SimilarBatch = { ...existing, results };
    const nextBatches = this.state.batches.map((batch) =>
      batch.key === updated.key ? updated : batch,
    );
    const previousFieldSorts = this.state.fieldSorts;
    const sortToken = ++this.sortToken;
    const activateToken = ++this.activateToken;
    const localId = localIdOf(updated.key);
    // 在寫入官方 store 前先標記合成批次啟用，並立即樂觀更新面板狀態讓按鈕即時回饋
    setSimilarBatchActive(true);
    const reorderPromise =
      this.deps.rpc.reorder && updated.results.length > 0
        ? this.deps.rpc.reorder({
            localId,
            resultIds: updated.results.map((item) => item.id),
            sort: NO_OFFICIAL_SORT,
          })
        : undefined;
    this.setState({
      batches: nextBatches,
      activeKey: updated.key,
      sortMode: mode,
      fieldSorts: withoutKey(previousFieldSorts, updated.key),
      paretoChart: this.computeParetoForBatch(updated),
    });

    let ok = false;
    if (reorderPromise) {
      const reorderOutcome = await reorderPromise;
      if (sortToken !== this.sortToken) return;
      ok = reorderOutcome.ok;
    }
    // 若使用者未切走分頁且 reorder 不可用或失敗，自動退回完整 show-batch
    if (!ok && activateToken === this.activateToken) {
      const showOutcome = await this.deps.rpc.show({
        localId,
        realm: this.deps.version === 'poe2' ? 'poe2' : 'pc',
        league,
        searchId: updated.searchId ?? this.runSearchId ?? updated.key,
        items: updated.results.map((result) => result.entry as unknown as SimilarBatchItem),
        total: updated.total,
        inexact: updated.inexact,
        sort: NO_OFFICIAL_SORT,
      });
      if (sortToken !== this.sortToken) return;
      ok = showOutcome.ok;
    }
    if (ok) {
      this.committedSortMode = mode;
      this.committedSimilarityBatch = updated;
      if (activateToken === this.activateToken) {
        this.committedActiveKey = updated.key;
        this.syncSimilarBatchActive();
      }
      return;
    }
    // 失敗時以最後已確認狀態回滾（若使用者已切往其他分頁，不搶回 activeKey）
    const rolledBatches = this.committedSimilarityBatch
      ? this.state.batches.map((batch) =>
          batch.key === updated.key ? this.committedSimilarityBatch! : batch,
        )
      : this.state.batches;
    if (activateToken === this.activateToken) {
      const fallbackKey = this.committedActiveKey;
      const fallbackBatch =
        fallbackKey === HOME_BATCH_KEY
          ? undefined
          : rolledBatches.find((batch) => batch.key === fallbackKey);
      this.setState({
        batches: rolledBatches,
        activeKey: fallbackKey,
        sortMode: this.committedSortMode,
        fieldSorts: previousFieldSorts,
        paretoChart: this.computeParetoForBatch(fallbackBatch),
      });
    } else {
      this.setState({
        batches: rolledBatches,
        sortMode: this.committedSortMode,
        fieldSorts: previousFieldSorts,
      });
    }
    this.deps.notify(this.deps.translate('renderFailed'), 'error');
  }

  /**
   * 使用者點了結果列上的官方排序欄位（`data-field`）：不讓官方重新搜尋，改以已取得的物品 JSON
   * 在本地排序顯示中的合成批次，並把官方 `sort` 寫到合成 search 讓排序箭頭一致。
   * 同欄位再點一次反向；搜尋進行中或顯示使用者自己的搜尋時不處理。
   */
  async sortActiveByField(field: string): Promise<void> {
    if (this.state.phase === 'running') return;
    const batch = this.state.batches.find((candidate) => candidate.key === this.state.activeKey);
    const league = this.runLeague ?? this.deps.getLeague() ?? this.sourceLeague;
    if (!batch || batch.results.length === 0 || !league) return;
    const fieldSort: ResultFieldSort = {
      field,
      direction: nextFieldSortDirection(field, this.state.fieldSorts[batch.key]),
    };
    const axis = this.convertToBase ?? this.sameCurrencyConvert();
    const results = orderByField(
      batch.results,
      (result) => result.entry,
      fieldSort,
      axis ? { priceOf: listingPriceIn(axis) } : {},
    );
    const updated: SimilarBatch = { ...batch, results };
    const previousBatches = this.state.batches;
    const previousFieldSorts = this.state.fieldSorts;
    const sortToken = ++this.sortToken;
    const localId = localIdOf(batch.key);
    const officialSort = { [field]: fieldSort.direction };
    this.setState({
      batches: previousBatches.map((candidate) =>
        candidate.key === updated.key ? updated : candidate,
      ),
      fieldSorts: { ...previousFieldSorts, [batch.key]: fieldSort },
    });

    let ok = false;
    if (this.deps.rpc.reorder) {
      const outcome = await this.deps.rpc.reorder({
        localId,
        resultIds: results.map((result) => result.id),
        sort: officialSort,
      });
      if (sortToken !== this.sortToken) return;
      ok = outcome.ok;
    }
    if (!ok) {
      const outcome = await this.deps.rpc.show({
        localId,
        realm: this.deps.version === 'poe2' ? 'poe2' : 'pc',
        league,
        searchId: updated.searchId ?? this.runSearchId ?? updated.key,
        items: results.map((result) => result.entry as unknown as SimilarBatchItem),
        total: updated.total,
        inexact: updated.inexact,
        sort: officialSort,
      });
      if (sortToken !== this.sortToken) return;
      ok = outcome.ok;
    }
    if (ok) {
      if (updated.kind === 'similarity') this.committedSimilarityBatch = updated;
      return;
    }
    this.setState({ batches: previousBatches, fieldSorts: previousFieldSorts });
    this.deps.notify(this.deps.translate('renderFailed'), 'error');
  }

  /**
   * 依目前檢視的批次決定是否提供 Pareto 散佈圖：
   * - 「依相似度」彙整批次：帶價結果 ≥ 2 筆即提供全局總覽。
   * - 單一批次：僅在該批次內帶價結果 ≥ 2 筆且存在實質價差（max > min × 1.05）時提供，
   *   避免純同價地板／外掃頁畫出無意義的垂直線；且只包含該批次自己的商品，確保點擊必可定位。
   * - 「我的搜尋」：不提供。
   */
  private computeParetoForBatch(batch: SimilarBatch | undefined): ParetoChartData | undefined {
    if (!batch || !this.state.draft) return undefined;
    const axis = this.convertToBase ?? this.sameCurrencyConvert();
    const chart = buildParetoChart(batch.results, {
      baseCurrency: this.sameCurrency ?? baseCurrencyOf(this.state.draft.version),
      ...(axis ? { priceInBase: listingPriceIn(axis), convertToBase: axis } : {}),
      ...(this.convertToDivine
        ? {
            priceInDivine: listingPriceIn(this.convertToDivine),
            convertToDivine: this.convertToDivine,
          }
        : {}),
    });
    if (!chart) return undefined;
    if (batch.kind !== 'similarity' && chart.maxAxisPrice <= chart.minAxisPrice * 1.05) {
      return undefined;
    }
    return chart;
  }

  /** 同幣別價格軸的換算 seam；還沒判定出過半通貨時回傳 undefined */
  private sameCurrencyConvert(): CurrencyConverter | undefined {
    return this.sameCurrency ? sameCurrencyConverter(this.sameCurrency) : undefined;
  }

  /**
   * 沿用執行流程判定的同幣別價格軸（與預算階梯的 `price.option` 同一種通貨），
   * 讓 Pareto 圖與價格排序在執行中就能使用。
   */
  private adoptPriceAxis(axis: SimilarPriceAxis | undefined): void {
    if (axis?.source !== 'same-currency' || this.sameCurrency === axis.currency) return;
    this.sameCurrency = axis.currency;
    if (!this.state.priceOrderAvailable) this.setState({ priceOrderAvailable: true });
  }

  private async showBatch(batch: SimilarBatch, league: string, token: number): Promise<void> {
    if (token !== this.runToken) return;
    // 在寫入官方 store 前先標記合成批次啟用，避免結果看板同步過濾的 MutationObserver 藏掉新列
    setSimilarBatchActive(true);
    const outcome = await this.deps.rpc.show({
      localId: localIdOf(batch.key),
      realm: this.deps.version === 'poe2' ? 'poe2' : 'pc',
      league,
      searchId: batch.searchId ?? this.runSearchId ?? batch.key,
      items: batch.results.map((result) => result.entry as unknown as SimilarBatchItem),
      total: batch.total,
      inexact: batch.inexact,
      sort: NO_OFFICIAL_SORT,
    });
    if (token !== this.runToken) {
      setSimilarBatchActive(this.activeView() !== undefined);
      return;
    }
    if (!outcome.ok) {
      setSimilarBatchActive(this.activeView() !== undefined);
      this.deps.notify(this.deps.translate('renderFailed'), 'error');
      return;
    }
    const previous = outcome.data.previousLocalId;
    if (
      this.homeLocalId === undefined &&
      previous &&
      !previous.startsWith(SIMILAR_SEARCH_LOCAL_ID_PREFIX)
    ) {
      this.homeLocalId = previous;
    }
    const existingIndex = this.state.batches.findIndex((candidate) => candidate.key === batch.key);
    const nextBatches =
      existingIndex >= 0
        ? this.state.batches.map((candidate, index) =>
            index === existingIndex ? batch : candidate,
          )
        : [...this.state.batches, batch];
    this.committedActiveKey = batch.key;
    if (batch.kind === 'similarity') {
      this.committedSimilarityBatch = batch;
      this.committedSortMode = this.state.sortMode;
    }
    this.setState({
      batches: nextBatches,
      fieldSorts: withoutKey(this.state.fieldSorts, batch.key),
      activeKey: batch.key,
      paretoChart: this.computeParetoForBatch(batch),
    });
  }

  /** 點擊 Pareto 散佈圖上的裝備點：若目前顯示的批次未含此物品則切到彙整分頁，再捲動高亮該官方結果列 */
  async locateResult(id: string): Promise<void> {
    if (!id || !this.deps.locateResult) return;
    const activeBatch = this.state.batches.find((batch) => batch.key === this.state.activeKey);
    const activeContainsId = activeBatch?.results.some((item) => item.id === id) ?? false;
    if (!activeContainsId) {
      const hasSimilarity = this.state.batches.some((batch) => batch.key === 'similarity');
      if (hasSimilarity && this.state.activeKey !== 'similarity') {
        await this.activate('similarity');
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    }
    this.deps.locateResult(id);
  }

  /**
   * 官方（清除、搜尋）移除了顯示中的合成 search：面板改回「我的搜尋」，結果看板不再當成找相似批次。
   * 批次與快取物品保留，之後切回該分頁時 `similar.activate` 回報不存在，改以快取物品重建。
   */
  handleSimilarSearchRemoved(localId: string): void {
    const removedKey = this.state.batches.find((batch) => localIdOf(batch.key) === localId)?.key;
    if (!removedKey || removedKey !== this.committedActiveKey) return;
    this.activateToken += 1;
    this.committedActiveKey = HOME_BATCH_KEY;
    this.setState({
      activeKey: HOME_BATCH_KEY,
      paretoChart: this.computeParetoForBatch(undefined),
    });
  }

  /**
   * 切換顯示中的批次；官方已在顯示這個分頁時不動作。
   * 被官方移除的批次 `similar.activate` 會回報不存在，改以快取物品重建。
   */
  async activate(key: string): Promise<void> {
    if (key === this.state.activeKey && key === this.committedActiveKey) return;
    const targetBatch =
      key === HOME_BATCH_KEY ? undefined : this.state.batches.find((batch) => batch.key === key);
    const targetLocalId =
      key === HOME_BATCH_KEY ? this.homeLocalId : targetBatch ? localIdOf(key) : undefined;
    if (!targetLocalId) return;
    const runToken = this.runToken;
    const token = ++this.activateToken;
    if (key !== HOME_BATCH_KEY) setSimilarBatchActive(true);
    const pending = this.deps.rpc.activate(targetLocalId);
    this.setState({
      activeKey: key,
      paretoChart: this.computeParetoForBatch(targetBatch),
    });
    let outcome: { ok: boolean; code?: string } = await pending;
    if (runToken !== this.runToken) return;
    if (
      !outcome.ok &&
      outcome.code === SIMILAR_SEARCH_MISSING &&
      targetBatch &&
      token === this.activateToken
    ) {
      outcome = await this.rebuildBatch(targetBatch);
      if (runToken !== this.runToken) return;
      if (token !== this.activateToken) {
        // 重建期間已切到別的分頁：show 會把官方顯示切回重建的批次，改回目前選的分頁
        await this.reassertActive();
        return;
      }
    }
    if (outcome.ok) {
      this.committedActiveKey = key;
      this.syncSimilarBatchActive();
      return;
    }
    if (token !== this.activateToken) return;
    const fallbackKey = this.committedActiveKey;
    const fallbackBatch =
      fallbackKey === HOME_BATCH_KEY
        ? undefined
        : this.state.batches.find((batch) => batch.key === fallbackKey);
    this.setState({
      activeKey: fallbackKey,
      paretoChart: this.computeParetoForBatch(fallbackBatch),
    });
  }

  /** 讓官方顯示面板目前選的分頁（重建的 show 搶走顯示之後） */
  private async reassertActive(): Promise<void> {
    const key = this.state.activeKey;
    const localId = key === HOME_BATCH_KEY ? this.homeLocalId : localIdOf(key);
    if (!localId) return;
    const token = this.activateToken;
    const outcome = await this.deps.rpc.activate(localId);
    if (outcome.ok && token === this.activateToken) {
      this.committedActiveKey = key;
      this.syncSimilarBatchActive();
    }
  }

  /** 以快取的物品與目前順序重建已被官方移除的合成批次（沿用該批次的官方欄位排序箭頭） */
  private async rebuildBatch(batch: SimilarBatch): Promise<{ ok: boolean }> {
    const league = this.runLeague ?? this.deps.getLeague() ?? this.sourceLeague;
    if (!league) return { ok: false };
    const fieldSort = this.state.fieldSorts[batch.key];
    return this.deps.rpc.show({
      localId: localIdOf(batch.key),
      realm: this.deps.version === 'poe2' ? 'poe2' : 'pc',
      league,
      searchId: batch.searchId ?? this.runSearchId ?? batch.key,
      items: batch.results.map((result) => result.entry as unknown as SimilarBatchItem),
      total: batch.total,
      inexact: batch.inexact,
      sort: fieldSort ? { [fieldSort.field]: fieldSort.direction } : NO_OFFICIAL_SORT,
    });
  }

  /** 回到我的搜尋：停止執行、移除合成 search，草稿保留可以再調整 */
  async backToMySearch(): Promise<void> {
    this.stopRun();
    await this.removeBatches();
    this.continuation = undefined;
    this.committedActiveKey = HOME_BATCH_KEY;
    this.committedSimilarityBatch = undefined;
    this.setState({
      phase: 'editing',
      batches: [],
      fieldSorts: {},
      activeKey: HOME_BATCH_KEY,
      progress: undefined,
      reason: undefined,
      dropped: [],
      canSearchDeeper: false,
      paretoChart: undefined,
    });
  }

  async close(): Promise<void> {
    await this.reset();
    this.draftToken += 1;
    this.continuation = undefined;
    this.committedActiveKey = HOME_BATCH_KEY;
    this.committedSortMode = 'similarity';
    this.committedSimilarityBatch = undefined;
    this.setState({ ...INITIAL_STATE });
  }

  /** 使用者按了官方「搜尋」：官方已移除顯示中的合成 search，停下並移除其餘的 */
  async handleOfficialSearch(): Promise<void> {
    if (this.state.phase !== 'running' && this.state.batches.length === 0) return;
    this.stopRun();
    const localIds = this.state.batches.map((batch) => localIdOf(batch.key));
    this.homeLocalId = undefined;
    this.continuation = undefined;
    this.committedActiveKey = HOME_BATCH_KEY;
    this.committedSimilarityBatch = undefined;
    this.setState({
      phase: 'editing',
      batches: [],
      fieldSorts: {},
      activeKey: HOME_BATCH_KEY,
      replaced: true,
      progress: undefined,
      canSearchDeeper: false,
      paretoChart: undefined,
    });
    if (localIds.length > 0) await this.deps.rpc.restore({ localIds });
  }

  dispose(): void {
    this.stopRun();
    this.transport?.dispose();
    this.committedActiveKey = HOME_BATCH_KEY;
    setSimilarBatchActive(false);
    this.listeners.clear();
  }

  private stopRun(): void {
    this.runToken += 1;
    this.activateToken += 1;
    this.sortToken += 1;
    this.controller?.abort();
    this.controller = undefined;
  }

  private async reset(): Promise<void> {
    this.stopRun();
    await this.removeBatches();
  }

  private async removeBatches(): Promise<void> {
    const localIds = this.state.batches.map((batch) => localIdOf(batch.key));
    const home = this.homeLocalId;
    this.homeLocalId = undefined;
    if (localIds.length === 0) return;
    await this.deps.rpc.restore({ localIds, ...(home ? { homeLocalId: home } : {}) });
  }
}
