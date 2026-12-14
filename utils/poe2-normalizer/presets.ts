/**
 * PoE 2 符文覆寫（Rune Override）「自動推導 ｜ 手動插滿」雙模式選項定義與跨模組持久化（ADR-0027）。
 *
 * 設計原則：
 * - 預設「自動推導」讓使用者只選目標方向與符文預算階級（完美／高階），不再暴露令人困惑的獨立限 1 選項
 * - 「手動插滿」僅列出可插滿全孔的符文；武器正交 1 孔混插（攻速核心／混沌核心）在兩種模式皆可獨立勾選
 * - 完整向下相容舊版 `chrome.storage.local` 儲存鍵（如 `phys_18`、`def_foundations`、`chaos_19_29`）
 */
import { t, type I18nKey } from '@/utils/i18n';
import { createVersionedStorageKeys } from '@/utils/storage-contracts';
import type { PoeVersion } from '@/utils/trade-context';
import {
  AUGMENT_IDS,
  findAugmentById,
  getActivePoE2Socketables,
  getAugmentEffect,
  getEffectScalarValue,
} from './socketables';
import {
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  DEFAULT_UI_RUNE_CONFIG,
  type ArmourRuneConfig,
  type PoE2SocketableEffectKind,
  type PoE2SocketablesArtifact,
  type RuneBudgetTier,
  type RuneSubstitutionConfig,
  type SceptreRuneConfig,
  type WeaponRuneConfig,
} from './types';

export type RuneTabMode = 'auto' | 'manual';

export interface PersistedRuneSelection {
  weaponKey?: string;
  weaponTier?: RuneBudgetTier;
  weaponAllowApsCore?: boolean;
  weaponAllowChaosCore?: boolean;
  armourKey?: string;
  armourTier?: RuneBudgetTier;
  sceptreKey?: string;
}

export interface RuneSelectionStorage {
  load(): Promise<PersistedRuneSelection | null>;
  save(selection: PersistedRuneSelection): Promise<void>;
}

export interface RuneOptionSpec<TConfig> {
  key: string;
  label: string;
  shortLabel: string;
  meta?: string;
  /** 所屬模式分頁（'auto' | 'manual' | 'none'） */
  mode: RuneTabMode | 'none';
  group?: string;
  groupLabel?: string;
  config: TConfig;
}

interface TierVariantSpec<TConfig> {
  readonly labelKey: I18nKey;
  readonly shortLabelKey: I18nKey;
  readonly metaKey?: I18nKey;
  readonly augmentId?: string;
  readonly effectKind?: PoE2SocketableEffectKind;
  readonly config: TConfig;
}

interface TieredRuneOptionDef<TConfig> {
  readonly key: string;
  readonly mode: RuneTabMode | 'none';
  readonly group: string;
  readonly perfect: TierVariantSpec<TConfig>;
  readonly greater?: TierVariantSpec<TConfig>;
  readonly normal?: TierVariantSpec<TConfig>;
}

function autoWeaponDef(
  key: 'auto_dps' | 'auto_phys' | 'auto_elem',
  perfectMeta: I18nKey,
  greaterMeta: I18nKey,
  normalMeta: I18nKey,
): TieredRuneOptionDef<WeaponRuneConfig> {
  const labelKey = `normalizer.rune.${key}` as I18nKey;
  const shortLabelKey = `normalizer.runeShort.${key}` as I18nKey;
  return {
    key,
    mode: 'auto',
    group: 'auto',
    perfect: { labelKey, shortLabelKey, metaKey: perfectMeta, config: { type: key, value: 0, tier: 'perfect' } },
    greater: { labelKey, shortLabelKey, metaKey: greaterMeta, config: { type: key, value: 0, tier: 'greater' } },
    normal: { labelKey, shortLabelKey, metaKey: normalMeta, config: { type: key, value: 0, tier: 'normal' } },
  };
}

