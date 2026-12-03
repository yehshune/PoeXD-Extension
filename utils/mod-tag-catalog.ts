/**
 * 詞綴選擇器的詞綴標籤目錄（`ImplicitTags`）與同群組互斥（`ModFamily`）純邏輯。
 *
 * - 隱藏純催化劑內部子標籤（`elemental_damage` / `physical_damage` / `chaos_damage`），
 *   避免 UI 出現「元素 + 元素傷害 + 傷害」重複標籤。
 * - 提供標籤分組、未展開列優先排序、同類別互斥分群，以及已選詞綴衝突偵測。
 */
import type { ModGroup } from '@/components/sidebar/types';

export type ModTagGroupId = 'element' | 'combat' | 'defence';
export type TagMatchMode = 'all' | 'any';

/** 僅供催化劑計算使用、不在詞綴選擇器 UI 重複顯示的子標籤 */
const CATALYST_ONLY_TAGS = new Set(['elemental_damage', 'physical_damage', 'chaos_damage']);

export interface ModTagGroupSpec {
  id: ModTagGroupId;
  tags: readonly string[];
}

/** 標籤篩選 Popover 的 3 大語意分組 */
export const MOD_TAG_GROUPS: readonly ModTagGroupSpec[] = [
  {
    id: 'element',
    tags: ['fire', 'cold', 'lightning', 'physical', 'chaos', 'elemental', 'damage'],
  },
  {
    id: 'combat',
    tags: [
      'attack',
      'caster',
      'critical',
      'speed',
      'ailment',
      'bleed',
      'poison',
      'minion',
      'gem',
      'aura',
      'curse',
    ],
  },
  {
    id: 'defence',
    tags: [
      'life',
      'mana',
      'defences',
      'armour',
      'evasion',
      'energy_shield',
      'resistance',
      'attribute',
      'drop',
      'charm',
    ],
  },
];

/**
 * 未展開詞綴列的標籤顯示優先序：具體屬性與流派標籤優先，
 * 較泛用的上層標籤（`elemental`、`damage`、`defences`）排在後方。
 */
const DISPLAY_PRIORITY_ORDER: readonly string[] = [
  'fire',
  'cold',
  'lightning',
  'physical',
  'chaos',
  'attack',
  'caster',
  'minion',
  'gem',
  'life',
  'mana',
  'resistance',
  'speed',
  'critical',
  'attribute',
  'armour',
  'evasion',
  'energy_shield',
  'ailment',
  'bleed',
  'poison',
  'aura',
  'curse',
  'charm',
  'drop',
  'defences',
  'elemental',
  'damage',
];

const DISPLAY_PRIORITY_INDEX = new Map(DISPLAY_PRIORITY_ORDER.map((tag, index) => [tag, index]));

export type ModTagTone =
  | 'fire'
  | 'cold'
  | 'lightning'
  | 'chaos'
  | 'physical'
  | 'elemental'
  | 'life'
  | 'mana'
  | 'defences'
  | 'caster'
  | 'attack'
  | 'speed'
  | 'critical'
  | 'minion'
  | 'gem';

/** PoE 詞綴標籤語意文字色鍵（實際色彩由 assets/main.css 的 --pxd-mod-tag-* 依深淺主題定義） */
const MOD_TAG_TONES: Readonly<Record<string, ModTagTone>> = {
  fire: 'fire',
  cold: 'cold',
  lightning: 'lightning',
  chaos: 'chaos',
  poison: 'chaos',
  physical: 'physical',
  bleed: 'physical',
  elemental: 'elemental',
  life: 'life',
  mana: 'mana',
  defences: 'defences',
  armour: 'defences',
  evasion: 'defences',
  energy_shield: 'defences',
  caster: 'caster',
  curse: 'caster',
  attack: 'attack',
  speed: 'speed',
  critical: 'critical',
  minion: 'minion',
  aura: 'minion',
  gem: 'gem',
};

