import { parseAffinityModGroupId, resolveScopedModGroupId } from '@/utils/affinity-registry';
import type { StatFilterOp, StatGroupFilterEntry } from '@/utils/stat-filter-rpc';
import type { ModGroup, ModTier } from './types';
import { getFirstOfficialId, getTierFilterBounds } from './utils';

/** 選擇器清單的一列：同一詞綴可能出現在多個大類，以大類區分 */
export interface AffixRow {
  key: string;
  mod: ModGroup;
  affinity: string;
  /** 寫入官方條件時記下的分組，用來辨認是哪一列加入的 */
  modGroup: string | undefined;
}

export interface AffixRowSelection {
  row: AffixRow;
  /** 這一列目前對應的那一條；複合詞綴會有多筆官方條件 */
  current: readonly StatGroupFilterEntry[];
  /** 這一列加入的全部條件，含較早加入的 */
  entries: readonly StatGroupFilterEntry[];
  /** 這一列總共加入了幾條 */
  count: number;
  /** 數值正好是「至少此階」的階級，有多階相符時以點選的那一階為準；不限或自訂數值為 null */
  tierIndex: number | null;
}

/** 目標群組裡同一詞綴、但不是由這一列加入的條件 */
export interface AffixRowOthers {
  count: number;
  categories: readonly (string | null)[];
}

interface StatPart {
  statId: string;
  min?: string;
  max?: string;
}

export const affixRowKey = (modId: string, affinity: string) => `${modId}_${affinity}`;

const allStatIds = (mod: ModGroup): string[] => [
  ...new Set(
    [mod, ...(mod.tiers ?? [])].flatMap((source) =>
      [...(source.ids ?? []), getFirstOfficialId(source)].filter((id): id is string => !!id),
    ),
  ),
];

/** 一列（或其中一階）要寫入的官方條件；沒有官方 ID 的子行略過 */
export function resolveStatParts(mod: ModGroup, tier?: ModTier): StatPart[] {
  const bounds = tier ? getTierFilterBounds(mod.key, tier).atLeast : undefined;
  const ids = tier?.ids ?? mod.ids;
  const statIds =
    ids && ids.length > 1 ? ids : [(tier && getFirstOfficialId(tier)) || getFirstOfficialId(mod)];
  return statIds.flatMap((statId, index) =>
    statId ? [{ statId, min: bounds?.mins?.[index], max: bounds?.maxs?.[index] }] : [],
  );
}

export function buildAffixRows(typeGroups: readonly ModGroup[]): AffixRow[] {
  return typeGroups.flatMap((mod) => {
    const source = mod.tiers?.[0] ?? mod;
    const affinities = mod.affinities?.length ? mod.affinities : ['normal'];
    const modGroup = resolveScopedModGroupId({
      baseModGroup: source.displayTemplate || source.displayKey || source.key || undefined,
      affinities: source.affinities?.length ? source.affinities : affinities,
      statIds: allStatIds(mod),
      typeGroups,
    });
    return affinities.map((affinity) => ({
      key: affixRowKey(mod.id, affinity),
      mod,
      affinity,
      modGroup,
    }));
  });
}

export function indexRowsByStatId(rows: readonly AffixRow[]): ReadonlyMap<string, AffixRow[]> {
  const index = new Map<string, AffixRow[]>();
  for (const row of rows) {
    for (const statId of allStatIds(row.mod)) {
      index.set(statId, [...(index.get(statId) ?? []), row]);
    }
  }
  return index;
}

const isSameBound = (bound: string | undefined, value: number | null) =>
  bound ? Number(bound) === value : value === null;

const hasBounds = (mod: ModGroup, tier: ModTier) =>
  resolveStatParts(mod, tier).some((part) => part.min || part.max);

/** chosen 為實際點選的階級；數值仍相符就沿用，否則由數值反推 */
function findTierIndex(
  mod: ModGroup,
  current: readonly StatGroupFilterEntry[],
  chosen: number | undefined,
): number | null {
  const tiers = mod.tiers ?? [];
  const isMatch = (tier: ModTier) => {
    const parts = resolveStatParts(mod, tier);
    return (
      parts.length === current.length &&
      parts.every((part) =>
        current.some(
          (entry) =>
            entry.statId === part.statId &&
            isSameBound(part.min, entry.min) &&
            isSameBound(part.max, entry.max),
        ),
      )
    );
  };
  const chosenTier = chosen === undefined ? undefined : tiers[chosen];
  if (chosen !== undefined && chosenTier && isMatch(chosenTier)) return chosen;
  // 沒有數值的階級與「不限」寫出來相同，只有一階時才能確定就是它
  const index = tiers.findLastIndex(
    (tier) => (tiers.length === 1 || hasBounds(mod, tier)) && isMatch(tier),
  );
  return index === -1 ? null : index;
}

const groupByStatId = (entries: readonly StatGroupFilterEntry[]) => {
  const groups = new Map<string, StatGroupFilterEntry[]>();
  for (const entry of entries) {
    groups.set(entry.statId, [...(groups.get(entry.statId) ?? []), entry]);
  }
  return [...groups.values()];
};

const templateOf = (modGroup: string | null | undefined) =>
  modGroup ? parseAffinityModGroupId(modGroup).template : null;

