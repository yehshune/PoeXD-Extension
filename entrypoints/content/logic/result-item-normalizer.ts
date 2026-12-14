/**
 * PoE 2 符文覆寫（Rune Override）結果列內部 adapter（ADR-0027）。
 *
 * 採「自動推導 ｜ 手動插滿」雙模式選單＋「完美 ｜ 高階」符文預算切換：
 * - 預設開箱即用「自動推導（最高總傷害／最高總防禦）」
 * - 限 1 增幅（崇敬基準、攻速核心、混沌核心）收斂進自動推導與武器 1 孔混插勾選，不獨立佔據手動插滿清單
 * - 支援補裝／落地總成本（Effective Cost）、語境化工具列隱藏與自訂即時懸停拆解卡
 */
import {
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  DEFAULT_UI_RUNE_CONFIG,
  createResultNormalizedItems,
  normalizePoe2Item,
  type NormalizedItemStats,
  type PoE2SocketablesArtifact,
  type RawPoeItem,
  type RuneSubstitutionConfig,
} from '@/utils/poe2-item-normalizer';
import {
  createChromeRuneSelectionStorage,
  materializeRuneConfigFromSelection,
  parsePersistedRuneSelection,
  type PersistedRuneSelection,
  type RuneSelectionStorage,
} from '@/utils/poe2-normalizer/preset-storage';
import {
  getArmourRuneKey,
  getArmourRuneOptions,
  getArmourTabForConfig,
  getSceptreRuneKey,
  getSceptreRuneOptions,
  getWeaponRuneKey,
  getWeaponRuneOptions,
  getWeaponTabForConfig,
  type RuneTabMode,
} from '@/utils/poe2-normalizer/presets';
import { loadPoE2Socketables } from '@/utils/poe2-normalizer/socketables';
import type { CurrencyRateSnapshot, ListingPrice } from '@/utils/price-comparison';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeResultCache } from '@/utils/trade-result-cache';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';
import { loadTradeDictionaries } from '@/utils/trade-stat-dictionary';
import { loadCurrencyExchangeIdMap } from '@/utils/tw-currency-exchange';
import type { ResultFetchBatch } from './result-enhancement-host-port';
import {
  ensureResultEnhancementStyle,
  removeResultEnhancementStyle,
} from './result-enhancement-styles';
import {
  buildNormalizerLeadingControls,
  getNormalizerActiveTargetSummary,
  getNormalizerHiddenSortModes,
  getNormalizerSortMetric,
} from './result-item-normalizer-controls';
import { removeOverrideHoverPopover } from './result-item-normalizer-hover';
import { renderInlinePopupOverrides } from './result-item-normalizer-inline';
import { collectResultRows, resolveMappedRowId } from './result-left-actions';
import type { SortExtraControl, SortMode } from './result-sort-modes';

export {
  getArmourRuneOptions,
  getSceptreRuneOptions,
  getWeaponRuneOptions,
  parsePersistedRuneSelection,
  type PersistedRuneSelection,
  type RuneSelectionStorage,
};

function extractListingPrice(entry: { listing?: unknown }): ListingPrice | undefined {
  const listing = entry.listing as { price?: { amount?: unknown; currency?: unknown } } | undefined;
  const p = listing?.price;
  if (p && typeof p.amount === 'number' && typeof p.currency === 'string') {
    return { amount: p.amount, currency: p.currency };
  }
  return undefined;
}

export class ResultItemNormalizerAdapter {
  private enabled = true;
  private scopeActive = true;
  private disposed = false;
  private activeSearchId?: string;
  private hasFetchedBatch = false;
  private normalizedMap: Record<string, NormalizedItemStats> = {};
  private runeConfig: RuneSubstitutionConfig = {
    weaponRune: { ...DEFAULT_UI_RUNE_CONFIG.weaponRune },
    armourRune: { ...DEFAULT_UI_RUNE_CONFIG.armourRune },
    sceptreRune: { ...DEFAULT_SCEPTRE_RUNE_CONFIG },
  };
  private weaponTab: RuneTabMode = 'auto';
  private armourTab: RuneTabMode = 'auto';
  private userOverrodeWeapon = false;
  private userOverrodeArmour = false;
  private userOverrodeSceptre = false;
  private socketables?: PoE2SocketablesArtifact;
  private exchangeIdMap?: Record<string, string>;
  private popoverDismissCleanup: (() => void) | null = null;
  private readonly storage: RuneSelectionStorage;

