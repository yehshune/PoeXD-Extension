/**
 * PoE 2 符文標準化內部 adapter。
 *
 * 物品原始資料直接讀取共用 `TradeResultCache`，不再維護私密 `rawItemsMap` 或雙向註冊排序控制器。
 * 武器／防具目標符文選擇透過 `chrome.storage.local` 持久化記憶；孔數與覆寫拆解整合至行內 `→ 數值` 提示。
 */
import { getActiveUiLocale, t, type I18nKey } from '@/utils/i18n';
import {
  DEFAULT_RUNE_CONFIG,
  createResultNormalizedItems,
  normalizePoe2Item,
  type ArmourNormalizedStats,
  type ArmourRuneConfig,
  type NormalizedItemStats,
  type RawPoeItem,
  type RuneSubstitutionConfig,
  type WeaponNormalizedStats,
  type WeaponRuneConfig,
} from '@/utils/poe2-item-normalizer';
import type { SvgIconSpec } from '@/utils/safe-dom';
import { createVersionedStorageKeys } from '@/utils/storage-contracts';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeResultCache } from '@/utils/trade-result-cache';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';
import type { ResultFetchBatch } from './result-enhancement-host-port';
import {
  ensureResultEnhancementStyle,
  removeResultEnhancementStyle,
} from './result-enhancement-styles';
import { collectResultRows, resolveMappedRowId } from './result-left-actions';
import type { SortExtraControl, SortMode } from './result-sort-controller';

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

export interface PersistedRuneSelection {
  weaponKey?: string;
  armourKey?: string;
}

export interface RuneSelectionStorage {
  load(): Promise<PersistedRuneSelection | null>;
  save(selection: PersistedRuneSelection): Promise<void>;
}

interface RuneOptionSpec<TConfig> {
  key: string;
  label: string;
  shortLabel: string;
  meta?: string;
  group?: string;
  groupLabel?: string;
  config: TConfig;
}

interface RuneOptionDef<TConfig> {
  readonly key: string;
  readonly labelKey: I18nKey;
  readonly shortLabelKey: I18nKey;
  readonly metaKey?: I18nKey;
  readonly group: string;
  readonly groupLabelKey?: I18nKey;
  readonly config: TConfig;
}

const WEAPON_RUNE_DEFS: readonly RuneOptionDef<WeaponRuneConfig>[] = [
  {
    key: 'phys_20',
    labelKey: 'normalizer.rune.phys_20',
    shortLabelKey: 'normalizer.runeShort.phys_20',
    metaKey: 'normalizer.runeMeta.phys_20',
    group: 'physical',
    groupLabelKey: 'normalizer.group.physical',
    config: { type: 'phys_percent', value: 20 },
  },
  {
    key: 'phys_18',
    labelKey: 'normalizer.rune.phys_18',
    shortLabelKey: 'normalizer.runeShort.phys_18',
    metaKey: 'normalizer.runeMeta.phys_18',
    group: 'physical',
    config: { type: 'phys_percent', value: 18 },
  },
  {
    key: 'fire_17_20',
    labelKey: 'normalizer.rune.fire_17_20',
    shortLabelKey: 'normalizer.runeShort.fire_17_20',
    metaKey: 'normalizer.runeMeta.fire_17_20',
    group: 'elemental',
    groupLabelKey: 'normalizer.group.elemental',
    config: { type: 'flat_fire', value: 18.5 },
  },
  {
    key: 'fire_13_16',
    labelKey: 'normalizer.rune.fire_13_16',
    shortLabelKey: 'normalizer.runeShort.fire_13_16',
    metaKey: 'normalizer.runeMeta.fire_13_16',
    group: 'elemental',
    config: { type: 'flat_fire', value: 14.5 },
  },
  {
    key: 'cold_16_20',
    labelKey: 'normalizer.rune.cold_16_20',
    shortLabelKey: 'normalizer.runeShort.cold_16_20',
    metaKey: 'normalizer.runeMeta.cold_16_20',
    group: 'elemental',
    config: { type: 'flat_cold', value: 18 },
  },
  {
    key: 'cold_9_15',
    labelKey: 'normalizer.rune.cold_9_15',
    shortLabelKey: 'normalizer.runeShort.cold_9_15',
    metaKey: 'normalizer.runeMeta.cold_9_15',
    group: 'elemental',
    config: { type: 'flat_cold', value: 12 },
  },
  {
    key: 'lightning_1_40',
    labelKey: 'normalizer.rune.lightning_1_40',
    shortLabelKey: 'normalizer.runeShort.lightning_1_40',
    metaKey: 'normalizer.runeMeta.lightning_1_40',
    group: 'elemental',
    config: { type: 'flat_lightning', value: 20.5 },
  },
  {
    key: 'lightning_1_30',
    labelKey: 'normalizer.rune.lightning_1_30',
    shortLabelKey: 'normalizer.runeShort.lightning_1_30',
    metaKey: 'normalizer.runeMeta.lightning_1_30',
    group: 'elemental',
    config: { type: 'flat_lightning', value: 15.5 },
  },
  {
    key: 'none',
    labelKey: 'normalizer.rune.none',
    shortLabelKey: 'normalizer.runeShort.none',
    group: 'clean',
    config: { type: 'none', value: 0 },
  },
];

