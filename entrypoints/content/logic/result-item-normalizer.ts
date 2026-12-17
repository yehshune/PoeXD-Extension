/**
 * PoE 2 符文覆寫（Rune Override）結果列內部 adapter（ADR-0027）。
 *
 * 採單層分組選單（「自動推導」＋「指定符文／指定增幅」）＋「完美｜高階｜普通」符文階級切換：
 * - 預設開箱即用「自動推導（最高總傷害／最高總防禦）」
 * - 限 1 增幅（崇敬基準、攻速核心、混沌核心）收斂進自動推導與武器 1 孔混插勾選
 * - 支援補裝／落地總成本（Effective Cost）、語境化工具列隱藏與自訂即時懸停拆解卡
 */
import {
  computeRuneOverridePresence,
  evaluateRuneOverrideBatch,
  type RuneOverrideEntryInput,
  type RuneOverrideEvaluation,
  type RuneOverrideMetricKey,
  type RuneOverridePresence,
  type RuneOverrideSelection,
} from '@/utils/poe2-item-normalizer';
import type { CurrencyRateSnapshot, ListingPrice } from '@/utils/price-comparison';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeResultCache } from '@/utils/trade-result-cache';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';
import {
  getPageRuneOverrideRuntime,
  type RuneOverrideRuntime,
} from '@/utils/rune-override-runtime';
import type { ResultFetchBatch } from './result-enhancement-host-port';
import {
  ensureResultEnhancementStyle,
  removeResultEnhancementStyle,
} from './result-enhancement-styles';
import {
  buildNormalizerLeadingControls,
  getNormalizerActiveTargetSummary,
  getNormalizerHiddenSortModes,
} from './result-item-normalizer-controls';
import { removeOverrideHoverPopover } from './result-item-normalizer-hover';
import { renderInlinePopupOverrides } from './result-item-normalizer-inline';
import { collectResultRows, resolveMappedRowId } from './result-left-actions';
import type { SortExtraControl, SortMode } from './result-sort-modes';

function toEntryInput(entry: unknown): RuneOverrideEntryInput | undefined {
  if (!entry || typeof entry !== 'object') return undefined;
  const { id, item, listing } = entry as { id?: unknown; item?: unknown; listing?: unknown };
  if (typeof id !== 'string' || !item) return undefined;
  const price = (listing as { price?: { amount?: unknown; currency?: unknown } } | undefined)
    ?.price;
  const listingPrice: ListingPrice | undefined =
    price && typeof price.amount === 'number' && typeof price.currency === 'string'
      ? { amount: price.amount, currency: price.currency }
      : undefined;
  return { id, item, listingPrice };
}

const EMPTY_PRESENCE: RuneOverridePresence = computeRuneOverridePresence([]);

export class ResultItemNormalizerAdapter {
  private enabled = true;
  private scopeActive = true;
  private activeSearchId?: string;
  private hasFetchedBatch = false;
  private evaluations: ReadonlyMap<string, RuneOverrideEvaluation> = new Map();
  private presence: RuneOverridePresence = EMPTY_PRESENCE;
  private popoverDismissCleanup: (() => void) | null = null;
  private readonly runtime: RuneOverrideRuntime;
  private readonly unsubscribeRuntime: () => void;

  constructor(
    private readonly version: PoeVersion,
    private readonly doc: Document,
    private readonly cache: TradeResultCache,
    private readonly onMetricsChanged: () => void,
    private readonly isReordering: () => boolean,
    runtime?: RuneOverrideRuntime,
    private readonly getRates?: () => CurrencyRateSnapshot | undefined,
  ) {
    this.runtime = runtime ?? getPageRuneOverrideRuntime(version);
    // 選擇或規格表／交易所對照更新時重算目前搜尋（同一分頁內與看板、釘選共用同一份執行期）
    // 結果頁的模組開關由 pipeline 透過 setEnabled 控制，只有開關變動時不必重算
    let previous = this.runtime.getState();
    this.unsubscribeRuntime = this.runtime.subscribe((state) => {
      const enabledOnly =
        state.selection === previous.selection &&
        state.socketables === previous.socketables &&
        state.currencyExchangeIds === previous.currencyExchangeIds &&
        state.enabled !== previous.enabled;
      previous = state;
      if (!enabledOnly) this.recomputeActiveSearch();
    });
    if (this.version === 'poe2') {
      this.runtime.activate();
      this.registerPopoverDismissListeners();
    }
  }

  private registerPopoverDismissListeners(): void {
    if (this.popoverDismissCleanup || typeof this.doc.addEventListener !== 'function') return;
    const dismiss = () => removeOverrideHoverPopover(this.doc);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    this.doc.addEventListener('scroll', dismiss, true);
    this.doc.addEventListener('keydown', onKeyDown);
    this.popoverDismissCleanup = () => {
      this.doc.removeEventListener('scroll', dismiss, true);
      this.doc.removeEventListener('keydown', onKeyDown);
    };
  }

  isActive(): boolean {
    return this.version === 'poe2' && this.enabled && this.scopeActive;
  }

  /** 符文覆寫指標；`cp_ratio` 為預先算好的性價比（未定價時 undefined） */
  getSortMetric(mode: SortMode, id: string): number | undefined {
    const evaluation = this.evaluations.get(id);
    if (!evaluation) return undefined;
    if (mode === 'cp_ratio') return evaluation.cpRatio;
    return evaluation.metrics[mode as RuneOverrideMetricKey] ?? 0;
  }

