/**
 * PoE 2 符文覆寫（Rune Override）跨模組持久化、舊版鍵相容解析與變更訂閱（ADR-0027）。
 */
import { createVersionedStorageKeys } from '@/utils/storage-contracts';
import type { PoeVersion } from '@/utils/trade-context';
import {
  LEGACY_ARMOUR_KEY_MAP,
  LEGACY_WEAPON_KEY_MAP,
  resolveArmourConfigByKey,
  resolveSceptreConfigByKey,
  resolveWeaponConfigByKey,
} from './presets';
import {
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  DEFAULT_UI_RUNE_CONFIG,
  normalizeArmourDefenseFocus,
  type ArmourDefenseFocus,
  type PoE2SocketablesArtifact,
  type RuneBudgetTier,
  type RuneSubstitutionConfig,
} from './types';

export interface PersistedRuneSelection {
  weaponKey?: string;
  weaponTier?: RuneBudgetTier;
  weaponAllowApsCore?: boolean;
  weaponAllowChaosCore?: boolean;
  armourKey?: string;
  armourTier?: RuneBudgetTier;
  armourDefenseFocus?: ArmourDefenseFocus[];
  sceptreKey?: string;
}

export interface RuneSelectionStorage {
  load(): Promise<PersistedRuneSelection | null>;
  save(selection: PersistedRuneSelection): Promise<void>;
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
    rawWeaponKey && resolveWeaponConfigByKey(rawWeaponKey)
      ? (legacyW?.key ?? rawWeaponKey)
      : undefined;
  const weaponTier = parseTier(c.weaponTier) ?? legacyW?.tier;
  const weaponAllowApsCore =
    typeof c.weaponAllowApsCore === 'boolean' ? c.weaponAllowApsCore : undefined;
  const weaponAllowChaosCore =
    legacyW?.allowChaosCore !== undefined
      ? legacyW.allowChaosCore
      : typeof c.weaponAllowChaosCore === 'boolean'
        ? c.weaponAllowChaosCore
        : undefined;

  const rawArmourKey = typeof c.armourKey === 'string' ? c.armourKey : undefined;
  const legacyA = rawArmourKey ? LEGACY_ARMOUR_KEY_MAP[rawArmourKey] : undefined;
  const armourKey =
    rawArmourKey && resolveArmourConfigByKey(rawArmourKey)
      ? (legacyA?.key ?? rawArmourKey)
      : undefined;
  const armourTier = parseTier(c.armourTier) ?? legacyA?.tier;
  const armourDefenseFocus = normalizeArmourDefenseFocus(c.armourDefenseFocus);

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
    !armourDefenseFocus &&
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
    ...(armourDefenseFocus ? { armourDefenseFocus } : {}),
    ...(sceptreKey ? { sceptreKey } : {}),
  };
}

export function materializeRuneConfigFromSelection(
  selection: PersistedRuneSelection | null,
  catalog?: PoE2SocketablesArtifact,
): RuneSubstitutionConfig {
  const explicitWTier = selection?.weaponTier;
  const explicitATier = selection?.armourTier;
  const armourDefenseFocus = normalizeArmourDefenseFocus(selection?.armourDefenseFocus);
  const allowAps = selection?.weaponAllowApsCore ?? false;
  const allowChaos = selection?.weaponAllowChaosCore;
  return {
    weaponRune: (selection?.weaponKey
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
    armourRune: (selection?.armourKey
      ? resolveArmourConfigByKey(selection.armourKey, {
          tier: explicitATier,
          defenseFocus: armourDefenseFocus,
          catalog,
        })
      : undefined) ?? {
      ...DEFAULT_UI_RUNE_CONFIG.armourRune,
      tier: explicitATier ?? 'perfect',
      ...(armourDefenseFocus ? { defenseFocus: armourDefenseFocus } : {}),
    },
    sceptreRune: (selection?.sceptreKey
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