const ARMOUR_RUNE_DEFS: readonly RuneOptionDef<ArmourRuneConfig>[] = [
  {
    key: 'def_20',
    labelKey: 'normalizer.rune.def_20',
    shortLabelKey: 'normalizer.runeShort.def_20',
    metaKey: 'normalizer.runeMeta.def_20',
    group: 'defense',
    config: { type: 'def_percent', value: 20 },
  },
  {
    key: 'def_18',
    labelKey: 'normalizer.rune.def_18',
    shortLabelKey: 'normalizer.runeShort.def_18',
    metaKey: 'normalizer.runeMeta.def_18',
    group: 'defense',
    config: { type: 'def_percent', value: 18 },
  },
  {
    key: 'none',
    labelKey: 'normalizer.rune.none',
    shortLabelKey: 'normalizer.runeShort.none',
    group: 'clean',
    config: { type: 'none', value: 0 },
  },
];

function materializeRuneOptions<TConfig>(
  defs: readonly RuneOptionDef<TConfig>[],
): RuneOptionSpec<TConfig>[] {
  return defs.map((def) => ({
    key: def.key,
    label: t(def.labelKey),
    shortLabel: t(def.shortLabelKey),
    meta: def.metaKey ? t(def.metaKey) : undefined,
    group: def.group,
    groupLabel: def.groupLabelKey ? t(def.groupLabelKey) : undefined,
    config: def.config,
  }));
}

export function getWeaponRuneOptions(): RuneOptionSpec<WeaponRuneConfig>[] {
  return materializeRuneOptions(WEAPON_RUNE_DEFS);
}

export function getArmourRuneOptions(): RuneOptionSpec<ArmourRuneConfig>[] {
  return materializeRuneOptions(ARMOUR_RUNE_DEFS);
}

function getWeaponRuneKey(config: WeaponRuneConfig): string {
  const match = WEAPON_RUNE_DEFS.find(
    (def) => def.config.type === config.type && def.config.value === config.value,
  );
  return match ? match.key : WEAPON_RUNE_DEFS[0].key;
}

function getArmourRuneKey(config: ArmourRuneConfig): string {
  const match = ARMOUR_RUNE_DEFS.find(
    (def) => def.config.type === config.type && def.config.value === config.value,
  );
  return match ? match.key : ARMOUR_RUNE_DEFS[0].key;
}

function resolveWeaponConfigByKey(key: unknown): WeaponRuneConfig | undefined {
  if (typeof key !== 'string') return undefined;
  return WEAPON_RUNE_DEFS.find((def) => def.key === key)?.config;
}

function resolveArmourConfigByKey(key: unknown): ArmourRuneConfig | undefined {
  if (typeof key !== 'string') return undefined;
  return ARMOUR_RUNE_DEFS.find((def) => def.key === key)?.config;
}

export function parsePersistedRuneSelection(raw: unknown): PersistedRuneSelection | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { weaponKey?: unknown; armourKey?: unknown };
  const weaponKey =
    typeof candidate.weaponKey === 'string' && resolveWeaponConfigByKey(candidate.weaponKey)
      ? candidate.weaponKey
      : undefined;
  const armourKey =
    typeof candidate.armourKey === 'string' && resolveArmourConfigByKey(candidate.armourKey)
      ? candidate.armourKey
      : undefined;
  if (!weaponKey && !armourKey) return null;
  return { weaponKey, armourKey };
}

function createChromeRuneSelectionStorage(version: PoeVersion): RuneSelectionStorage {
  const storageKey = createVersionedStorageKeys(version).itemNormalizerRunes;
  return {
    async load() {
      const storageLocal = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
      if (!storageLocal?.get) return null;
      try {
        const data = await storageLocal.get([storageKey]);
        return parsePersistedRuneSelection(data?.[storageKey]);
      } catch {
        return null;
      }
    },
    async save(selection) {
      const storageLocal = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
      if (!storageLocal?.set) return;
      try {
        await storageLocal.set({ [storageKey]: selection });
      } catch {
        // 忽略無儲存權限或環境不可用時的錯誤
      }
    },
  };
}