function autoArmourDef(
  key: 'auto_def' | 'auto_ward',
  perfectMeta: I18nKey,
  greaterMeta: I18nKey,
  normalMeta: I18nKey,
): TieredRuneOptionDef<ArmourRuneConfig> {
  const labelKey = `normalizer.rune.${key}` as I18nKey;
  const shortLabelKey = `normalizer.runeShort.${key}` as I18nKey;
  return {
    key,
    mode: 'auto',
    group: 'auto',
    perfect: { labelKey, shortLabelKey, metaKey: perfectMeta, config: { type: key, value: 0, tier: 'perfect' } },
    greater: { labelKey, shortLabelKey, metaKey: greaterMeta, config: { type: key, value: 0, tier: 'greater' } },
    normal: { labelKey, shortLabelKey, metaKey: normalMeta, config: { type: key, value: 0, tier: 'normal' } },
  };
}

export const WEAPON_RUNE_DEFS: readonly TieredRuneOptionDef<WeaponRuneConfig>[] = [
  autoWeaponDef('auto_dps', 'normalizer.runeMeta.auto_dps', 'normalizer.runeMeta.auto_dps_greater', 'normalizer.runeMeta.auto_dps_normal'),
  autoWeaponDef('auto_phys', 'normalizer.runeMeta.auto_phys', 'normalizer.runeMeta.auto_phys_greater', 'normalizer.runeMeta.auto_phys_normal'),
  autoWeaponDef('auto_elem', 'normalizer.runeMeta.auto_elem', 'normalizer.runeMeta.auto_elem_greater', 'normalizer.runeMeta.auto_elem_normal'),
  {
    key: 'phys_pct',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.phys_20',
      shortLabelKey: 'normalizer.runeShort.phys_20',
      metaKey: 'normalizer.runeMeta.phys_20',
      augmentId: AUGMENT_IDS.perfectIron,
      effectKind: 'phys_percent',
      config: { type: 'phys_percent', value: 20, tier: 'perfect', augmentId: AUGMENT_IDS.perfectIron },
    },
    greater: {
      labelKey: 'normalizer.rune.phys_18',
      shortLabelKey: 'normalizer.runeShort.phys_18',
      metaKey: 'normalizer.runeMeta.phys_18',
      augmentId: AUGMENT_IDS.greaterIron,
      effectKind: 'phys_percent',
      config: { type: 'phys_percent', value: 18, tier: 'greater', augmentId: AUGMENT_IDS.greaterIron },
    },
    normal: {
      labelKey: 'normalizer.rune.phys_16',
      shortLabelKey: 'normalizer.runeShort.phys_16',
      metaKey: 'normalizer.runeMeta.phys_16',
      augmentId: AUGMENT_IDS.iron,
      effectKind: 'phys_percent',
      config: { type: 'phys_percent', value: 16, tier: 'normal', augmentId: AUGMENT_IDS.iron },
    },
  },
  {
    key: 'phys_flat',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.phys_flat_9_12',
      shortLabelKey: 'normalizer.runeShort.phys_flat_9_12',
      metaKey: 'normalizer.runeMeta.phys_flat_9_12',
      augmentId: AUGMENT_IDS.greaterTempered,
      effectKind: 'flat_phys',
      config: { type: 'flat_phys', value: 10.5, tier: 'perfect', augmentId: AUGMENT_IDS.greaterTempered },
    },
    greater: {
      labelKey: 'normalizer.rune.phys_flat_9_12',
      shortLabelKey: 'normalizer.runeShort.phys_flat_9_12',
      metaKey: 'normalizer.runeMeta.phys_flat_9_12',
      augmentId: AUGMENT_IDS.greaterTempered,
      effectKind: 'flat_phys',
      config: { type: 'flat_phys', value: 10.5, tier: 'greater', augmentId: AUGMENT_IDS.greaterTempered },
    },
    normal: {
      labelKey: 'normalizer.rune.phys_flat_6_9',
      shortLabelKey: 'normalizer.runeShort.phys_flat_6_9',
      metaKey: 'normalizer.runeMeta.phys_flat_6_9',
      augmentId: AUGMENT_IDS.tempered,
      effectKind: 'flat_phys',
      config: { type: 'flat_phys', value: 7.5, tier: 'normal', augmentId: AUGMENT_IDS.tempered },
    },
  },
  {
    key: 'fire_flat',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.fire_17_20',
      shortLabelKey: 'normalizer.runeShort.fire_17_20',
      metaKey: 'normalizer.runeMeta.fire_17_20',
      augmentId: AUGMENT_IDS.perfectDesert,
      effectKind: 'flat_fire',
      config: { type: 'flat_fire', value: 18.5, tier: 'perfect', augmentId: AUGMENT_IDS.perfectDesert },
    },
    greater: {
      labelKey: 'normalizer.rune.fire_13_16',
      shortLabelKey: 'normalizer.runeShort.fire_13_16',
      metaKey: 'normalizer.runeMeta.fire_13_16',
      augmentId: AUGMENT_IDS.greaterDesert,
      effectKind: 'flat_fire',
      config: { type: 'flat_fire', value: 14.5, tier: 'greater', augmentId: AUGMENT_IDS.greaterDesert },
    },
    normal: {
      labelKey: 'normalizer.rune.fire_7_11',
      shortLabelKey: 'normalizer.runeShort.fire_7_11',
      metaKey: 'normalizer.runeMeta.fire_7_11',
      augmentId: AUGMENT_IDS.desert,
      effectKind: 'flat_fire',
      config: { type: 'flat_fire', value: 9, tier: 'normal', augmentId: AUGMENT_IDS.desert },
    },
  },
  {
    key: 'cold_flat',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.cold_16_20',
      shortLabelKey: 'normalizer.runeShort.cold_16_20',
      metaKey: 'normalizer.runeMeta.cold_16_20',
      augmentId: AUGMENT_IDS.perfectGlacial,
      effectKind: 'flat_cold',
      config: { type: 'flat_cold', value: 18, tier: 'perfect', augmentId: AUGMENT_IDS.perfectGlacial },
    },
    greater: {
      labelKey: 'normalizer.rune.cold_9_15',
      shortLabelKey: 'normalizer.runeShort.cold_9_15',
      metaKey: 'normalizer.runeMeta.cold_9_15',
      augmentId: AUGMENT_IDS.greaterGlacial,
      effectKind: 'flat_cold',
      config: { type: 'flat_cold', value: 12, tier: 'greater', augmentId: AUGMENT_IDS.greaterGlacial },
    },
    normal: {
      labelKey: 'normalizer.rune.cold_6_10',
      shortLabelKey: 'normalizer.runeShort.cold_6_10',
      metaKey: 'normalizer.runeMeta.cold_6_10',
      augmentId: AUGMENT_IDS.glacial,
      effectKind: 'flat_cold',
      config: { type: 'flat_cold', value: 8, tier: 'normal', augmentId: AUGMENT_IDS.glacial },
    },
  },
  {
    key: 'lightning_flat',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.lightning_1_40',
      shortLabelKey: 'normalizer.runeShort.lightning_1_40',
      metaKey: 'normalizer.runeMeta.lightning_1_40',
      augmentId: AUGMENT_IDS.perfectStorm,
      effectKind: 'flat_lightning',
      config: { type: 'flat_lightning', value: 20.5, tier: 'perfect', augmentId: AUGMENT_IDS.perfectStorm },
    },
    greater: {
      labelKey: 'normalizer.rune.lightning_1_30',
      shortLabelKey: 'normalizer.runeShort.lightning_1_30',
      metaKey: 'normalizer.runeMeta.lightning_1_30',
      augmentId: AUGMENT_IDS.greaterStorm,
      effectKind: 'flat_lightning',
      config: { type: 'flat_lightning', value: 15.5, tier: 'greater', augmentId: AUGMENT_IDS.greaterStorm },
    },
    normal: {
      labelKey: 'normalizer.rune.lightning_1_20',
      shortLabelKey: 'normalizer.runeShort.lightning_1_20',
      metaKey: 'normalizer.runeMeta.lightning_1_20',
      augmentId: AUGMENT_IDS.storm,
      effectKind: 'flat_lightning',
      config: { type: 'flat_lightning', value: 10.5, tier: 'normal', augmentId: AUGMENT_IDS.storm },
    },
  },
  {
    key: 'none',
    mode: 'none',
    group: 'clean',
    perfect: {
      labelKey: 'normalizer.rune.none',
      shortLabelKey: 'normalizer.runeShort.none',
      config: { type: 'none', value: 0, tier: 'perfect' },
    },
  },
];