/** 判斷是否為詞綴選擇器 UI 顯示用的詞綴標籤 */
export function isDisplayModTag(tag: string): boolean {
  return Boolean(tag) && !CATALYST_ONLY_TAGS.has(tag);
}

/** 過濾掉催化劑內部子標籤，並依顯示優先序去重排序 */
export function orderDisplayModTags(tags: readonly string[] | undefined): string[] {
  if (!tags || tags.length === 0) return [];
  const unique = Array.from(new Set(tags.filter(isDisplayModTag)));
  return unique.sort((a, b) => {
    const ai = DISPLAY_PRIORITY_INDEX.get(a) ?? 999;
    const bi = DISPLAY_PRIORITY_INDEX.get(b) ?? 999;
    return ai - bi || a.localeCompare(b);
  });
}

/** 取得詞綴標籤的語意色鍵（交由 CSS `[data-mod-tag-tone]` 套用主題文字色） */
export function getModTagTone(tag: string): ModTagTone | undefined {
  return MOD_TAG_TONES[tag];
}

/** 判斷詞綴是否符合已選（包含／排除）標籤條件 */
export function modMatchesSelectedTags(
  mod: Pick<ModGroup, 'tags'>,
  selectedTags: readonly string[],
  mode: TagMatchMode,
  excludedTags: readonly string[] = [],
): boolean {
  const modTags = mod.tags;
  if (excludedTags.length > 0 && modTags && modTags.length > 0) {
    if (excludedTags.some((tag) => modTags.includes(tag))) return false;
  }
  if (selectedTags.length === 0) return true;
  if (!modTags || modTags.length === 0) return false;
  if (mode === 'any') {
    return selectedTags.some((tag) => modTags.includes(tag));
  }
  return selectedTags.every((tag) => modTags.includes(tag));
}

export interface AvailableModTagOption {
  tag: string;
  count: number;
}

export interface AvailableModTagGroup {
  id: ModTagGroupId;
  options: AvailableModTagOption[];
}

export interface CollectAvailableModTagGroupsOptions {
  /** 已套用關鍵字、物等與前／後綴篩選後的詞綴清單（未提供時以 universeMods 計算） */
  filteredMods?: readonly Pick<ModGroup, 'tags'>[];
  selectedTags?: readonly string[];
  excludedTags?: readonly string[];
  tagMatchMode?: TagMatchMode;
}

/**
 * 統計目前物品類別的可用顯示標籤與動態筆數：
 * - 標籤清單由 `universeMods`（加上已選／已排除標籤）決定，篩選變動時按鈕位置保持穩定；
 * - 筆數隨目前篩選即時變動：
 *   - `all`（全部符合）：統計已套用全部篩選（含已選與已排除標籤）後，再疊加該標籤的剩餘筆數；
 *   - `any`（任一符合）：統計套用非標籤條件與已排除標籤後，該標籤可命中的筆數；
 *   - 已排除的標籤計數固定為 0。
 */