export class ResultItemNormalizerAdapter {
  private enabled = true;
  private scopeActive = true;
  private disposed = false;
  private activeSearchId?: string;
  private normalizedMap: Record<string, NormalizedItemStats> = {};
  private runeConfig: RuneSubstitutionConfig = { ...DEFAULT_RUNE_CONFIG };
  private userOverrodeWeapon = false;
  private userOverrodeArmour = false;
  private readonly storage: RuneSelectionStorage;

  constructor(
    private readonly version: PoeVersion,
    private readonly doc: Document,
    private readonly cache: TradeResultCache,
    private readonly onMetricsChanged: () => void,
    private readonly isReordering: () => boolean,
    storage?: RuneSelectionStorage,
  ) {
    this.storage = storage ?? createChromeRuneSelectionStorage(version);
    if (this.version === 'poe2') {
      void this.hydrateSavedRunes();
    }
  }

  private async hydrateSavedRunes(): Promise<void> {
    const saved = await this.storage.load();
    if (this.disposed || !saved) return;

    const next: Partial<RuneSubstitutionConfig> = {};
    if (!this.userOverrodeWeapon && saved.weaponKey) {
      const resolved = resolveWeaponConfigByKey(saved.weaponKey);
      if (resolved) next.weaponRune = resolved;
    }
    if (!this.userOverrodeArmour && saved.armourKey) {
      const resolved = resolveArmourConfigByKey(saved.armourKey);
      if (resolved) next.armourRune = resolved;
    }
    if (!next.weaponRune && !next.armourRune) return;

    const weaponChanged =
      next.weaponRune !== undefined &&
      (next.weaponRune.type !== this.runeConfig.weaponRune.type ||
        next.weaponRune.value !== this.runeConfig.weaponRune.value);
    const armourChanged =
      next.armourRune !== undefined &&
      (next.armourRune.type !== this.runeConfig.armourRune.type ||
        next.armourRune.value !== this.runeConfig.armourRune.value);
    if (!weaponChanged && !armourChanged) return;

    this.applyRuneConfig(next, false);
  }

  isActive(): boolean {
    return this.version === 'poe2' && this.enabled && this.scopeActive;
  }

  getSortMetric(mode: SortMode, id: string): number | undefined {
    return getSortMetric(this.normalizedMap[id], mode);
  }