export const ARMOUR_RUNE_DEFS: readonly TieredRuneOptionDef<ArmourRuneConfig>[] = [
  autoArmourDef('auto_def', 'normalizer.runeMeta.auto_def', 'normalizer.runeMeta.auto_def_greater', 'normalizer.runeMeta.auto_def_normal'),
  autoArmourDef('auto_ward', 'normalizer.runeMeta.auto_ward', 'normalizer.runeMeta.auto_ward_greater', 'normalizer.runeMeta.auto_ward_normal'),
  {
    key: 'auto_block',
    mode: 'auto',
    group: 'auto',
    perfect: {
      labelKey: 'normalizer.rune.auto_block',
      shortLabelKey: 'normalizer.runeShort.block_15',
      metaKey: 'normalizer.runeMeta.block_15',
      augmentId: AUGMENT_IDS.oxIdol,
      effectKind: 'block_percent',
      config: { type: 'block_percent', value: 15, tier: 'perfect', augmentId: AUGMENT_IDS.oxIdol },
    },
  },
  {
    key: 'def_pct',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.def_20',
      shortLabelKey: 'normalizer.runeShort.def_20',
      metaKey: 'normalizer.runeMeta.def_20',
      augmentId: AUGMENT_IDS.perfectIron,
      effectKind: 'def_percent',
      config: { type: 'def_percent', value: 20, tier: 'perfect', augmentId: AUGMENT_IDS.perfectIron },
    },
    greater: {
      labelKey: 'normalizer.rune.def_18',
      shortLabelKey: 'normalizer.runeShort.def_18',
      metaKey: 'normalizer.runeMeta.def_18',
      augmentId: AUGMENT_IDS.greaterIron,
      effectKind: 'def_percent',
      config: { type: 'def_percent', value: 18, tier: 'greater', augmentId: AUGMENT_IDS.greaterIron },
    },
    normal: {
      labelKey: 'normalizer.rune.def_16',
      shortLabelKey: 'normalizer.runeShort.def_16',
      metaKey: 'normalizer.runeMeta.def_16',
      augmentId: AUGMENT_IDS.iron,
      effectKind: 'def_percent',
      config: { type: 'def_percent', value: 16, tier: 'normal', augmentId: AUGMENT_IDS.iron },
    },
  },
  {
    key: 'ward_flat',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.ward_30',
      shortLabelKey: 'normalizer.runeShort.ward_30',
      metaKey: 'normalizer.runeMeta.ward_30',
      augmentId: AUGMENT_IDS.perfectWard,
      effectKind: 'flat_ward',
      config: { type: 'flat_ward', value: 30, tier: 'perfect', augmentId: AUGMENT_IDS.perfectWard },
    },
    greater: {
      labelKey: 'normalizer.rune.ward_25',
      shortLabelKey: 'normalizer.runeShort.ward_25',
      metaKey: 'normalizer.runeMeta.ward_25',
      augmentId: AUGMENT_IDS.greaterWard,
      effectKind: 'flat_ward',
      config: { type: 'flat_ward', value: 25, tier: 'greater', augmentId: AUGMENT_IDS.greaterWard },
    },
    normal: {
      labelKey: 'normalizer.rune.ward_20',
      shortLabelKey: 'normalizer.runeShort.ward_20',
      metaKey: 'normalizer.runeMeta.ward_20',
      augmentId: AUGMENT_IDS.ward,
      effectKind: 'flat_ward',
      config: { type: 'flat_ward', value: 20, tier: 'normal', augmentId: AUGMENT_IDS.ward },
    },
  },
  {
    key: 'ward_pct',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.ward_20pct',
      shortLabelKey: 'normalizer.runeShort.ward_20pct',
      metaKey: 'normalizer.runeMeta.ward_20pct',
      augmentId: AUGMENT_IDS.wardingReinforcement,
      effectKind: 'ward_percent',
      config: {
        type: 'ward_percent',
        value: 20,
        tier: 'perfect',
        augmentId: AUGMENT_IDS.wardingReinforcement,
      },
    },
  },
  {
    key: 'block_15',
    mode: 'manual',
    group: 'manual',
    perfect: {
      labelKey: 'normalizer.rune.block_15',
      shortLabelKey: 'normalizer.runeShort.block_15',
      metaKey: 'normalizer.runeMeta.block_15',
      augmentId: AUGMENT_IDS.oxIdol,
      effectKind: 'block_percent',
      config: { type: 'block_percent', value: 15, tier: 'perfect', augmentId: AUGMENT_IDS.oxIdol },
    },
  },
  {
    key: 'none',
    mode: 'none',
    group: 'clean',
    perfect: {
      labelKey: 'normalizer.rune.none',
      shortLabelKey: 'normalizer.runeShort.none',
      config: { type: 'none', value: 0, tier: 'perfect' },
    },
  },
];