  constructor(
    private readonly version: PoeVersion,
    private readonly doc: Document,
    private readonly cache: TradeResultCache,
    private readonly onMetricsChanged: () => void,
    private readonly isReordering: () => boolean,
    storage?: RuneSelectionStorage,
    private readonly getRates?: () => CurrencyRateSnapshot | undefined,
  ) {
    this.storage = storage ?? createChromeRuneSelectionStorage(version);
    if (this.version === 'poe2') {
      void this.hydrateSavedRunes();
      void this.loadStaticArtifacts();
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

  private async loadStaticArtifacts(): Promise<void> {
    const hasExtensionRuntime =
      typeof (globalThis as { chrome?: typeof chrome }).chrome?.runtime?.getURL === 'function';
    const [socketables, exchangeIdMap] = await Promise.all([
      loadPoE2Socketables().catch(() => undefined),
      loadCurrencyExchangeIdMap('poe2').catch(() => undefined),
      hasExtensionRuntime
        ? loadTradeDictionaries('poe2').catch(() => undefined)
        : Promise.resolve(),
    ]);
    if (this.disposed) return;
    let updated = false;
    if (socketables) {
      this.socketables = socketables;
      updated = true;
    }
    if (exchangeIdMap && Object.keys(exchangeIdMap).length > 0) {
      this.exchangeIdMap = exchangeIdMap;
      updated = true;
    }
    if (updated && this.activeSearchId && Object.keys(this.normalizedMap).length > 0) {
      this.recomputeActiveSearch();
    }
  }

  private async hydrateSavedRunes(): Promise<void> {
    const saved = await this.storage.load();
    if (this.disposed || !saved) return;

    const materialized = materializeRuneConfigFromSelection(saved, this.socketables);
    const next: Partial<RuneSubstitutionConfig> = {};

    if (!this.userOverrodeWeapon) {
      next.weaponRune = materialized.weaponRune;
      this.weaponTab = getWeaponTabForConfig(materialized.weaponRune);
    }
    if (!this.userOverrodeArmour) {
      next.armourRune = materialized.armourRune;
      this.armourTab = getArmourTabForConfig(materialized.armourRune, saved.armourKey);
    }
    if (!this.userOverrodeSceptre) {
      next.sceptreRune = materialized.sceptreRune;
    }

    this.applyRuneConfig(next, false);
  }

  isActive(): boolean {
    return this.version === 'poe2' && this.enabled && this.scopeActive;
  }

  getSortMetric(mode: SortMode, id: string): number | undefined {
    return getNormalizerSortMetric(this.normalizedMap[id], mode, this.runeConfig);
  }

  getEffectiveCost(id: string): number | undefined {
    const cost = this.normalizedMap[id]?.completionCost?.effectivePrimary;
    return typeof cost === 'number' && Number.isFinite(cost) && cost > 0 ? cost : undefined;
  }

  getHiddenSortModes(): ReadonlySet<SortMode> {
    return getNormalizerHiddenSortModes(this.normalizedMap, this.hasFetchedBatch);
  }

  getActiveTargetSummary(mode: SortMode): string | undefined {
    return getNormalizerActiveTargetSummary(
      mode,
      this.normalizedMap,
      this.runeConfig,
      this.armourTab,
      this.socketables,
    );
  }

  getLeadingControls(): SortExtraControl[] {
    return buildNormalizerLeadingControls({
      getNormalizedMap: () => this.normalizedMap,
      getRuneConfig: () => this.runeConfig,
      getSocketables: () => this.socketables,
      hasFetchedBatch: () => this.hasFetchedBatch,
      getWeaponTab: () => this.weaponTab,
      setWeaponTab: (tab) => {
        this.weaponTab = tab;
        this.onMetricsChanged();
      },
      getArmourTab: () => this.armourTab,
      setArmourTab: (tab) => {
        this.armourTab = tab;
        this.onMetricsChanged();
      },
      setRuneConfig: (config) => this.setRuneConfig(config),
    });
  }

  onFetchBatch(batch: ResultFetchBatch): void {
    if (!this.scopeActive || this.version !== 'poe2') return;

    if (batch.isNewSearch || batch.searchId !== this.activeSearchId) {
      this.activeSearchId = batch.searchId;
      this.normalizedMap = {};
      this.removeInjectedElements();
    }
    this.hasFetchedBatch = true;

    const itemsMap = createResultNormalizedItems([...batch.results], this.runeConfig, {
      socketables: this.socketables,
      rates: this.getRates?.(),
      currencyExchangeIds: this.exchangeIdMap,
    });
    Object.assign(this.normalizedMap, itemsMap);

    const root = this.doc.querySelector(TRADE_RESULTS_SELECTOR);
    if (root && this.isActive()) {
      this.renderOnContainer(root);
    }
  }

  onRatesUpdated(): void {
    if (!this.scopeActive || this.version !== 'poe2' || !this.activeSearchId) return;
    if (Object.keys(this.normalizedMap).length === 0) return;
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

  setRuneConfig(config: Partial<RuneSubstitutionConfig>): void {
    if (this.version !== 'poe2') return;
    if (config.weaponRune) this.userOverrodeWeapon = true;
    if (config.armourRune) this.userOverrodeArmour = true;
    if (config.sceptreRune) this.userOverrodeSceptre = true;
    this.applyRuneConfig(config, true);
  }

  private applyRuneConfig(config: Partial<RuneSubstitutionConfig>, persist: boolean): void {
    this.runeConfig = { ...this.runeConfig, ...config };
    if (persist) {
      void this.storage.save({
        weaponKey: getWeaponRuneKey(this.runeConfig.weaponRune),
        weaponTier: this.runeConfig.weaponRune.tier ?? 'perfect',
        weaponAllowApsCore: Boolean(this.runeConfig.weaponRune.allowApsCore),
        weaponAllowChaosCore: Boolean(this.runeConfig.weaponRune.allowChaosCore),
        armourKey: getArmourRuneKey(this.runeConfig.armourRune, this.armourTab),
        armourTier: this.runeConfig.armourRune.tier ?? 'perfect',
        ...(this.runeConfig.armourRune.defenseFocus?.length
          ? { armourDefenseFocus: [...this.runeConfig.armourRune.defenseFocus] }
          : {}),
        sceptreKey: getSceptreRuneKey(this.runeConfig.sceptreRune),
      });
    }
    this.recomputeActiveSearch();
  }

  private recomputeActiveSearch(): void {
    this.normalizedMap = {};
    const entries = this.activeSearchId ? this.cache.entriesForSearch(this.activeSearchId) : [];
    const rates = this.getRates?.();
    for (const entry of entries) {
      const stats = normalizePoe2Item(entry.item as RawPoeItem, this.runeConfig, {
        socketables: this.socketables,
        rates,
        currencyExchangeIds: this.exchangeIdMap,
        listingPrice: extractListingPrice(entry),
      });
      if (stats) this.normalizedMap[entry.id] = stats;
    }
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
    this.disposed = true;
    this.enabled = false;
    this.popoverDismissCleanup?.();
    this.popoverDismissCleanup = null;
    this.resetState();
    removeResultEnhancementStyle('item-normalizer', this.doc);
  }

  private resetState(): void {
    this.activeSearchId = undefined;
    this.hasFetchedBatch = false;
    this.normalizedMap = {};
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
      const resultId = resolveMappedRowId(row, this.normalizedMap);
      if (!resultId) continue;
      const stats = this.normalizedMap[resultId];
      if (!stats) continue;

      row.querySelector('.poexd-left-badges')?.remove();
      row.querySelector('.poexd-stat-badges')?.remove();
      renderInlinePopupOverrides(this.doc, row, stats);
    }
  }
}
