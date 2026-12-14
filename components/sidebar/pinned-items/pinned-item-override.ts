/**
 * 釘選物品的 PoE 2 符文覆寫（Rune Override）即時試算摘要（ADR-0027）。
 *
 * 保持 ADR-0017 原則：不在釘選快照內保存試算結果，永遠依使用者目前的 PoE 2 符文設定即時重算，
 * 舊版缺少 `socketedItems` 的快照會自動優雅降級而不報錯。
 */
import { t } from '@/utils/i18n';
import type { PinnedItemSnapshot } from '@/utils/pinned-items';
import {
  normalizePoe2Item,
  type NormalizePoe2Options,
  type NormalizedItemStats,
  type RuneSubstitutionConfig,
} from '@/utils/poe2-item-normalizer';
import {
  formatLocalizedPoe2ItemName,
  formatPrimaryCurrencyCost,
  getArmourPrimaryMetric,
} from '@/utils/poe2-normalizer/display';

export interface PinnedOverrideSummary {
  readonly label: string;
  readonly valueText: string;
  readonly diffText: string;
  readonly isDown: boolean;
  readonly lockedSockets: number;
  readonly planText?: string;
  readonly effectiveCostText?: string;
  readonly tooltip: string;
}

function pickPrimaryMetric(
  stats: NormalizedItemStats,
  config: RuneSubstitutionConfig,
): { label: string; valueText: string; diff: number; potential: number } {
  if (stats.type === 'weapon') {
    return {
      label: t('normalizer.stat.overrideDps'),
      valueText: String(stats.potential.dps),
      diff: stats.potential.diffDps,
      potential: stats.potential.dps,
    };
  }
  if (stats.type === 'sceptre') {
    return {
      label: t('normalizer.stat.overrideSpirit'),
      valueText: String(stats.potential.spirit),
      diff: stats.potential.diffSpirit,
      potential: stats.potential.spirit,
    };
  }
  const primary = getArmourPrimaryMetric(stats, config);
  if (primary.kind === 'block') {
    return {
      label: t('normalizer.stat.overrideBlock'),
      valueText: `${primary.value}%`,
      diff: primary.diff,
      potential: primary.value,
    };
  }
  if (primary.kind === 'ward') {
    return {
      label: t('normalizer.stat.overrideWard'),
      valueText: String(primary.value),
      diff: primary.diff,
      potential: primary.value,
    };
  }
  return {
    label: t('normalizer.stat.overrideDef'),
    valueText: String(primary.value),
    diff: primary.diff,
    potential: primary.value,
  };
}

export function resolvePinnedOverrideSummary(
  snapshot: PinnedItemSnapshot,
  config: RuneSubstitutionConfig,
  options?: Omit<NormalizePoe2Options, 'listingPrice'>,
): PinnedOverrideSummary | undefined {
  if (snapshot.gameVersion !== 'poe2') return undefined;
  const listingPrice = snapshot.listing.price
    ? { amount: snapshot.listing.price.amount, currency: snapshot.listing.price.currency }
    : undefined;

  const stats = normalizePoe2Item(snapshot.item, config, {
    ...options,
    listingPrice,
  });
  if (!stats) return undefined;

  const metric = pickPrimaryMetric(stats, config);
  const lockedSockets = stats.socketAnalysis.lockedSockets;
  const completionTotal = stats.completionCost?.totalPrimary ?? 0;

  if (metric.potential <= 0) return undefined;
  if (Math.abs(metric.diff) < 0.01 && lockedSockets === 0 && completionTotal <= 0) {
    return undefined;
  }

  const diffText = metric.diff >= 0 ? `+${metric.diff}` : `${metric.diff}`;
  const planText =
    stats.plan.length > 0
      ? stats.plan.map((p) => `${p.count}× ${formatLocalizedPoe2ItemName(p.name)}`).join(' + ')
      : undefined;

  let effectiveCostText: string | undefined;
  if (
    stats.completionCost &&
    stats.completionCost.effectivePrimary !== undefined &&
    stats.completionCost.totalPrimary > 0
  ) {
    effectiveCostText = `${t('normalizer.hover.effectiveCost')} ${formatPrimaryCurrencyCost(stats.completionCost.effectivePrimary, stats.completionCost.primaryCurrency)}`;
  }

  const tooltipLines = [
    `${metric.label}: ${metric.valueText} (${diffText})`,
    ...(planText ? [`${t('normalizer.hover.plan')}: ${planText}`] : []),
    ...(lockedSockets > 0
      ? [t('normalizer.hover.lockedList', { count: lockedSockets })]
      : []),
    ...(effectiveCostText ? [effectiveCostText] : []),
  ];

  return {
    label: metric.label,
    valueText: metric.valueText,
    diffText,
    isDown: metric.diff < 0,
    lockedSockets,
    planText,
    effectiveCostText,
    tooltip: tooltipLines.join('\n'),
  };
}