export const SCEPTRE_RUNE_DEFS: readonly TieredRuneOptionDef<SceptreRuneConfig>[] = [
  {
    key: 'spirit_15',
    mode: 'auto',
    group: 'sceptre',
    perfect: {
      labelKey: 'normalizer.rune.spirit_15',
      shortLabelKey: 'normalizer.runeShort.spirit_15',
      metaKey: 'normalizer.runeMeta.spirit_15',
      augmentId: AUGMENT_IDS.rabbitIdol,
      effectKind: 'spirit_percent',
      config: { type: 'spirit_percent', value: 15, augmentId: AUGMENT_IDS.rabbitIdol },
    },
  },
  {
    key: 'none',
    mode: 'none',
    group: 'clean',
    perfect: {
      labelKey: 'normalizer.rune.none',
      shortLabelKey: 'normalizer.runeShort.none',
      config: { type: 'none', value: 0 },
    },
  },
];

function pickTierVariant<TConfig>(
  def: TieredRuneOptionDef<TConfig>,
  tier: RuneBudgetTier,
): TierVariantSpec<TConfig> {
  if (tier === 'normal' && def.normal) return def.normal;
  if (tier === 'greater' && def.greater) return def.greater;
  return def.perfect;
}

function resolveDynamicValue<TConfig extends { value: number }>(
  variant: TieredRuneOptionDef<TConfig>['perfect'],
  catalog: PoE2SocketablesArtifact,
): TConfig {
  if (!variant.augmentId || !variant.effectKind) return { ...variant.config };
  const entry = findAugmentById(catalog, variant.augmentId);
  const effect = getAugmentEffect(entry, variant.effectKind);
  if (!effect) return { ...variant.config };
  return { ...variant.config, value: getEffectScalarValue(effect) };
}