/**
 * 屬於目前類別的條件可能對應的列。同一詞綴在不同類別下，分組可能有或沒有大類前綴；
 * 條件改標成別的類別後沿用舊寫法，因此完全相同優先，其次只比對詞綴本身。
 * 沒有分組紀錄時，只有唯一可能的列才算。
 */
function findCandidateRows(entry: StatGroupFilterEntry, sharing: readonly AffixRow[]): AffixRow[] {
  if (!entry.modGroup) {
    const singles = sharing.filter((row) => resolveStatParts(row.mod).length === 1);
    return singles.length === 1 ? singles : [];
  }
  const exact = sharing.filter((row) => row.modGroup === entry.modGroup);
  if (exact.length > 0) return exact;
  const { affinity, template } = parseAffinityModGroupId(entry.modGroup);
  return sharing.filter((row) => {
    if (!row.modGroup) return false;
    const own = parseAffinityModGroupId(row.modGroup);
    return own.template === template && (affinity === null || own.affinity === null);
  });
}

/**
 * 從官方群組目前的條件推算清單上每一列的狀態。
 * 只有「同物品類別、同分組」的條件才屬於某一列；其餘同詞綴的條件只列入 others 供標示。
 * owners 記錄本次開啟期間由哪一列加入，用來區分分組名稱相同的列；
 * chosenTiers 記錄點選的階級，用來區分數值相同的階級。
 */
export function projectRowSelections(
  entries: readonly StatGroupFilterEntry[],
  rowsByStatId: ReadonlyMap<string, readonly AffixRow[]>,
  selectedType: string,
  owners: ReadonlyMap<string, string>,
  chosenTiers: ReadonlyMap<string, number> = new Map(),
): {
  selections: ReadonlyMap<string, AffixRowSelection>;
  others: ReadonlyMap<string, AffixRowOthers>;
} {
  const owned = new Map<string, { row: AffixRow; entries: StatGroupFilterEntry[] }>();
  const foreign = new Map<string, StatGroupFilterEntry[]>();

  for (const entry of entries) {
    const sharing = rowsByStatId.get(entry.statId) ?? [];
    const candidates =
      entry.bindingId && entry.category === selectedType ? findCandidateRows(entry, sharing) : [];
    const owner = entry.bindingId ? owners.get(entry.bindingId) : undefined;
    const row = candidates.find((candidate) => candidate.key === owner) ?? candidates[0];
    if (row) {
      const group = owned.get(row.key) ?? { row, entries: [] };
      owned.set(row.key, { row, entries: [...group.entries, entry] });
      continue;
    }
    for (const other of sharing) {
      const sameAffix = entry.modGroup
        ? templateOf(entry.modGroup) === templateOf(other.modGroup)
        : resolveStatParts(other.mod).length === 1;
      if (sameAffix) foreign.set(other.key, [...(foreign.get(other.key) ?? []), entry]);
    }
  }

  const selections = new Map(
    [...owned].map(([key, { row, entries: rowEntries }]) => {
      const byStat = groupByStatId(rowEntries);
      const current = byStat.map((group) => group[group.length - 1]!);
      const chosen = current
        .map(({ bindingId }) => (bindingId ? chosenTiers.get(bindingId) : undefined))
        .find((index) => index !== undefined);
      return [
        key,
        {
          row,
          current,
          entries: rowEntries,
          count: Math.max(...byStat.map((group) => group.length)),
          tierIndex: findTierIndex(row.mod, current, chosen),
        },
      ] as const;
    }),
  );
  const others = new Map(
    [...foreign].map(([key, rowEntries]) => [
      key,
      {
        count: Math.max(...groupByStatId(rowEntries).map((group) => group.length)),
        categories: [...new Set(rowEntries.map((entry) => entry.category))],
      },
    ]),
  );
  return { selections, others };
}

/** 新增一條；mod 的階級未指定時不限數值 */
export function planAdd(row: AffixRow, category: string, tier?: ModTier): StatFilterOp[] {
  return resolveStatParts(row.mod, tier).map((part) => ({
    kind: 'add',
    ...part,
    category,
    modGroup: row.modGroup,
  }));
}

const removeOps = (entries: readonly StatGroupFilterEntry[]): StatFilterOp[] =>
  entries.flatMap(({ bindingId }) => (bindingId ? [{ kind: 'remove', bindingId } as const] : []));

/** 移除目前這一條 */
export const planRemove = (selection: AffixRowSelection) => removeOps(selection.current);

/** 移除這一列加入的每一條 */
export const planRemoveAll = (selection: AffixRowSelection) => removeOps(selection.entries);

/** 把目前這一條改成指定階級：能沿用的條件改值，缺的補上，多的移除 */
export function planSetTier(
  selection: AffixRowSelection,
  category: string,
  tier: ModTier,
): StatFilterOp[] {
  const currentByStat = new Map(selection.current.map((entry) => [entry.statId, entry]));
  const wanted = planAdd(selection.row, category, tier);
  const wantedIds = new Set(wanted.map((op) => (op.kind === 'add' ? op.statId : '')));
  const stale = selection.current.filter((entry) => !wantedIds.has(entry.statId));
  return [
    ...wanted.map((op): StatFilterOp => {
      const bindingId = op.kind === 'add' ? currentByStat.get(op.statId)?.bindingId : undefined;
      return op.kind === 'add' && bindingId
        ? { kind: 'update', bindingId, min: op.min, max: op.max }
        : op;
    }),
    ...removeOps(stale),
  ];
}