export function collectAvailableModTagGroups(
  universeMods: readonly Pick<ModGroup, 'tags'>[],
  options: CollectAvailableModTagGroupsOptions = {},
): AvailableModTagGroup[] {
  const selectedTags = options.selectedTags ?? [];
  const excludedTags = options.excludedTags ?? [];
  const mode = options.tagMatchMode ?? 'all';
  const excludedSet = new Set(excludedTags);

  const presentTags = new Set<string>();
  for (const mod of universeMods) {
    if (!mod.tags) continue;
    for (const tag of mod.tags) {
      if (isDisplayModTag(tag)) presentTags.add(tag);
    }
  }
  for (const tag of selectedTags) {
    if (isDisplayModTag(tag)) presentTags.add(tag);
  }
  for (const tag of excludedTags) {
    if (isDisplayModTag(tag)) presentTags.add(tag);
  }

  const sourceMods = options.filteredMods ?? universeMods;
  const countPool = sourceMods.filter((mod) => {
    if (excludedTags.length > 0 && mod.tags?.some((t) => excludedSet.has(t))) {
      return false;
    }
    if (mode === 'all' && selectedTags.length > 0) {
      if (!mod.tags || mod.tags.length === 0) return false;
      return selectedTags.every((t) => mod.tags!.includes(t));
    }
    return true;
  });

  const counts = new Map<string, number>();
  for (const mod of countPool) {
    if (!mod.tags) continue;
    const seen = new Set<string>();
    for (const tag of mod.tags) {
      if (!isDisplayModTag(tag) || seen.has(tag)) continue;
      seen.add(tag);
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  const groups: AvailableModTagGroup[] = [];
  for (const spec of MOD_TAG_GROUPS) {
    const optionsList: AvailableModTagOption[] = [];
    for (const tag of spec.tags) {
      if (!presentTags.has(tag)) continue;
      optionsList.push({
        tag,
        count: excludedSet.has(tag) ? 0 : (counts.get(tag) ?? 0),
      });
    }
    if (optionsList.length > 0) {
      groups.push({ id: spec.id, options: optionsList });
    }
  }
  return groups;
}

const isAffixGeneration = (generationType: string): boolean =>
  generationType === '1' || generationType === '2';

/** 決定單一欄內（同大類、同前／後綴）每條詞綴的主互斥群組（僅 ≥2 條共用時才成群） */
function resolveColumnClusterKeys(mods: readonly ModGroup[]): Map<string, string> {
  const familyCounts = new Map<string, number>();
  for (const mod of mods) {
    if (!isAffixGeneration(String(mod.generation_type)) || !mod.families?.length) continue;
    for (const fam of mod.families) {
      familyCounts.set(fam, (familyCounts.get(fam) ?? 0) + 1);
    }
  }
  const clusterByModId = new Map<string, string>();
  for (const mod of mods) {
    if (!isAffixGeneration(String(mod.generation_type)) || !mod.families?.length) continue;
    const shared = mod.families.find((fam) => (familyCounts.get(fam) ?? 0) >= 2);
    if (shared) clusterByModId.set(mod.id, shared);
  }
  return clusterByModId;
}

/**
 * 將同大類、同前／後綴欄內共用 `ModFamily`（≥2 條）的詞綴排在相鄰位置；
 * 每個群組維持其第一條詞綴原本出現的位置，單獨 1 條的詞綴順序不變。
 */
export function orderModsByMutexCluster(mods: readonly ModGroup[]): ModGroup[] {
  if (mods.length < 2) return [...mods];
  const clusterByModId = resolveColumnClusterKeys(mods);
  if (clusterByModId.size === 0) return [...mods];

  const buckets = new Map<string, ModGroup[]>();
  for (const mod of mods) {
    const cluster = clusterByModId.get(mod.id);
    if (!cluster) continue;
    const list = buckets.get(cluster);
    if (list) list.push(mod);
    else buckets.set(cluster, [mod]);
  }

  const emittedClusters = new Set<string>();
  const ordered: ModGroup[] = [];
  for (const mod of mods) {
    const cluster = clusterByModId.get(mod.id);
    if (!cluster) {
      ordered.push(mod);
      continue;
    }
    if (emittedClusters.has(cluster)) continue;
    emittedClusters.add(cluster);
    ordered.push(...(buckets.get(cluster) ?? []));
  }
  return ordered;
}

export type ColumnRenderSegment =
  | { kind: 'single'; key: string; mod: ModGroup }
  | { kind: 'cluster'; key: string; family: string; mods: ModGroup[] };

/**
 * 把已依 `orderModsByMutexCluster` 排序的單欄詞綴切成渲染區塊：
 * 相鄰且共享主互斥群組（≥2 條）者包成 `cluster`，其餘維持 `single`。
 */
export function partitionModsByMutexCluster(mods: readonly ModGroup[]): ColumnRenderSegment[] {
  if (mods.length === 0) return [];
  const clusterByModId = resolveColumnClusterKeys(mods);
  const segments: ColumnRenderSegment[] = [];

  let i = 0;
  while (i < mods.length) {
    const mod = mods[i];
    const cluster = clusterByModId.get(mod.id);
    if (!cluster) {
      segments.push({ kind: 'single', key: mod.id, mod });
      i++;
      continue;
    }
    const group: ModGroup[] = [mod];
    let j = i + 1;
    while (j < mods.length && clusterByModId.get(mods[j].id) === cluster) {
      group.push(mods[j]);
      j++;
    }
    if (group.length >= 2) {
      segments.push({
        kind: 'cluster',
        key: `mutex_${cluster}_${group[0].id}`,
        family: cluster,
        mods: group,
      });
    } else {
      segments.push({ kind: 'single', key: mod.id, mod });
    }
    i = j;
  }

  return segments;
}

export interface SelectedMutexInput {
  /** `selectedModsMap` 的鍵（`${modId}_${affinity}`） */
  selectionKey: string;
  modId: string;
  label: string;
  generationType: string;
  families?: readonly string[];
}

export interface MutexConflictSummary {
  /** 某個 `mod.id` 與哪些「其他已選前後綴」互斥（供左側列表顯示衝突提示） */
  conflictsByModId: ReadonlyMap<string, readonly string[]>;
  /** `selectedModsMap` 中彼此互斥的已選鍵 → 衝突對象名稱（供右側已選面板標示） */
  selectedConflictsByKey: ReadonlyMap<string, readonly string[]>;
  /** 存在 ≥2 條已選前後綴衝突的群組數量 */
  conflictGroupCount: number;
}

/**
 * 計算已選詞綴與詞綴池之間的 `ModFamily` 互斥提示（只針對前／後綴，固定詞與附魔不參與）。
 */
export function computeSelectedMutexConflicts(
  selectedItems: readonly SelectedMutexInput[],
  candidateMods: readonly ModGroup[],
): MutexConflictSummary {
  const selectedByFamily = new Map<string, SelectedMutexInput[]>();

  for (const item of selectedItems) {
    if (!isAffixGeneration(String(item.generationType)) || !item.families?.length) continue;
    for (const fam of item.families) {
      const list = selectedByFamily.get(fam);
      if (list) list.push(item);
      else selectedByFamily.set(fam, [item]);
    }
  }

  const selectedConflictsByKey = new Map<string, string[]>();
  let conflictGroupCount = 0;

  for (const entries of selectedByFamily.values()) {
    if (entries.length < 2) continue;
    conflictGroupCount++;
    for (const entry of entries) {
      const others = entries
        .filter((other) => other.selectionKey !== entry.selectionKey)
        .map((other) => other.label);
      if (others.length === 0) continue;
      const existing = selectedConflictsByKey.get(entry.selectionKey) ?? [];
      for (const label of others) {
        if (!existing.includes(label)) existing.push(label);
      }
      selectedConflictsByKey.set(entry.selectionKey, existing);
    }
  }

  const conflictsByModId = new Map<string, string[]>();
  if (selectedByFamily.size > 0) {
    for (const mod of candidateMods) {
      if (!isAffixGeneration(String(mod.generation_type)) || !mod.families?.length) continue;
      const labels: string[] = [];
      for (const fam of mod.families) {
        const selected = selectedByFamily.get(fam);
        if (!selected) continue;
        for (const item of selected) {
          if (item.modId === mod.id) continue;
          if (!labels.includes(item.label)) labels.push(item.label);
        }
      }
      if (labels.length > 0) {
        conflictsByModId.set(mod.id, labels);
      }
    }
  }

  return {
    conflictsByModId,
    selectedConflictsByKey,
    conflictGroupCount,
  };
}