function materializeTieredOptions<TConfig extends { value: number }>(
  defs: readonly TieredRuneOptionDef<TConfig>[],
  tier: RuneBudgetTier,
  catalog?: PoE2SocketablesArtifact,
): RuneOptionSpec<TConfig>[] {
  const active = getActivePoE2Socketables(catalog);
  return defs.map((def) => {
    const variant = pickTierVariant(def, tier);
    return {
      key: def.key,
      label: t(variant.labelKey),
      shortLabel: t(variant.shortLabelKey),
      meta: variant.metaKey ? t(variant.metaKey) : undefined,
      mode: def.mode,
      group: def.group,
      config: resolveDynamicValue(variant, active),
    };
  });
}

export function getWeaponRuneOptions(
  catalog?: PoE2SocketablesArtifact,
  tier: RuneBudgetTier = 'perfect',
): RuneOptionSpec<WeaponRuneConfig>[] {
  return materializeTieredOptions(WEAPON_RUNE_DEFS, tier, catalog);
}

export function getArmourRuneOptions(
  catalog?: PoE2SocketablesArtifact,
  tier: RuneBudgetTier = 'perfect',
): RuneOptionSpec<ArmourRuneConfig>[] {
  return materializeTieredOptions(ARMOUR_RUNE_DEFS, tier, catalog);
}

