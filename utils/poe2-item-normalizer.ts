/**
 * PoE 2 裝備數值標準化器（Rune Override / 符文覆寫公開入口，ADR-0027）。
 *
 * 還原裝備在扣除現存局部增幅後的「淨底子數值（Clean Stats）」，
 * 並計算在可達孔數與可達品質上限下，套用指定目標增幅或自動最佳配符後的「潛力數值」與補裝／落地成本。
 */
import type { ListingPrice } from '@/utils/price-comparison';
import { normalizeArmour, normalizeSceptre } from './poe2-normalizer/armour';
import {
  analyzeSockets,
  decodePoeIconArtPath,
  getDefaultSocketLimit,
  isCasterWeapon,
  isExceptionalItem,
  isSceptreWeapon,
  isShieldOrBuckler,
  isSocketBoundAugment,
  isWandOrStaff,
  resolveEquipmentSlot,
} from './poe2-normalizer/slot-and-sockets';
import {
  DEFAULT_RUNE_CONFIG,
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  DEFAULT_UI_RUNE_CONFIG,
  type ArmourDefenseFocus,
  type ArmourDefenseValues,
  type ArmourNormalizedStats,
  type ArmourRuneConfig,
  type AugmentPlanItem,
  type CompletionCostBreakdown,
  type CompletionCostLine,
  type EquipmentSlot,
  type NormalizedItemStats,
  type NormalizePoe2Options,
  type PoE2AugmentTier,
  type PoE2AugmentType,
  type PoE2SocketableEffect,
  type PoE2SocketableEffectKind,
  type PoE2SocketableEntry,
  type PoE2SocketablesArtifact,
  type RawItemMod,
  type RawModEntry,
  type RawPoeItem,
  type RawSocketedItem,
  type RuneBudgetTier,
  type RuneSubstitutionConfig,
  type SceptreNormalizedStats,
  type SceptreRuneConfig,
  type SocketAnalysis,
  type WeaponNormalizedStats,
  type WeaponRuneConfig,
} from './poe2-normalizer/types';
import { normalizeWeapon } from './poe2-normalizer/weapon';

export {
  analyzeSockets,
  decodePoeIconArtPath,
  DEFAULT_RUNE_CONFIG,
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  DEFAULT_UI_RUNE_CONFIG,
  getDefaultSocketLimit,
  isCasterWeapon,
  isExceptionalItem,
  isSceptreWeapon,
  isShieldOrBuckler,
  isSocketBoundAugment,
  isWandOrStaff,
  resolveEquipmentSlot,
};
export type {
  ArmourDefenseFocus,
  ArmourDefenseValues,
  ArmourNormalizedStats,
  ArmourRuneConfig,
  AugmentPlanItem,
  CompletionCostBreakdown,
  CompletionCostLine,
  EquipmentSlot,
  NormalizedItemStats,
  NormalizePoe2Options,
  PoE2AugmentTier,
  PoE2AugmentType,
  PoE2SocketableEffect,
  PoE2SocketableEffectKind,
  PoE2SocketableEntry,
  PoE2SocketablesArtifact,
  RawItemMod,
  RawModEntry,
  RawPoeItem,
  RawSocketedItem,
  RuneBudgetTier,
  RuneSubstitutionConfig,
  SceptreNormalizedStats,
  SceptreRuneConfig,
  SocketAnalysis,
  WeaponNormalizedStats,
  WeaponRuneConfig,
};

/**
 * 試算並標準化 PoE 2 裝備數值（攻擊武器、傳統與符文保護防具、盾牌格擋、權杖精魂）
 */
export function normalizePoe2Item(
  item: RawPoeItem | unknown,
  config: RuneSubstitutionConfig = DEFAULT_RUNE_CONFIG,
  options?: NormalizePoe2Options,
): NormalizedItemStats | null {
  if (!item || typeof item !== 'object') return null;
  const raw = item as RawPoeItem;

  // 0. 權杖：若帶有精魂屬性則走權杖精魂覆寫試算；否則不參與攻擊武器試算
  if (isSceptreWeapon(raw)) {
    const slot = resolveEquipmentSlot(raw);
    const socketAnalysis = analyzeSockets(raw, slot, options?.socketables);
    return normalizeSceptre(raw, socketAnalysis, config, options);
  }

  // 法杖與長杖不具備局部攻擊 DPS 或精魂試算屬性
  if (isWandOrStaff(raw)) {
    return null;
  }

  const slot = resolveEquipmentSlot(raw);
  const socketAnalysis = analyzeSockets(raw, slot, options?.socketables);

  // 1. 攻擊武器（包含 dps, pdps 或 Attacks per Second 屬性）
  const isWeapon =
    raw.extended?.dps !== undefined ||
    raw.properties?.some(
      (p) =>
        p.type === 13 ||
        p.name.includes('Attacks per Second') ||
        p.name.includes('每秒攻擊次數') ||
        p.name.includes('每秒攻击次数'),
    );

  if (isWeapon) {
    return normalizeWeapon(raw, socketAnalysis, config, options);
  }

  // 2. 防具與盾牌（護甲 16、閃避 17、能量護盾 18、符文保護 54，或純格擋盾牌）
  const hasArmourProps =
    raw.extended?.ward !== undefined ||
    raw.properties?.some(
      (p) =>
        [15, 16, 17, 18, 54].includes(p.type ?? -1) ||
        p.name.includes('Armour') ||
        p.name.includes('Evasion') ||
        p.name.includes('Energy Shield') ||
        p.name.includes('Ward') ||
        p.name.includes('護甲') ||
        p.name.includes('閃避') ||
        p.name.includes('能量護盾') ||
        p.name.includes('保護') ||
        p.name.includes('格擋'),
    );

  if (hasArmourProps) {
    return normalizeArmour(raw, socketAnalysis, config, options);
  }

  return null;
}

/**
 * 批次解析官方 fetch 結果陣列
 */
export function createResultNormalizedItems(
  results: unknown,
  config: RuneSubstitutionConfig = DEFAULT_RUNE_CONFIG,
  options?: Omit<NormalizePoe2Options, 'listingPrice'>,
): Record<string, NormalizedItemStats> {
  if (!Array.isArray(results)) return {};
  const normalized: Record<string, NormalizedItemStats> = {};
  results.forEach((result) => {
    if (!result || typeof result !== 'object') return;
    const { id, item, listing } = result as {
      id?: unknown;
      item?: unknown;
      listing?: { price?: ListingPrice };
    };
    if (typeof id !== 'string' || !item) return;
    const listingPrice =
      listing?.price &&
      typeof listing.price.amount === 'number' &&
      typeof listing.price.currency === 'string'
        ? listing.price
        : undefined;
    const stats = normalizePoe2Item(
      item,
      config,
      options || listingPrice ? { ...options, listingPrice } : undefined,
    );
    if (stats) normalized[id] = stats;
  });
  return normalized;
}
