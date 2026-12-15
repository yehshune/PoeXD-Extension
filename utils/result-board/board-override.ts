/**
 * 搜尋結果看板（Result Board）的 PoE 2 符文覆寫（Rune Override）動態指標計算與篩選（ADR-0027）。
 *
 * 依使用者目前的 PoE 2 符文覆寫設定即時重算看板內每一筆結果的覆寫後指標與落地性價比，
 * 僅回報目前搜尋結果批次中實際存在（> 0）的指標，供動態二次篩選與看板排序使用。
 */
import type { I18nKey } from '@/utils/i18n';
import {
  normalizePoe2Item,
  type NormalizePoe2Options,
  type NormalizedItemStats,
  type RuneSubstitutionConfig,
} from '@/utils/poe2-item-normalizer';
import { getArmourPrimaryMetric } from '@/utils/poe2-normalizer/display';
import {
  getEffectiveArmourDefenseFocus,
  sumFocusedArmourDefense,
} from '@/utils/poe2-normalizer/types';
import { convertPrice, type CurrencyRateSnapshot } from '@/utils/price-comparison';
import type { BoardEntry } from './board-entry';

export type BoardOverrideMetricKey =
  | 'potential_dps'
  | 'potential_pdps'
  | 'potential_edps'
  | 'potential_dph'
  | 'potential_pdph'
  | 'potential_edph'
  | 'potential_def'
  | 'potential_ward'
  | 'potential_block'
  | 'potential_spirit';

export type BoardOverrideSortMode =
  | 'override-dps'
  | 'override-pdps'
  | 'override-edps'
  | 'override-dph'
  | 'override-pdph'
  | 'override-edph'
  | 'override-def'
  | 'override-ward'
  | 'override-block'
  | 'override-spirit'
  | 'override-cp';

export interface BoardOverrideFilter {
  readonly metric: BoardOverrideMetricKey;
  readonly min?: number;
  readonly max?: number;
}

export interface BoardOverrideEntryMetrics {
  readonly stats: NormalizedItemStats;
  readonly metrics: Partial<Record<BoardOverrideMetricKey, number>>;
  readonly cpRatio?: number;
}

export interface BoardOverrideMetricsResult {
  readonly byId: ReadonlyMap<string, BoardOverrideEntryMetrics>;
  readonly availableMetrics: readonly BoardOverrideMetricKey[];
}

export const BOARD_OVERRIDE_METRIC_ORDER: readonly BoardOverrideMetricKey[] = [
  'potential_dps',
  'potential_pdps',
  'potential_edps',
  'potential_dph',
  'potential_pdph',
  'potential_edph',
  'potential_def',
  'potential_ward',
  'potential_block',
  'potential_spirit',
];

export const BOARD_OVERRIDE_METRIC_LABEL_KEYS: Readonly<Record<BoardOverrideMetricKey, I18nKey>> = {
  potential_dps: 'normalizer.sortShort.potential_dps',
  potential_pdps: 'normalizer.sortShort.potential_pdps',
  potential_edps: 'normalizer.sortShort.potential_edps',
  potential_dph: 'normalizer.sortShort.potential_dph',
  potential_pdph: 'normalizer.sortShort.potential_pdph',
  potential_edph: 'normalizer.sortShort.potential_edph',
  potential_def: 'normalizer.sortShort.potential_def',
  potential_ward: 'normalizer.sortShort.potential_ward',
  potential_block: 'normalizer.sortShort.potential_block',
  potential_spirit: 'normalizer.sortShort.potential_spirit',
};

const SORT_MODE_TO_METRIC: Readonly<
  Record<Exclude<BoardOverrideSortMode, 'override-cp'>, BoardOverrideMetricKey>
> = {
  'override-dps': 'potential_dps',
  'override-pdps': 'potential_pdps',
  'override-edps': 'potential_edps',
  'override-dph': 'potential_dph',
  'override-pdph': 'potential_pdph',
  'override-edph': 'potential_edph',
  'override-def': 'potential_def',
  'override-ward': 'potential_ward',
  'override-block': 'potential_block',
  'override-spirit': 'potential_spirit',
};

export const BOARD_OVERRIDE_SORT_ORDER: readonly Exclude<BoardOverrideSortMode, 'override-cp'>[] = [
  'override-dps',
  'override-pdps',
  'override-edps',
  'override-dph',
  'override-pdph',
  'override-edph',
  'override-def',
  'override-ward',
  'override-block',
  'override-spirit',
];

const WEAPON_BOARD_METRICS: ReadonlySet<BoardOverrideMetricKey> = new Set([
  'potential_dps',
  'potential_pdps',
  'potential_edps',
  'potential_dph',
  'potential_pdph',
  'potential_edph',
]);

const ARMOUR_BOARD_METRICS: ReadonlySet<BoardOverrideMetricKey> = new Set([
  'potential_def',
  'potential_ward',
  'potential_block',
]);

export function resolveBoardOverridePresence(availableMetrics: readonly BoardOverrideMetricKey[]): {
  hasWeapons: boolean;
  hasArmours: boolean;
  hasSceptres: boolean;
} {
  let hasWeapons = false;
  let hasArmours = false;
  let hasSceptres = false;
  for (const key of availableMetrics) {
    if (WEAPON_BOARD_METRICS.has(key)) hasWeapons = true;
    else if (ARMOUR_BOARD_METRICS.has(key)) hasArmours = true;
    else if (key === 'potential_spirit') hasSceptres = true;
  }
  return { hasWeapons, hasArmours, hasSceptres };
}