export function getSceptreRuneOptions(
  catalog?: PoE2SocketablesArtifact,
): RuneOptionSpec<SceptreRuneConfig>[] {
  return materializeTieredOptions(SCEPTRE_RUNE_DEFS, 'perfect', catalog);
}

export function getWeaponRuneKey(config: WeaponRuneConfig): string {
  switch (config.type) {
    case 'auto_dps':
      return 'auto_dps';
    case 'auto_phys':
      return 'auto_phys';
    case 'auto_elem':
      return 'auto_elem';
    case 'phys_percent':
      return 'phys_pct';
    case 'flat_phys':
      return 'phys_flat';
    case 'flat_fire':
      return 'fire_flat';
    case 'flat_cold':
      return 'cold_flat';
    case 'flat_lightning':
      return 'lightning_flat';
    case 'none':
      return 'none';
    default:
      return 'auto_dps';
  }
}

export function getArmourRuneKey(config: ArmourRuneConfig, activeTab: RuneTabMode = 'auto'): string {
  switch (config.type) {
    case 'auto_def':
    case 'flat_def':
      return 'auto_def';
    case 'auto_ward':
      return 'auto_ward';
    case 'def_percent':
      return 'def_pct';
    case 'flat_ward':
      return 'ward_flat';
    case 'ward_percent':
      return 'ward_pct';
    case 'block_percent':
      return activeTab === 'manual' ? 'block_15' : 'auto_block';
    case 'none':
      return 'none';
    default:
      return 'auto_def';
  }
}

export function getSceptreRuneKey(config: SceptreRuneConfig | undefined): string {
  const resolved = config ?? DEFAULT_SCEPTRE_RUNE_CONFIG;
  return resolved.type === 'none' ? 'none' : 'spirit_15';
}

export function getWeaponTabForConfig(config: WeaponRuneConfig): RuneTabMode {
  return config.type === 'auto_dps' ||
    config.type === 'auto_phys' ||
    config.type === 'auto_elem' ||
    config.type === 'none'
    ? 'auto'
    : 'manual';
}

export function getArmourTabForConfig(config: ArmourRuneConfig): RuneTabMode {
  return config.type === 'auto_def' ||
    config.type === 'auto_ward' ||
    config.type === 'flat_def' ||
    config.type === 'none'
    ? 'auto'
    : 'manual';
}

/** 向下相容舊版持久化 key 映射表 */
const LEGACY_WEAPON_KEY_MAP: Readonly<
  Record<string, { key: string; tier?: RuneBudgetTier; allowChaosCore?: boolean }>
> = {
  phys_20: { key: 'phys_pct', tier: 'perfect' },
  phys_18: { key: 'phys_pct', tier: 'greater' },
  phys_flat_9_12: { key: 'phys_flat', tier: 'perfect' },
  fire_17_20: { key: 'fire_flat', tier: 'perfect' },
  fire_13_16: { key: 'fire_flat', tier: 'greater' },
  cold_16_20: { key: 'cold_flat', tier: 'perfect' },
  cold_9_15: { key: 'cold_flat', tier: 'greater' },
  lightning_1_40: { key: 'lightning_flat', tier: 'perfect' },
  lightning_1_30: { key: 'lightning_flat', tier: 'greater' },
  chaos_19_29: { key: 'auto_dps', tier: 'perfect', allowChaosCore: true },
};

