/**
 * PoE 2 符文覆寫（Rune Override）結果列內部 adapter（ADR-0027）。
 *
 * 物品原始資料直接讀取共用 `TradeResultCache`；
 * 支援 1.0 符文保護（Ward）、盾牌格擋、權杖精魂、武器／防具自動最佳配符、正交攻速核心勾選、
 * 補裝／落地總成本（Effective Cost）、語境化工具列隱藏與自訂即時懸停拆解卡。
 */
import { t } from '@/utils/i18n';
import {
  DEFAULT_RUNE_CONFIG,
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  createResultNormalizedItems,
  normalizePoe2Item,
  type NormalizedItemStats,
  type PoE2SocketablesArtifact,
  type RawPoeItem,
  type RuneSubstitutionConfig,
} from '@/utils/poe2-item-normalizer';
import { getArmourPrimaryMetric } from '@/utils/poe2-normalizer/display';
import {
  createChromeRuneSelectionStorage,
  getArmourRuneKey,
  getArmourRuneOptions,
  getSceptreRuneKey,
  getSceptreRuneOptions,
  getWeaponRuneKey,
  getWeaponRuneOptions,
  materializeRuneConfigFromSelection,
  parsePersistedRuneSelection,
  resolveArmourConfigByKey,
  resolveSceptreConfigByKey,
  resolveWeaponConfigByKey,
  type PersistedRuneSelection,
  type RuneSelectionStorage,
} from '@/utils/poe2-normalizer/presets';
import { loadPoE2Socketables } from '@/utils/poe2-normalizer/socketables';
import type { CurrencyRateSnapshot, ListingPrice } from '@/utils/price-comparison';
import type { SvgIconSpec } from '@/utils/safe-dom';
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
import { removeOverrideHoverPopover } from './result-item-normalizer-hover';
import { renderInlinePopupOverrides } from './result-item-normalizer-inline';
import { collectResultRows, resolveMappedRowId } from './result-left-actions';
import {
  ARMOUR_BLOCK_SORT_MODES,
  ARMOUR_DEFENSE_SORT_MODES,
  ARMOUR_WARD_SORT_MODES,
  SCEPTRE_SORT_MODES,
  WEAPON_SORT_MODES,
  type SortExtraControl,
  type SortMode,
} from './result-sort-modes';

export {
  getArmourRuneOptions,
  getSceptreRuneOptions,
  getWeaponRuneOptions,
  parsePersistedRuneSelection,
  type PersistedRuneSelection,
  type RuneSelectionStorage,
};

const ICON_SVG_ATTRS = {
  width: '14',
  height: '14',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '1.75',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': 'true',
} as const;

const SWORD_SVG: SvgIconSpec = {
  attrs: ICON_SVG_ATTRS,
  paths: ['M14.5 17.5 3 6V3h3l11.5 11.5', 'm13 19 6-6', 'm16 16 4 4', 'm19 21 2-2'],
};

const SHIELD_SVG: SvgIconSpec = {
  attrs: ICON_SVG_ATTRS,
  paths: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
};

const SCEPTRE_SVG: SvgIconSpec = {
  attrs: ICON_SVG_ATTRS,
  paths: ['m15 4 5 5-11 11-5-5L15 4Z', 'M12 7 5 14', 'M18 3l3 3', 'M3 21l3-3'],
};

interface BatchPresence {
  total: number;
  hasWeapons: boolean;
  hasArmours: boolean;
  hasSceptres: boolean;
  hasTraditionalDefense: boolean;
  hasWard: boolean;
  hasShieldBlock: boolean;
  hasBodyArmour: boolean;
}