  getHiddenSortModes(): ReadonlySet<SortMode> {
    return getNormalizerHiddenSortModes(this.presence, this.hasFetchedBatch);
  }

  getActiveTargetSummary(mode: SortMode): string | undefined {
    return getNormalizerActiveTargetSummary(mode, this.presence, this.runtime.getState().selection);
  }

  getLeadingControls(): SortExtraControl[] {
    return buildNormalizerLeadingControls({
      getPresence: () => this.presence,
      getRuneConfig: () => this.runtime.getState().selection,
      getSocketables: () => this.runtime.getState().socketables,
      hasFetchedBatch: () => this.hasFetchedBatch,
      setRuneConfig: (config) => this.setRuneConfig(config),
    });
  }

  onFetchBatch(batch: ResultFetchBatch): void {
    if (!this.scopeActive || this.version !== 'poe2') return;

    if (batch.isNewSearch || batch.searchId !== this.activeSearchId) {
      this.activeSearchId = batch.searchId;
      this.setEvaluations(new Map());
      this.removeInjectedElements();
    }
    this.hasFetchedBatch = true;

    const merged = new Map(this.evaluations);
    for (const [id, evaluation] of this.evaluate(batch.results).byId) merged.set(id, evaluation);
    this.setEvaluations(merged);

    const root = this.doc.querySelector(TRADE_RESULTS_SELECTOR);
    if (root && this.isActive()) {
      this.renderOnContainer(root);
    }
  }

  onRatesUpdated(): void {
    if (!this.scopeActive || this.version !== 'poe2' || !this.activeSearchId) return;
    if (this.evaluations.size === 0) return;
    this.recomputeActiveSearch();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!this.isActive()) {
      this.removeInjectedElements();
    } else {
      const root = this.doc.querySelector(TRADE_RESULTS_SELECTOR);
      if (root) this.renderOnContainer(root);
    }
  }

  onScopeActiveChange(active: boolean): void {
    if (active === this.scopeActive) return;
    this.scopeActive = active;
    if (!active) {
      this.resetState();
    }
  }

  setRuneConfig(config: Partial<RuneOverrideSelection>): void {
    this.runtime.updateSelection(config);
  }

  private setEvaluations(evaluations: ReadonlyMap<string, RuneOverrideEvaluation>): void {
    this.evaluations = evaluations;
    this.presence = computeRuneOverridePresence(
      Array.from(evaluations.values(), (evaluation) => evaluation.stats),
    );
  }

  private evaluate(entries: Iterable<unknown>) {
    const state = this.runtime.getState();
    const inputs: RuneOverrideEntryInput[] = [];
    for (const entry of entries) {
      const input = toEntryInput(entry);
      if (input) inputs.push(input);
    }
    return evaluateRuneOverrideBatch(inputs, state.selection, {
      socketables: state.socketables,
      currencyExchangeIds: state.currencyExchangeIds,
      rates: this.getRates?.(),
    });
  }

  private recomputeActiveSearch(): void {
    const entries = this.activeSearchId ? this.cache.entriesForSearch(this.activeSearchId) : [];
    this.setEvaluations(this.evaluate(entries).byId);
    const root = this.doc.querySelector(TRADE_RESULTS_SELECTOR);
    if (root && this.isActive()) {
      this.renderOnContainer(root);
    }
    this.onMetricsChanged();
  }

  apply(container: Element): void {
    if (this.isActive() && !this.isReordering()) {
      this.renderOnContainer(container);
    } else if (!this.scopeActive) {
      this.removeInjectedElements();
    }
  }

  applyBatch(rows: Element[]): void {
    if (rows.length === 0) return;
    if (this.isActive() && !this.isReordering()) {
      this.applyPoe2RowEnhancements(rows);
      ensureResultEnhancementStyle('item-normalizer', this.doc);
    } else if (!this.scopeActive) {
      this.removeInjectedElements();
    }
  }

  refreshLocale(): void {
    if (this.isActive()) {
      const root = this.doc.querySelector(TRADE_RESULTS_SELECTOR);
      if (root) this.renderOnContainer(root);
    }
  }

  cleanup(): void {
    this.enabled = false;
    this.unsubscribeRuntime();
    this.popoverDismissCleanup?.();
    this.popoverDismissCleanup = null;
    this.resetState();
    removeResultEnhancementStyle('item-normalizer', this.doc);
  }

  private resetState(): void {
    this.activeSearchId = undefined;
    this.hasFetchedBatch = false;
    this.setEvaluations(new Map());
    this.removeInjectedElements();
  }

  private removeInjectedElements(): void {
    removeOverrideHoverPopover(this.doc);
    this.doc
      .querySelectorAll(
        '.poexd-inline-override, .poexd-inline-lock, .poexd-additional, .poexd-left-badges, .poexd-stat-badges, .poexd-custom-additional',
      )
      .forEach((el) => el.remove());
  }

  private renderOnContainer(container: Element): void {
    this.applyPoe2RowEnhancements(collectResultRows(container));
    ensureResultEnhancementStyle('item-normalizer', this.doc);
  }

  private applyPoe2RowEnhancements(rows: Element[]): void {
    for (const row of rows) {
      const resultId = resolveMappedRowId(row, this.evaluations);
      if (!resultId) continue;
      const stats = this.evaluations.get(resultId)?.stats;
      if (!stats) continue;

      row.querySelector('.poexd-left-badges')?.remove();
      row.querySelector('.poexd-stat-badges')?.remove();
      renderInlinePopupOverrides(this.doc, row, stats);
    }
  }
}