const LEGACY_ARMOUR_KEY_MAP: Readonly<Record<string, { key: string; tier?: RuneBudgetTier }>> = {
  def_20: { key: 'def_pct', tier: 'perfect' },
  def_18: { key: 'def_pct', tier: 'greater' },
  def_foundations: { key: 'auto_def', tier: 'perfect' },
  ward_30: { key: 'ward_flat', tier: 'perfect' },
  ward_25: { key: 'ward_flat', tier: 'greater' },
  ward_20pct: { key: 'ward_pct', tier: 'perfect' },
};

export function resolveWeaponConfigByKey(
  key: unknown,
  options?: {
    tier?: RuneBudgetTier;
    allowApsCore?: boolean;
    allowChaosCore?: boolean;
    catalog?: PoE2SocketablesArtifact;
  },
): WeaponRuneConfig | undefined {
  if (typeof key !== 'string') return undefined;
  const legacy = LEGACY_WEAPON_KEY_MAP[key];
  const resolvedKey = legacy?.key ?? key;
  const tier = options?.tier ?? legacy?.tier ?? 'perfect';
  const def = WEAPON_RUNE_DEFS.find((d) => d.key === resolvedKey);
  if (!def) return undefined;
  const variant = pickTierVariant(def, tier);
  return {
    ...resolveDynamicValue(variant, getActivePoE2Socketables(options?.catalog)),
    tier,
    allowApsCore: Boolean(options?.allowApsCore),
    allowChaosCore: Boolean(options?.allowChaosCore ?? legacy?.allowChaosCore),
  };
}

export function resolveArmourConfigByKey(
  key: unknown,
  options?: { tier?: RuneBudgetTier; catalog?: PoE2SocketablesArtifact },
): ArmourRuneConfig | undefined {
  if (typeof key !== 'string') return undefined;
  const legacy = LEGACY_ARMOUR_KEY_MAP[key];
  const resolvedKey = legacy?.key ?? key;
  const tier = options?.tier ?? legacy?.tier ?? 'perfect';
  const def = ARMOUR_RUNE_DEFS.find((d) => d.key === resolvedKey);
  if (!def) return undefined;
  const variant = pickTierVariant(def, tier);
  return {
    ...resolveDynamicValue(variant, getActivePoE2Socketables(options?.catalog)),
    tier,
  };
}

export function resolveSceptreConfigByKey(
  key: unknown,
  catalog?: PoE2SocketablesArtifact,
): SceptreRuneConfig | undefined {
  if (typeof key !== 'string') return undefined;
  const def = SCEPTRE_RUNE_DEFS.find((d) => d.key === key);
  if (!def) return undefined;
  return resolveDynamicValue(def.perfect, getActivePoE2Socketables(catalog));
}

function parseTier(raw: unknown): RuneBudgetTier | undefined {
  return raw === 'perfect' || raw === 'greater' || raw === 'normal' ? raw : undefined;
}