function computeBatchPresence(map: Record<string, NormalizedItemStats>): BatchPresence {
  const values = Object.values(map);
  let hasWeapons = false;
  let hasArmours = false;
  let hasSceptres = false;
  let hasTraditionalDefense = false;
  let hasWard = false;
  let hasShieldBlock = false;
  let hasBodyArmour = false;

  for (const s of values) {
    if (s.type === 'weapon') {
      hasWeapons = true;
    } else if (s.type === 'sceptre') {
      hasSceptres = true;
    } else {
      hasArmours = true;
      if (!s.isPureWard && (s.current.totalDefense > 0 || s.potential.totalDefense > 0)) {
        hasTraditionalDefense = true;
      }
      if (s.current.ward > 0 || s.potential.ward > 0) {
        hasWard = true;
      }
      if (s.hasShieldBlock) {
        hasShieldBlock = true;
      }
      if (s.socketAnalysis.slot === 'body_armour') {
        hasBodyArmour = true;
      }
    }
  }

  return {
    total: values.length,
    hasWeapons,
    hasArmours,
    hasSceptres,
    hasTraditionalDefense,
    hasWard,
    hasShieldBlock,
    hasBodyArmour,
  };
}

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
    weaponRune: { ...DEFAULT_RUNE_CONFIG.weaponRune },
    armourRune: { ...DEFAULT_RUNE_CONFIG.armourRune },
    sceptreRune: { ...DEFAULT_SCEPTRE_RUNE_CONFIG },
  };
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
      // 預先載入 poe2 items.json 分片，讓懸停拆解卡即使在側邊欄未開啟時也能顯示在地化增幅名稱
      hasExtensionRuntime ? loadTradeDictionaries('poe2').catch(() => undefined) : Promise.resolve(),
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

    if (!this.userOverrodeWeapon && (saved.weaponKey || saved.weaponAllowApsCore !== undefined)) {
      const resolved = saved.weaponKey
        ? resolveWeaponConfigByKey(
            saved.weaponKey,
            saved.weaponAllowApsCore ?? Boolean(this.runeConfig.weaponRune.allowApsCore),
            this.socketables,
          )
        : {
            ...this.runeConfig.weaponRune,
            allowApsCore: saved.weaponAllowApsCore ?? false,
          };
      if (resolved) next.weaponRune = resolved;
    }
    if (!this.userOverrodeArmour && saved.armourKey) {
      const resolved = resolveArmourConfigByKey(saved.armourKey, this.socketables);
      if (resolved) next.armourRune = resolved;
    }
    if (!this.userOverrodeSceptre && saved.sceptreKey) {
      const resolved = resolveSceptreConfigByKey(saved.sceptreKey, this.socketables);
      if (resolved) next.sceptreRune = resolved;
    }
    if (!next.weaponRune && !next.armourRune && !next.sceptreRune) return;

    const weaponChanged =
      next.weaponRune !== undefined &&
      (next.weaponRune.type !== this.runeConfig.weaponRune.type ||
        next.weaponRune.value !== this.runeConfig.weaponRune.value ||
        Boolean(next.weaponRune.allowApsCore) !== Boolean(this.runeConfig.weaponRune.allowApsCore));
    const armourChanged =
      next.armourRune !== undefined &&
      (next.armourRune.type !== this.runeConfig.armourRune.type ||
        next.armourRune.value !== this.runeConfig.armourRune.value);
    const curSceptre = this.runeConfig.sceptreRune ?? DEFAULT_SCEPTRE_RUNE_CONFIG;
    const sceptreChanged =
      next.sceptreRune !== undefined &&
      (next.sceptreRune.type !== curSceptre.type || next.sceptreRune.value !== curSceptre.value);

    if (!weaponChanged && !armourChanged && !sceptreChanged) return;
    this.applyRuneConfig(
      {
        weaponRune: next.weaponRune ?? materialized.weaponRune,
        armourRune: next.armourRune ?? this.runeConfig.armourRune,
        sceptreRune: next.sceptreRune ?? this.runeConfig.sceptreRune,
      },
      false,
    );
  }

  isActive(): boolean {
    return this.version === 'poe2' && this.enabled && this.scopeActive;
  }

  getSortMetric(mode: SortMode, id: string): number | undefined {
    return getSortMetric(this.normalizedMap[id], mode, this.runeConfig);
  }

  getEffectiveCost(id: string): number | undefined {
    const cost = this.normalizedMap[id]?.completionCost?.effectivePrimary;
    return typeof cost === 'number' && Number.isFinite(cost) && cost > 0 ? cost : undefined;
  }

  getHiddenSortModes(): ReadonlySet<SortMode> {
    const presence = computeBatchPresence(this.normalizedMap);
    const hidden = new Set<SortMode>();
    if (!this.hasFetchedBatch && presence.total === 0) return hidden;

    if (!presence.hasWeapons) {
      for (const m of WEAPON_SORT_MODES) hidden.add(m);
    }
    if (!presence.hasTraditionalDefense) {
      for (const m of ARMOUR_DEFENSE_SORT_MODES) hidden.add(m);
    }
    if (!presence.hasWard) {
      for (const m of ARMOUR_WARD_SORT_MODES) hidden.add(m);
    }
    if (!presence.hasShieldBlock) {
      for (const m of ARMOUR_BLOCK_SORT_MODES) hidden.add(m);
    }
    if (!presence.hasSceptres) {
      for (const m of SCEPTRE_SORT_MODES) hidden.add(m);
    }
    if (presence.total === 0) {
      hidden.add('cp_ratio');
    }
    return hidden;
  }

  getActiveTargetSummary(mode: SortMode): string | undefined {
    if (WEAPON_SORT_MODES.includes(mode)) {
      return this.formatWeaponTargetLabel();
    }
    if (
      ARMOUR_DEFENSE_SORT_MODES.includes(mode) ||
      ARMOUR_WARD_SORT_MODES.includes(mode) ||
      ARMOUR_BLOCK_SORT_MODES.includes(mode)
    ) {
      return this.formatArmourTargetLabel();
    }
    if (SCEPTRE_SORT_MODES.includes(mode)) {
      return this.formatSceptreTargetLabel();
    }
    if (mode === 'cp_ratio') {
      const presence = computeBatchPresence(this.normalizedMap);
      const parts: string[] = [];
      if (presence.hasWeapons || presence.total === 0) parts.push(this.formatWeaponTargetLabel());
      if (presence.hasArmours) parts.push(this.formatArmourTargetLabel());
      if (presence.hasSceptres) parts.push(this.formatSceptreTargetLabel());
      return parts.join(' / ') || undefined;
    }
    return undefined;
  }

  private formatWeaponTargetLabel(): string {
    const key = getWeaponRuneKey(this.runeConfig.weaponRune);
    const opt =
      getWeaponRuneOptions(this.socketables).find((o) => o.key === key) ??
      getWeaponRuneOptions(this.socketables)[0];
    const base = opt.shortLabel;
    if (this.runeConfig.weaponRune.allowApsCore && key !== 'none') {
      return `${base}+${t('normalizer.toggle.allowApsCoreShort')}`;
    }
    return base;
  }

  private formatArmourTargetLabel(): string {
    const key = getArmourRuneKey(this.runeConfig.armourRune);
    const opt =
      getArmourRuneOptions(this.socketables).find((o) => o.key === key) ??
      getArmourRuneOptions(this.socketables)[0];
    return opt.shortLabel;
  }

  private formatSceptreTargetLabel(): string {
    const key = getSceptreRuneKey(this.runeConfig.sceptreRune);
    const opt =
      getSceptreRuneOptions(this.socketables).find((o) => o.key === key) ??
      getSceptreRuneOptions(this.socketables)[0];
    return opt.shortLabel;
  }

  getLeadingControls(): SortExtraControl[] {
    return [
      {
        type: 'weapon',
        getIcon: () => SWORD_SVG,
        getTitle: () => t('normalizer.btn.weaponTitle'),
        getHeader: () => t('normalizer.btn.weaponHeader'),
        getOptions: () =>
          getWeaponRuneOptions(this.socketables).map((opt) => ({
            key: opt.key,
            label: opt.label,
            meta: opt.meta,
            group: opt.group,
            groupLabel: opt.groupLabel,
            onSelect: () =>
              this.setRuneConfig({
                weaponRune: {
                  ...opt.config,
                  allowApsCore: Boolean(this.runeConfig.weaponRune.allowApsCore),
                },
              }),
          })),
        getToggle: () => ({
          key: 'allowApsCore',
          label: t('normalizer.toggle.allowApsCore'),
          meta: t('normalizer.toggle.allowApsCoreMeta'),
          checked: Boolean(this.runeConfig.weaponRune.allowApsCore),
          disabled: this.runeConfig.weaponRune.type === 'none',
          onToggle: (checked) =>
            this.setRuneConfig({
              weaponRune: { ...this.runeConfig.weaponRune, allowApsCore: checked },
            }),
        }),
        getState: () => {
          const presence = computeBatchPresence(this.normalizedMap);
          const currentKey = getWeaponRuneKey(this.runeConfig.weaponRune);
          const options = getWeaponRuneOptions(this.socketables);
          const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
          const labelWithMeta = currentOpt.meta
            ? `${currentOpt.label} (${currentOpt.meta})`
            : currentOpt.label;
          const allowAps = Boolean(this.runeConfig.weaponRune.allowApsCore);
          return {
            currentKey,
            titleText: t('normalizer.activeWeaponRune', { label: labelWithMeta }),
            headerText: t('normalizer.btn.weaponHeader'),
            buttonLabel:
              allowAps && currentKey !== 'none'
                ? `${currentOpt.shortLabel}+${t('normalizer.toggle.allowApsCoreShort')}`
                : currentOpt.shortLabel,
            isActive: false,
            isMuted: currentKey === 'none',
            hidden: (this.hasFetchedBatch || presence.total > 0) && !presence.hasWeapons,
            toggle: {
              label: t('normalizer.toggle.allowApsCore'),
              meta: t('normalizer.toggle.allowApsCoreMeta'),
              checked: allowAps,
              disabled: currentKey === 'none',
            },
          };
        },
      },
      {
        type: 'armour',
        getIcon: () => SHIELD_SVG,
        getTitle: () => t('normalizer.btn.armourTitle'),
        getHeader: () => t('normalizer.btn.armourHeader'),
        getOptions: () =>
          getArmourRuneOptions(this.socketables).map((opt) => ({
            key: opt.key,
            label: opt.label,
            meta: opt.meta,
            group: opt.group,
            groupLabel: opt.groupLabel,
            onSelect: () => this.setRuneConfig({ armourRune: opt.config }),
          })),
        getState: () => {
          const presence = computeBatchPresence(this.normalizedMap);
          const currentKey = getArmourRuneKey(this.runeConfig.armourRune);
          const options = getArmourRuneOptions(this.socketables);
          const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
          const labelWithMeta = currentOpt.meta
            ? `${currentOpt.label} (${currentOpt.meta})`
            : currentOpt.label;
          const hiddenKeys = new Set<string>();
          if (presence.total > 0 && !presence.hasShieldBlock && currentKey !== 'block_15') {
            hiddenKeys.add('block_15');
          }
          if (presence.total > 0 && !presence.hasBodyArmour && currentKey !== 'def_foundations') {
            hiddenKeys.add('def_foundations');
          }
          return {
            currentKey,
            titleText: t('normalizer.activeArmourRune', { label: labelWithMeta }),
            headerText: t('normalizer.btn.armourHeader'),
            buttonLabel: currentOpt.shortLabel,
            isActive: false,
            isMuted: currentKey === 'none',
            hidden: (this.hasFetchedBatch || presence.total > 0) && !presence.hasArmours,
            hiddenKeys: hiddenKeys.size > 0 ? hiddenKeys : undefined,
          };
        },
      },
      {
        type: 'sceptre',
        getIcon: () => SCEPTRE_SVG,
        getTitle: () => t('normalizer.btn.sceptreTitle'),
        getHeader: () => t('normalizer.btn.sceptreHeader'),
        getOptions: () =>
          getSceptreRuneOptions(this.socketables).map((opt) => ({
            key: opt.key,
            label: opt.label,
            meta: opt.meta,
            group: opt.group,
            groupLabel: opt.groupLabel,
            onSelect: () => this.setRuneConfig({ sceptreRune: opt.config }),
          })),
        getState: () => {
          const presence = computeBatchPresence(this.normalizedMap);
          const currentKey = getSceptreRuneKey(this.runeConfig.sceptreRune);
          const options = getSceptreRuneOptions(this.socketables);
          const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
          const labelWithMeta = currentOpt.meta
            ? `${currentOpt.label} (${currentOpt.meta})`
            : currentOpt.label;
          return {
            currentKey,
            titleText: t('normalizer.activeSceptreRune', { label: labelWithMeta }),
            headerText: t('normalizer.btn.sceptreHeader'),
            buttonLabel: currentOpt.shortLabel,
            isActive: false,
            isMuted: currentKey === 'none',
            hidden: !presence.hasSceptres,
          };
        },
      },
    ];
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
        weaponAllowApsCore: Boolean(this.runeConfig.weaponRune.allowApsCore),
        armourKey: getArmourRuneKey(this.runeConfig.armourRune),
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

function getSortMetric(
  stats: NormalizedItemStats | undefined,
  mode: SortMode,
  config: RuneSubstitutionConfig,
): number | undefined {
  if (!stats) return undefined;
  if (stats.type === 'weapon') {
    switch (mode) {
      case 'potential_dps':
      case 'cp_ratio':
        return stats.potential.dps;
      case 'potential_pdps':
        return stats.potential.pdps;
      case 'potential_edps':
        return stats.potential.edps;
      case 'potential_dph':
        return stats.potential.dph;
      case 'potential_pdph':
        return stats.potential.pdph;
      default:
        return 0;
    }
  }
  if (stats.type === 'sceptre') {
    switch (mode) {
      case 'potential_spirit':
      case 'cp_ratio':
        return stats.potential.spirit;
      default:
        return 0;
    }
  }
  switch (mode) {
    case 'potential_def':
      return stats.potential.totalDefense;
    case 'cp_ratio':
      return getArmourPrimaryMetric(stats, config).value;
    case 'potential_armour':
      return stats.potential.armour;
    case 'potential_evasion':
      return stats.potential.evasion;
    case 'potential_es':
      return stats.potential.energyShield;
    case 'potential_ward':
      return stats.potential.ward;
    case 'potential_block':
      return stats.potential.block;
    default:
      return 0;
  }
}
