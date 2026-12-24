/**
 * 搜尋條件面板的 T 階選單資料：由搜尋條件推出裝備類別，再查同類別一般詞綴池的階級表。
 * 推不出類別（只有詞綴、沒有類別也認不出基底）或是傳奇時沒有階級表。
 */
import { loadModsTiersArtifact } from './affix-lexicon';
import type { OverlayCriteria } from './criteria-overlay';
import { loadExtensionJson } from './extension-json-cache';
import { modTypesForTradeCategory } from './official-category-resolver';
import { itemArtFor, loadItemArt } from './pob-item-art';
import { categoryOfTradeItem } from './similar-item-search/category';
import {
  createStatTierLookup,
  type StatTierLookup,
  type TierLadder,
} from './similar-item-search/tier-ladder';
import type { PoeVersion } from './trade-context';

/** 查階級需要的裝備資訊：有類別直接用，否則以英文基底名稱的圖示辨識 */
export interface TierTarget {
  category?: string;
  baseType?: string;
}

/** 只有一般隨機詞綴（含破裂）有階級；階級池的代碼一律以 `explicit.` 記錄 */
const TIERED_STAT = /^(?:explicit|fractured)\.(.+)$/;
const UNIQUE_RARITIES = new Set(['unique', 'uniquefoil']);

const lookups = new Map<string, StatTierLookup>();

function typeFilterOption(criteria: OverlayCriteria, field: string): string | undefined {
  const value = criteria.fields.find(
    (entry) => entry.section === 'type_filters' && entry.field === field,
  )?.value;
  return typeof value?.option === 'string' ? value.option : undefined;
}

/** 搜尋條件指定的裝備；傳奇的數值不分階，回傳 undefined */
export function tierTargetOfCriteria(criteria: OverlayCriteria): TierTarget | undefined {
  if (criteria.item?.name) return undefined;
  if (UNIQUE_RARITIES.has(typeFilterOption(criteria, 'rarity') ?? '')) return undefined;
  const category = criteria.sectionDisabled.type_filters
    ? undefined
    : typeFilterOption(criteria, 'category');
  const baseType = criteria.item?.type ?? undefined;
  if (!category && !baseType) return undefined;
  return { ...(category ? { category } : {}), ...(baseType ? { baseType } : {}) };
}

async function categoryOfBase(version: PoeVersion, baseType: string): Promise<string | undefined> {
  const art = await loadItemArt(loadExtensionJson, version);
  const image = art && itemArtFor(art, { kind: 'equipment', englishName: baseType });
  return image ? categoryOfTradeItem({ icon: image.url }, version) : undefined;
}

export async function loadStatTierLookup(
  version: PoeVersion,
  { category, baseType }: TierTarget,
): Promise<StatTierLookup | undefined> {
  const resolved = category ?? (baseType ? await categoryOfBase(version, baseType) : undefined);
  if (!resolved) return undefined;
  const allowedTypes = modTypesForTradeCategory(version, resolved, baseType);
  if (allowedTypes.size === 0) return undefined;
  const key = `${version}:${[...allowedTypes].sort().join(',')}`;
  const cached = lookups.get(key);
  if (cached) return cached;
  const artifact = await loadModsTiersArtifact(version);
  if (!artifact) return undefined;
  const lookup = createStatTierLookup(artifact, allowedTypes);
  lookups.set(key, lookup);
  return lookup;
}

/**
 * 一條搜尋條件的階級表。`value` 決定正負方向（沒有數值時視為正數）；
 * 只有 `isSource` 時數值才是裝備原本的數值，否則不標「原物品」那一階。
 */
export function statTierLadder(
  lookup: StatTierLookup | undefined,
  statId: string,
  value: number | undefined,
  isSource: boolean,
): TierLadder | undefined {
  const code = TIERED_STAT.exec(statId)?.[1];
  if (!lookup || !code) return undefined;
  const ladder = lookup(`explicit.${code}`, value || 1);
  return ladder && !isSource ? { steps: ladder.steps } : ladder;
}
