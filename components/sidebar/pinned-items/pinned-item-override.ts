/**
 * 釘選物品的 PoE 2 符文覆寫（Rune Override）即時試算摘要（ADR-0027）。
 *
 * 保持 ADR-0017 原則：不在釘選快照內保存試算結果，永遠依使用者目前的 PoE 2 符文設定即時重算，
 * 舊版缺少 `socketedItems` 的快照會自動優雅降級而不報錯。
 */
import type { PinnedItemSnapshot } from '@/utils/pinned-items';
import {
  normalizePoe2Item,
  type NormalizePoe2Options,
  type RuneSubstitutionConfig,
} from '@/utils/poe2-item-normalizer';
import {
  formatNormalizedOverrideSummary,
  type NormalizedOverrideSummary,
} from '@/utils/poe2-normalizer/display';

export type PinnedOverrideSummary = NormalizedOverrideSummary;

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

  return formatNormalizedOverrideSummary(stats, config);
}