export function resolveEffectiveOverrideMetric(
  metric: BoardOverrideMetricKey | null | undefined,
  availableMetrics: readonly BoardOverrideMetricKey[],
): BoardOverrideMetricKey | undefined {
  if (metric && availableMetrics.includes(metric)) return metric;
  return availableMetrics[0];
}

export function buildBoardOverrideMetrics(
  entries: readonly BoardEntry[],
  resolveItem: (id: string) => unknown,
  config: RuneSubstitutionConfig,
  options?: Omit<NormalizePoe2Options, 'listingPrice'>,
): BoardOverrideMetricsResult {
  const byId = new Map<string, BoardOverrideEntryMetrics>();
  const present = new Set<BoardOverrideMetricKey>();
  const rates: CurrencyRateSnapshot | undefined = options?.rates;

  for (const entry of entries) {
    const rawItem = resolveItem(entry.id);
    if (!rawItem) continue;
    const stats = normalizePoe2Item(rawItem, config, {
      ...options,
      listingPrice: entry.price,
    });
    if (!stats) continue;

    const metrics: Partial<Record<BoardOverrideMetricKey, number>> = {};
    let cpNumerator = 0;

    if (stats.type === 'weapon') {
      if (stats.potential.dps > 0) {
        metrics.potential_dps = stats.potential.dps;
        present.add('potential_dps');
      }
      if (stats.potential.pdps > 0) {
        metrics.potential_pdps = stats.potential.pdps;
        present.add('potential_pdps');
      }
      if (stats.potential.edps > 0) {
        metrics.potential_edps = stats.potential.edps;
        present.add('potential_edps');
      }
      if (stats.potential.dph > 0) {
        metrics.potential_dph = stats.potential.dph;
        present.add('potential_dph');
      }
      if (stats.potential.pdph > 0) {
        metrics.potential_pdph = stats.potential.pdph;
        present.add('potential_pdph');
      }
      if (stats.potential.edph > 0) {
        metrics.potential_edph = stats.potential.edph;
        present.add('potential_edph');
      }
      cpNumerator = stats.potential.dps;
    } else if (stats.type === 'sceptre') {
      if (stats.potential.spirit > 0) {
        metrics.potential_spirit = stats.potential.spirit;
        present.add('potential_spirit');
      }
      cpNumerator = stats.potential.spirit;
    } else {
      if (!stats.isPureWard && stats.potential.totalDefense > 0) {
        const focusedDef = sumFocusedArmourDefense(
          stats.potential,
          getEffectiveArmourDefenseFocus(config.armourRune),
        );
        if (focusedDef > 0) {
          metrics.potential_def = focusedDef;
          present.add('potential_def');
        }
      }
      if (stats.potential.ward > 0) {
        metrics.potential_ward = stats.potential.ward;
        present.add('potential_ward');
      }
      if (stats.hasShieldBlock && stats.potential.block > 0) {
        metrics.potential_block = stats.potential.block;
        present.add('potential_block');
      }
      cpNumerator = getArmourPrimaryMetric(stats, config).value;
    }

    const effectiveCost =
      stats.completionCost?.effectivePrimary ?? convertPrice(entry.price, rates);
    const cpRatio =
      cpNumerator > 0 &&
      typeof effectiveCost === 'number' &&
      Number.isFinite(effectiveCost) &&
      effectiveCost > 0
        ? cpNumerator / effectiveCost
        : undefined;

    byId.set(entry.id, { stats, metrics, cpRatio });
  }

  const availableMetrics = BOARD_OVERRIDE_METRIC_ORDER.filter((key) => present.has(key));
  return { byId, availableMetrics };
}

export function isOverrideFilterActive(
  filter: BoardOverrideFilter | undefined,
  availableMetrics: readonly BoardOverrideMetricKey[],
): boolean {
  if (!filter) return false;
  if (filter.min === undefined && filter.max === undefined) return false;
  return availableMetrics.includes(filter.metric);
}

export function matchesBoardOverrideFilter(
  entryMetrics: BoardOverrideEntryMetrics | undefined,
  filter: BoardOverrideFilter | undefined,
): boolean {
  if (!filter || (filter.min === undefined && filter.max === undefined)) return true;
  const val = entryMetrics?.metrics[filter.metric];
  if (typeof val !== 'number' || !Number.isFinite(val)) return false;
  if (filter.min !== undefined && val < filter.min) return false;
  if (filter.max !== undefined && val > filter.max) return false;
  return true;
}

export function availableBoardOverrideSortModes(
  availableMetrics: readonly BoardOverrideMetricKey[],
  conversionAvailable: boolean,
): BoardOverrideSortMode[] {
  if (availableMetrics.length === 0) return [];
  const modes: BoardOverrideSortMode[] = [];
  for (const mode of BOARD_OVERRIDE_SORT_ORDER) {
    if (availableMetrics.includes(SORT_MODE_TO_METRIC[mode])) {
      modes.push(mode);
    }
  }
  if (conversionAvailable && modes.length > 0) {
    modes.push('override-cp');
  }
  return modes;
}

export function getBoardOverrideSortValue(
  entryMetrics: BoardOverrideEntryMetrics | undefined,
  mode: BoardOverrideSortMode,
): number | undefined {
  if (!entryMetrics) return undefined;
  if (mode === 'override-cp') return entryMetrics.cpRatio;
  return entryMetrics.metrics[SORT_MODE_TO_METRIC[mode]];
}