export function parsePersistedRuneSelection(raw: unknown): PersistedRuneSelection | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const rawWeaponKey = typeof c.weaponKey === 'string' ? c.weaponKey : undefined;
  const legacyW = rawWeaponKey ? LEGACY_WEAPON_KEY_MAP[rawWeaponKey] : undefined;
  const weaponKey =
    rawWeaponKey && resolveWeaponConfigByKey(rawWeaponKey) ? (legacyW?.key ?? rawWeaponKey) : undefined;
  const weaponTier = parseTier(c.weaponTier) ?? legacyW?.tier;
  const weaponAllowApsCore =
    typeof c.weaponAllowApsCore === 'boolean' ? c.weaponAllowApsCore : undefined;
  const weaponAllowChaosCore =
    typeof c.weaponAllowChaosCore === 'boolean'
      ? c.weaponAllowChaosCore
      : legacyW?.allowChaosCore;

  const rawArmourKey = typeof c.armourKey === 'string' ? c.armourKey : undefined;
  const legacyA = rawArmourKey ? LEGACY_ARMOUR_KEY_MAP[rawArmourKey] : undefined;
  const armourKey =
    rawArmourKey && resolveArmourConfigByKey(rawArmourKey) ? (legacyA?.key ?? rawArmourKey) : undefined;
  const armourTier = parseTier(c.armourTier) ?? legacyA?.tier;

  const sceptreKey =
    typeof c.sceptreKey === 'string' && resolveSceptreConfigByKey(c.sceptreKey)
      ? c.sceptreKey
      : undefined;

  if (
    !weaponKey &&
    !weaponTier &&
    weaponAllowApsCore === undefined &&
    weaponAllowChaosCore === undefined &&
    !armourKey &&
    !armourTier &&
    !sceptreKey
  ) {
    return null;
  }
  return {
    ...(weaponKey ? { weaponKey } : {}),
    ...(weaponTier ? { weaponTier } : {}),
    ...(weaponAllowApsCore !== undefined ? { weaponAllowApsCore } : {}),
    ...(weaponAllowChaosCore !== undefined ? { weaponAllowChaosCore } : {}),
    ...(armourKey ? { armourKey } : {}),
    ...(armourTier ? { armourTier } : {}),
    ...(sceptreKey ? { sceptreKey } : {}),
  };
}

export function materializeRuneConfigFromSelection(
  selection: PersistedRuneSelection | null,
  catalog?: PoE2SocketablesArtifact,
): RuneSubstitutionConfig {
  const explicitWTier = selection?.weaponTier;
  const explicitATier = selection?.armourTier;
  const allowAps = selection?.weaponAllowApsCore ?? false;
  const allowChaos = selection?.weaponAllowChaosCore;
  return {
    weaponRune:
      (selection?.weaponKey
        ? resolveWeaponConfigByKey(selection.weaponKey, {
            tier: explicitWTier,
            allowApsCore: allowAps,
            allowChaosCore: allowChaos,
            catalog,
          })
        : undefined) ?? {
        ...DEFAULT_UI_RUNE_CONFIG.weaponRune,
        tier: explicitWTier ?? 'perfect',
        allowApsCore: allowAps,
        allowChaosCore: Boolean(allowChaos),
      },
    armourRune:
      (selection?.armourKey
        ? resolveArmourConfigByKey(selection.armourKey, { tier: explicitATier, catalog })
        : undefined) ?? {
        ...DEFAULT_UI_RUNE_CONFIG.armourRune,
        tier: explicitATier ?? 'perfect',
      },
    sceptreRune:
      (selection?.sceptreKey
        ? resolveSceptreConfigByKey(selection.sceptreKey, catalog)
        : undefined) ?? { ...DEFAULT_SCEPTRE_RUNE_CONFIG },
  };
}

export function createChromeRuneSelectionStorage(version: PoeVersion): RuneSelectionStorage {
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

/** 訂閱 PoE 2 符文覆寫設定變更（供看板與釘選物品即時連動） */
export function subscribePoe2RuneConfigChanges(
  onChange: (config: RuneSubstitutionConfig) => void,
  version: PoeVersion = 'poe2',
): () => void {
  const storageOnChanged = typeof chrome !== 'undefined' ? chrome.storage?.onChanged : undefined;
  if (!storageOnChanged?.addListener) return () => {};
  const storageKey = createVersionedStorageKeys(version).itemNormalizerRunes;
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== 'local' || !Object.hasOwn(changes, storageKey)) return;
    const parsed = parsePersistedRuneSelection(changes[storageKey]?.newValue);
    onChange(materializeRuneConfigFromSelection(parsed));
  };
  storageOnChanged.addListener(listener);
  return () => storageOnChanged.removeListener(listener);
}
