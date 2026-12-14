/**
 * PoE 2 符文覆寫（Rune Override）精選選項定義與跨模組持久化設定（ADR-0027）。
 *
 * 由結果頁工具列、搜尋結果看板與釘選物品共用同一份 Preference（`chrome.storage.local`），
 * 並即時吃 `poe2/socketables.json` 的最新數值。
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
  DEFAULT_RUNE_CONFIG,
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  type ArmourRuneConfig,
  type PoE2SocketableEffectKind,
  type PoE2SocketablesArtifact,
  type RuneSubstitutionConfig,
  type SceptreRuneConfig,
  type WeaponRuneConfig,
} from './types';

export interface PersistedRuneSelection {
  weaponKey?: string;
  weaponAllowApsCore?: boolean;
  armourKey?: string;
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
  readonly augmentId?: string;
  readonly effectKind?: PoE2SocketableEffectKind;
  readonly config: TConfig;
}

export const WEAPON_RUNE_DEFS: readonly RuneOptionDef<WeaponRuneConfig>[] = [
  {
    key: 'auto_dps',
    labelKey: 'normalizer.rune.auto_dps',
    shortLabelKey: 'normalizer.runeShort.auto_dps',
    metaKey: 'normalizer.runeMeta.auto_dps',
    group: 'auto',
    groupLabelKey: 'normalizer.group.auto',
    config: { type: 'auto_dps', value: 0 },
  },
  {
    key: 'auto_phys',
    labelKey: 'normalizer.rune.auto_phys',
    shortLabelKey: 'normalizer.runeShort.auto_phys',
    metaKey: 'normalizer.runeMeta.auto_phys',
    group: 'auto',
    config: { type: 'auto_phys', value: 0 },
  },
  {
    key: 'phys_20',
    labelKey: 'normalizer.rune.phys_20',
    shortLabelKey: 'normalizer.runeShort.phys_20',
    metaKey: 'normalizer.runeMeta.phys_20',
    group: 'physical',
    groupLabelKey: 'normalizer.group.physical',
    augmentId: AUGMENT_IDS.perfectIron,
    effectKind: 'phys_percent',
    config: { type: 'phys_percent', value: 20, augmentId: AUGMENT_IDS.perfectIron },
  },
  {
    key: 'phys_18',
    labelKey: 'normalizer.rune.phys_18',
    shortLabelKey: 'normalizer.runeShort.phys_18',
    metaKey: 'normalizer.runeMeta.phys_18',
    group: 'physical',
    augmentId: AUGMENT_IDS.greaterIron,
    effectKind: 'phys_percent',
    config: { type: 'phys_percent', value: 18, augmentId: AUGMENT_IDS.greaterIron },
  },
  {
    key: 'phys_flat_9_12',
    labelKey: 'normalizer.rune.phys_flat_9_12',
    shortLabelKey: 'normalizer.runeShort.phys_flat_9_12',
    metaKey: 'normalizer.runeMeta.phys_flat_9_12',
    group: 'physical',
    augmentId: AUGMENT_IDS.greaterTempered,
    effectKind: 'flat_phys',
    config: { type: 'flat_phys', value: 10.5, augmentId: AUGMENT_IDS.greaterTempered },
  },
  {
    key: 'fire_17_20',
    labelKey: 'normalizer.rune.fire_17_20',
    shortLabelKey: 'normalizer.runeShort.fire_17_20',
    metaKey: 'normalizer.runeMeta.fire_17_20',
    group: 'elemental',
    groupLabelKey: 'normalizer.group.elemental',
    augmentId: AUGMENT_IDS.perfectDesert,
    effectKind: 'flat_fire',
    config: { type: 'flat_fire', value: 18.5, augmentId: AUGMENT_IDS.perfectDesert },
  },
  {
    key: 'fire_13_16',
    labelKey: 'normalizer.rune.fire_13_16',
    shortLabelKey: 'normalizer.runeShort.fire_13_16',
    metaKey: 'normalizer.runeMeta.fire_13_16',
    group: 'elemental',
    augmentId: AUGMENT_IDS.greaterDesert,
    effectKind: 'flat_fire',
    config: { type: 'flat_fire', value: 14.5, augmentId: AUGMENT_IDS.greaterDesert },
  },
  {
    key: 'cold_16_20',
    labelKey: 'normalizer.rune.cold_16_20',
    shortLabelKey: 'normalizer.runeShort.cold_16_20',
    metaKey: 'normalizer.runeMeta.cold_16_20',
    group: 'elemental',
    augmentId: AUGMENT_IDS.perfectGlacial,
    effectKind: 'flat_cold',
    config: { type: 'flat_cold', value: 18, augmentId: AUGMENT_IDS.perfectGlacial },
  },
  {
    key: 'cold_9_15',
    labelKey: 'normalizer.rune.cold_9_15',
    shortLabelKey: 'normalizer.runeShort.cold_9_15',
    metaKey: 'normalizer.runeMeta.cold_9_15',
    group: 'elemental',
    augmentId: AUGMENT_IDS.greaterGlacial,
    effectKind: 'flat_cold',
    config: { type: 'flat_cold', value: 12, augmentId: AUGMENT_IDS.greaterGlacial },
  },
  {
    key: 'lightning_1_40',
    labelKey: 'normalizer.rune.lightning_1_40',
    shortLabelKey: 'normalizer.runeShort.lightning_1_40',
    metaKey: 'normalizer.runeMeta.lightning_1_40',
    group: 'elemental',
    augmentId: AUGMENT_IDS.perfectStorm,
    effectKind: 'flat_lightning',
    config: { type: 'flat_lightning', value: 20.5, augmentId: AUGMENT_IDS.perfectStorm },
  },
  {
    key: 'lightning_1_30',
    labelKey: 'normalizer.rune.lightning_1_30',
    shortLabelKey: 'normalizer.runeShort.lightning_1_30',
    metaKey: 'normalizer.runeMeta.lightning_1_30',
    group: 'elemental',
    augmentId: AUGMENT_IDS.greaterStorm,
    effectKind: 'flat_lightning',
    config: { type: 'flat_lightning', value: 15.5, augmentId: AUGMENT_IDS.greaterStorm },
  },
  {
    key: 'chaos_19_29',
    labelKey: 'normalizer.rune.chaos_19_29',
    shortLabelKey: 'normalizer.runeShort.chaos_19_29',
    metaKey: 'normalizer.runeMeta.chaos_19_29',
    group: 'chaos',
    groupLabelKey: 'normalizer.group.chaos',
    augmentId: AUGMENT_IDS.citaqualotlChaos,
    effectKind: 'flat_chaos',
    config: { type: 'flat_chaos', value: 24, augmentId: AUGMENT_IDS.citaqualotlChaos },
  },
  {
    key: 'none',
    labelKey: 'normalizer.rune.none',
    shortLabelKey: 'normalizer.runeShort.none',
    group: 'clean',
    config: { type: 'none', value: 0 },
  },
];

export const ARMOUR_RUNE_DEFS: readonly RuneOptionDef<ArmourRuneConfig>[] = [
  {
    key: 'auto_def',
    labelKey: 'normalizer.rune.auto_def',
    shortLabelKey: 'normalizer.runeShort.auto_def',
    metaKey: 'normalizer.runeMeta.auto_def',
    group: 'auto',
    groupLabelKey: 'normalizer.group.auto',
    config: { type: 'auto_def', value: 0 },
  },
  {
    key: 'auto_ward',
    labelKey: 'normalizer.rune.auto_ward',
    shortLabelKey: 'normalizer.runeShort.auto_ward',
    metaKey: 'normalizer.runeMeta.auto_ward',
    group: 'auto',
    config: { type: 'auto_ward', value: 0 },
  },
  {
    key: 'def_20',
    labelKey: 'normalizer.rune.def_20',
    shortLabelKey: 'normalizer.runeShort.def_20',
    metaKey: 'normalizer.runeMeta.def_20',
    group: 'defense',
    groupLabelKey: 'normalizer.group.defense',
    augmentId: AUGMENT_IDS.perfectIron,
    effectKind: 'def_percent',
    config: { type: 'def_percent', value: 20, augmentId: AUGMENT_IDS.perfectIron },
  },
  {
    key: 'def_18',
    labelKey: 'normalizer.rune.def_18',
    shortLabelKey: 'normalizer.runeShort.def_18',
    metaKey: 'normalizer.runeMeta.def_18',
    group: 'defense',
    augmentId: AUGMENT_IDS.greaterIron,
    effectKind: 'def_percent',
    config: { type: 'def_percent', value: 18, augmentId: AUGMENT_IDS.greaterIron },
  },
  {
    key: 'def_foundations',
    labelKey: 'normalizer.rune.def_foundations',
    shortLabelKey: 'normalizer.runeShort.def_foundations',
    metaKey: 'normalizer.runeMeta.def_foundations',
    group: 'defense',
    augmentId: AUGMENT_IDS.foundations,
    config: { type: 'flat_def', value: 30, augmentId: AUGMENT_IDS.foundations },
  },
  {
    key: 'ward_30',
    labelKey: 'normalizer.rune.ward_30',
    shortLabelKey: 'normalizer.runeShort.ward_30',
    metaKey: 'normalizer.runeMeta.ward_30',
    group: 'ward',
    groupLabelKey: 'normalizer.group.ward',
    augmentId: AUGMENT_IDS.perfectWard,
    effectKind: 'flat_ward',
    config: { type: 'flat_ward', value: 30, augmentId: AUGMENT_IDS.perfectWard },
  },
  {
    key: 'ward_25',
    labelKey: 'normalizer.rune.ward_25',
    shortLabelKey: 'normalizer.runeShort.ward_25',
    metaKey: 'normalizer.runeMeta.ward_25',
    group: 'ward',
    augmentId: AUGMENT_IDS.greaterWard,
    effectKind: 'flat_ward',
    config: { type: 'flat_ward', value: 25, augmentId: AUGMENT_IDS.greaterWard },
  },
  {
    key: 'ward_20pct',
    labelKey: 'normalizer.rune.ward_20pct',
    shortLabelKey: 'normalizer.runeShort.ward_20pct',
    metaKey: 'normalizer.runeMeta.ward_20pct',
    group: 'ward',
    augmentId: AUGMENT_IDS.wardingReinforcement,
    effectKind: 'ward_percent',
    config: { type: 'ward_percent', value: 20, augmentId: AUGMENT_IDS.wardingReinforcement },
  },
  {
    key: 'block_15',
    labelKey: 'normalizer.rune.block_15',
    shortLabelKey: 'normalizer.runeShort.block_15',
    metaKey: 'normalizer.runeMeta.block_15',
    group: 'shield',
    groupLabelKey: 'normalizer.group.shield',
    augmentId: AUGMENT_IDS.oxIdol,
    effectKind: 'block_percent',
    config: { type: 'block_percent', value: 15, augmentId: AUGMENT_IDS.oxIdol },
  },
  {
    key: 'none',
    labelKey: 'normalizer.rune.none',
    shortLabelKey: 'normalizer.runeShort.none',
    group: 'clean',
    config: { type: 'none', value: 0 },
  },
];

export const SCEPTRE_RUNE_DEFS: readonly RuneOptionDef<SceptreRuneConfig>[] = [
  {
    key: 'spirit_15',
    labelKey: 'normalizer.rune.spirit_15',
    shortLabelKey: 'normalizer.runeShort.spirit_15',
    metaKey: 'normalizer.runeMeta.spirit_15',
    group: 'sceptre',
    augmentId: AUGMENT_IDS.rabbitIdol,
    effectKind: 'spirit_percent',
    config: { type: 'spirit_percent', value: 15, augmentId: AUGMENT_IDS.rabbitIdol },
  },
  {
    key: 'none',
    labelKey: 'normalizer.rune.none',
    shortLabelKey: 'normalizer.runeShort.none',
    group: 'clean',
    config: { type: 'none', value: 0 },
  },
];

function resolveDynamicValue<TConfig extends { value: number }>(
  def: RuneOptionDef<TConfig>,
  catalog: PoE2SocketablesArtifact,
): TConfig {
  if (!def.augmentId || !def.effectKind) return { ...def.config };
  const entry = findAugmentById(catalog, def.augmentId);
  const effect = getAugmentEffect(entry, def.effectKind);
  if (!effect) return { ...def.config };
  return { ...def.config, value: getEffectScalarValue(effect) };
}

function materializeRuneOptions<TConfig extends { value: number }>(
  defs: readonly RuneOptionDef<TConfig>[],
  catalog?: PoE2SocketablesArtifact,
): RuneOptionSpec<TConfig>[] {
  const active = getActivePoE2Socketables(catalog);
  return defs.map((def) => ({
    key: def.key,
    label: t(def.labelKey),
    shortLabel: t(def.shortLabelKey),
    meta: def.metaKey ? t(def.metaKey) : undefined,
    group: def.group,
    groupLabel: def.groupLabelKey ? t(def.groupLabelKey) : undefined,
    config: resolveDynamicValue(def, active),
  }));
}

export function getWeaponRuneOptions(
  catalog?: PoE2SocketablesArtifact,
): RuneOptionSpec<WeaponRuneConfig>[] {
  return materializeRuneOptions(WEAPON_RUNE_DEFS, catalog);
}

export function getArmourRuneOptions(
  catalog?: PoE2SocketablesArtifact,
): RuneOptionSpec<ArmourRuneConfig>[] {
  return materializeRuneOptions(ARMOUR_RUNE_DEFS, catalog);
}

export function getSceptreRuneOptions(
  catalog?: PoE2SocketablesArtifact,
): RuneOptionSpec<SceptreRuneConfig>[] {
  return materializeRuneOptions(SCEPTRE_RUNE_DEFS, catalog);
}

export function getWeaponRuneKey(config: WeaponRuneConfig): string {
  const match = WEAPON_RUNE_DEFS.find(
    (def) =>
      def.config.type === config.type &&
      (def.config.type === 'auto_dps' ||
        def.config.type === 'auto_phys' ||
        def.config.type === 'none' ||
        (config.augmentId && def.augmentId === config.augmentId) ||
        def.config.value === config.value),
  );
  return match ? match.key : 'phys_20';
}

export function getArmourRuneKey(config: ArmourRuneConfig): string {
  const match = ARMOUR_RUNE_DEFS.find(
    (def) =>
      def.config.type === config.type &&
      (def.config.type === 'auto_def' ||
        def.config.type === 'auto_ward' ||
        def.config.type === 'flat_def' ||
        def.config.type === 'none' ||
        (config.augmentId && def.augmentId === config.augmentId) ||
        def.config.value === config.value),
  );
  return match ? match.key : 'def_20';
}

export function getSceptreRuneKey(config: SceptreRuneConfig | undefined): string {
  const resolved = config ?? DEFAULT_SCEPTRE_RUNE_CONFIG;
  return resolved.type === 'none' ? 'none' : 'spirit_15';
}

export function resolveWeaponConfigByKey(
  key: unknown,
  allowApsCore = false,
  catalog?: PoE2SocketablesArtifact,
): WeaponRuneConfig | undefined {
  if (typeof key !== 'string') return undefined;
  const def = WEAPON_RUNE_DEFS.find((d) => d.key === key);
  if (!def) return undefined;
  return { ...resolveDynamicValue(def, getActivePoE2Socketables(catalog)), allowApsCore };
}

export function resolveArmourConfigByKey(
  key: unknown,
  catalog?: PoE2SocketablesArtifact,
): ArmourRuneConfig | undefined {
  if (typeof key !== 'string') return undefined;
  const def = ARMOUR_RUNE_DEFS.find((d) => d.key === key);
  if (!def) return undefined;
  return resolveDynamicValue(def, getActivePoE2Socketables(catalog));
}

export function resolveSceptreConfigByKey(
  key: unknown,
  catalog?: PoE2SocketablesArtifact,
): SceptreRuneConfig | undefined {
  if (typeof key !== 'string') return undefined;
  const def = SCEPTRE_RUNE_DEFS.find((d) => d.key === key);
  if (!def) return undefined;
  return resolveDynamicValue(def, getActivePoE2Socketables(catalog));
}

export function parsePersistedRuneSelection(raw: unknown): PersistedRuneSelection | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as {
    weaponKey?: unknown;
    weaponAllowApsCore?: unknown;
    armourKey?: unknown;
    sceptreKey?: unknown;
  };
  const weaponKey =
    typeof candidate.weaponKey === 'string' && resolveWeaponConfigByKey(candidate.weaponKey)
      ? candidate.weaponKey
      : undefined;
  const weaponAllowApsCore =
    typeof candidate.weaponAllowApsCore === 'boolean' ? candidate.weaponAllowApsCore : undefined;
  const armourKey =
    typeof candidate.armourKey === 'string' && resolveArmourConfigByKey(candidate.armourKey)
      ? candidate.armourKey
      : undefined;
  const sceptreKey =
    typeof candidate.sceptreKey === 'string' && resolveSceptreConfigByKey(candidate.sceptreKey)
      ? candidate.sceptreKey
      : undefined;
  if (!weaponKey && weaponAllowApsCore === undefined && !armourKey && !sceptreKey) return null;
  return { weaponKey, weaponAllowApsCore, armourKey, sceptreKey };
}

export function materializeRuneConfigFromSelection(
  selection: PersistedRuneSelection | null,
  catalog?: PoE2SocketablesArtifact,
): RuneSubstitutionConfig {
  const allowAps = selection?.weaponAllowApsCore ?? false;
  return {
    weaponRune:
      (selection?.weaponKey
        ? resolveWeaponConfigByKey(selection.weaponKey, allowAps, catalog)
        : undefined) ?? { ...DEFAULT_RUNE_CONFIG.weaponRune, allowApsCore: allowAps },
    armourRune:
      (selection?.armourKey ? resolveArmourConfigByKey(selection.armourKey, catalog) : undefined) ??
      { ...DEFAULT_RUNE_CONFIG.armourRune },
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