  getLeadingControls(): SortExtraControl[] {
    return [
      {
        type: 'weapon',
        getIcon: () => SWORD_SVG,
        getTitle: () => t('normalizer.btn.weaponTitle'),
        getHeader: () => t('normalizer.btn.weaponHeader'),
        getOptions: () =>
          getWeaponRuneOptions().map((opt) => ({
            key: opt.key,
            label: opt.label,
            meta: opt.meta,
            group: opt.group,
            groupLabel: opt.groupLabel,
            onSelect: () => this.setRuneConfig({ weaponRune: opt.config }),
          })),
        getState: () => {
          const currentKey = getWeaponRuneKey(this.runeConfig.weaponRune);
          const options = getWeaponRuneOptions();
          const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
          const labelWithMeta = currentOpt.meta
            ? `${currentOpt.label} (${currentOpt.meta})`
            : currentOpt.label;
          return {
            currentKey,
            titleText: t('normalizer.activeWeaponRune', { label: labelWithMeta }),
            headerText: t('normalizer.btn.weaponHeader'),
            buttonLabel: currentOpt.shortLabel,
            isActive: false,
            isMuted: currentKey === 'none',
          };
        },
      },
      {
        type: 'armour',
        getIcon: () => SHIELD_SVG,
        getTitle: () => t('normalizer.btn.armourTitle'),
        getHeader: () => t('normalizer.btn.armourHeader'),
        getOptions: () =>
          getArmourRuneOptions().map((opt) => ({
            key: opt.key,
            label: opt.label,
            meta: opt.meta,
            group: opt.group,
            groupLabel: opt.groupLabel,
            onSelect: () => this.setRuneConfig({ armourRune: opt.config }),
          })),
        getState: () => {
          const currentKey = getArmourRuneKey(this.runeConfig.armourRune);
          const options = getArmourRuneOptions();
          const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
          const labelWithMeta = currentOpt.meta
            ? `${currentOpt.label} (${currentOpt.meta})`
            : currentOpt.label;
          return {
            currentKey,
            titleText: t('normalizer.activeArmourRune', { label: labelWithMeta }),
            headerText: t('normalizer.btn.armourHeader'),
            buttonLabel: currentOpt.shortLabel,
            isActive: false,
            isMuted: currentKey === 'none',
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

    const itemsMap = createResultNormalizedItems([...batch.results], this.runeConfig);
    Object.assign(this.normalizedMap, itemsMap);

    const root = this.doc.querySelector(TRADE_RESULTS_SELECTOR);
    if (root && this.isActive()) {
      this.renderOnContainer(root);
    }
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
    this.applyRuneConfig(config, true);
  }

  private applyRuneConfig(config: Partial<RuneSubstitutionConfig>, persist: boolean): void {
    this.runeConfig = { ...this.runeConfig, ...config };
    if (persist) {
      void this.storage.save({
        weaponKey: getWeaponRuneKey(this.runeConfig.weaponRune),
        armourKey: getArmourRuneKey(this.runeConfig.armourRune),
      });
    }
    this.normalizedMap = {};
    const entries = this.activeSearchId ? this.cache.entriesForSearch(this.activeSearchId) : [];
    for (const entry of entries) {
      const stats = normalizePoe2Item(entry.item as RawPoeItem, this.runeConfig);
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
    this.resetState();
    removeResultEnhancementStyle('item-normalizer', this.doc);
  }

  private resetState(): void {
    this.activeSearchId = undefined;
    this.normalizedMap = {};
    this.removeInjectedElements();
  }

  private removeInjectedElements(): void {
    this.doc
      .querySelectorAll(
        '.poexd-inline-override, .poexd-additional, .poexd-left-badges, .poexd-stat-badges, .poexd-custom-additional',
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

function buildItemTooltipLines(
  stats: NormalizedItemStats,
  fieldLabel: string,
  targetText: string,
  diffText: string,
): string[] {
  const analysis = stats.socketAnalysis;
  const tooltipLines: string[] = [
    t('normalizer.tooltip.title'),
    `• ${fieldLabel}: ${targetText} (${diffText})`,
    t('normalizer.tooltip.slot', {
      slot: slotDisplayName(analysis.slot),
      limit: analysis.defaultLimit,
    }),
    `${t('normalizer.tooltip.socketsCurrent', {
      current: stats.socketsCount,
      filled: stats.filledSocketsCount,
    })}${
      analysis.canAddSockets
        ? t('normalizer.tooltip.canAddSockets', { target: analysis.targetSockets })
        : ''
    }${analysis.isCorrupted ? t('normalizer.tooltip.corrupted') : ''}`,
  ];
  if (analysis.lockedSockets > 0) {
    tooltipLines.push(
      t('normalizer.tooltip.lockedSockets', {
        locked: analysis.lockedSockets,
        overridable: analysis.overridableSockets,
      }),
    );
  }

  if (stats.type === 'weapon') {
    const w = stats as WeaponNormalizedStats;
    tooltipLines.push(
      t('normalizer.tooltip.cleanWeapon', {
        pdps: w.clean.pdps,
        edps: w.clean.edps,
        dps: w.clean.dps,
      }),
    );
    tooltipLines.push(
      t('normalizer.tooltip.potentialWeapon', {
        pdps: w.potential.pdps,
        edps: w.potential.edps,
        dps: w.potential.dps,
        diff: w.potential.diffDps >= 0 ? `+${w.potential.diffDps}` : `${w.potential.diffDps}`,
      }),
    );
  } else {
    const a = stats as ArmourNormalizedStats;
    tooltipLines.push(
      t('normalizer.tooltip.cleanArmour', {
        total: a.clean.totalDefense,
        armour: a.clean.armour,
        evasion: a.clean.evasion,
        es: a.clean.energyShield,
      }),
    );
    tooltipLines.push(
      t('normalizer.tooltip.potentialArmour', {
        total: a.potential.totalDefense,
        diff:
          a.potential.diffTotalDefense >= 0
            ? `+${a.potential.diffTotalDefense}`
            : `${a.potential.diffTotalDefense}`,
      }),
    );
  }
  return tooltipLines;
}

function isCachedBadgeState(
  existing: HTMLElement | null,
  expectedVal: string,
  locale: string,
): boolean {
  return Boolean(
    existing &&
    existing.dataset?.poexdVal === expectedVal &&
    existing.dataset?.poexdLocale === locale,
  );
}

function readDisplayedPopupNumber(fieldSpan: Element): number | null {
  const valueNode = fieldSpan.querySelector('.colourAugmented, .colourDefault');
  const rawText = valueNode?.textContent?.trim();
  if (!rawText) return null;
  const parsed = Number.parseFloat(rawText);
  return Number.isFinite(parsed) ? parsed : null;
}

interface InlineOverrideSpec {
  field: string;
  current: number;
  potential: number;
}

function renderInlinePopupOverrides(doc: Document, row: Element, stats: NormalizedItemStats): void {
  const popupAdditional = row.querySelector('.itemPopupAdditional');
  if (!popupAdditional) return;

  const isWeapon = stats.type === 'weapon';
  const specs: InlineOverrideSpec[] = isWeapon
    ? [
        { field: 'dps', current: stats.current.dps, potential: stats.potential.dps },
        { field: 'pdps', current: stats.current.pdps, potential: stats.potential.pdps },
        { field: 'edps', current: stats.current.edps, potential: stats.potential.edps },
      ]
    : [
        { field: 'ar', current: stats.current.armour, potential: stats.potential.armour },
        { field: 'ev', current: stats.current.evasion, potential: stats.potential.evasion },
        {
          field: 'es',
          current: stats.current.energyShield,
          potential: stats.potential.energyShield,
        },
      ];

  const activeLocale = getActiveUiLocale();
  const labelText = isWeapon ? t('normalizer.stat.overrideDps') : t('normalizer.stat.overrideDef');
  const analysis = stats.socketAnalysis;

  for (const spec of specs) {
    const fieldSpan = popupAdditional.querySelector(`[data-field="${spec.field}"]`);
    if (!fieldSpan) continue;

    const existing = fieldSpan.querySelector('.poexd-inline-override') as HTMLElement | null;
    const isHidden = fieldSpan.classList?.contains('invisible');
    const displayedVal = readDisplayedPopupNumber(fieldSpan);
    const baseline = displayedVal ?? spec.current;
    const diff = isWeapon
      ? Math.round((spec.potential - baseline) * 100) / 100
      : spec.potential - baseline;

    if (isHidden || spec.potential <= 0 || Math.abs(diff) < 0.01) {
      if (existing) existing.remove();
      continue;
    }

    const targetText = String(spec.potential);
    const diffText = diff >= 0 ? `+${diff}` : `${diff}`;
    const cacheKey = `${targetText}|${diffText}|${stats.socketsCount}-${analysis.targetSockets}-${analysis.lockedSockets}`;
    if (isCachedBadgeState(existing, cacheKey, activeLocale)) {
      continue;
    }

    fieldSpan.querySelectorAll('.poexd-inline-override').forEach((el) => el.remove());

    const inline = doc.createElement('span');
    inline.className = 'poexd-inline-override';
    inline.setAttribute('data-poexd-field', spec.field);
    inline.dataset.poexdVal = cacheKey;
    inline.dataset.poexdLocale = activeLocale;
    inline.setAttribute(
      'title',
      buildItemTooltipLines(stats, labelText, targetText, diffText).join('\n'),
    );

    const arrow = doc.createElement('span');
    arrow.className = 'poexd-inline-arrow';
    arrow.textContent = '→';

    const value = doc.createElement('span');
    value.className = 'poexd-inline-val';
    value.textContent = targetText;

    inline.append(arrow, value);
    fieldSpan.appendChild(inline);
  }
}

function getSortMetric(stats: NormalizedItemStats | undefined, mode: SortMode): number | undefined {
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
      default:
        return 0;
    }
  }
  switch (mode) {
    case 'potential_def':
    case 'cp_ratio':
      return stats.potential.totalDefense;
    case 'potential_armour':
      return stats.potential.armour;
    case 'potential_evasion':
      return stats.potential.evasion;
    case 'potential_es':
      return stats.potential.energyShield;
    default:
      return 0;
  }
}

const SLOT_I18N_KEYS: Record<string, I18nKey> = {
  two_hand_weapon: 'normalizer.slot.two_hand_weapon',
  one_hand_weapon: 'normalizer.slot.one_hand_weapon',
  offhand: 'normalizer.slot.offhand',
  body_armour: 'normalizer.slot.body_armour',
  helmet: 'normalizer.slot.helmet',
  gloves: 'normalizer.slot.gloves',
  boots: 'normalizer.slot.boots',
  accessory: 'normalizer.slot.accessory',
};

function slotDisplayName(slot: string): string {
  return t(SLOT_I18N_KEYS[slot] ?? 'normalizer.slot.other');
}
