import { inject, provide, type InjectionKey, type Ref } from 'vue';
import type { GenerationFilter } from './composables/useAffixFilter';
import type { ModGroup, ModTier } from './types';

export interface ExistingNote {
  text: string;
  title: string;
}

/** 詞綴選擇器清單區塊（FilterAffixSection / ModItem）共用的精簡唯讀注入契約 */
export interface FilterAffixListContext {
  readonly generationFilter: Readonly<Ref<GenerationFilter>>;
  readonly searchQuery: Readonly<Ref<string>>;
  readonly expandedKeys: Readonly<Ref<ReadonlySet<string>>>;
  readonly itemLevelMax: Readonly<Ref<number | null>>;
  readonly conflictsByModId: Readonly<Ref<ReadonlyMap<string, readonly string[]>>>;
  readonly selectedTagSet: Readonly<Ref<ReadonlySet<string>>>;
  readonly excludedTagSet: Readonly<Ref<ReadonlySet<string>>>;
  readonly showModTags: Readonly<Ref<boolean>>;
  readonly isModSelected: (modId: string, affinity: string) => boolean;
  readonly isTierSelected: (idx: number, mod: ModGroup, affinity: string) => boolean;
  readonly getTierNumber: (tier: ModTier, idx: number, mod: ModGroup) => number;
  readonly toggleCategory: (label: string) => void;
  readonly toggleExpand: (key: string) => void;
  readonly toggleSelect: (mod: ModGroup, affinity: string) => void;
  readonly toggleTierSelect: (mod: ModGroup, tier: ModTier, idx: number, affinity: string) => void;
  /** 已加入的詞綴再加一條相同的 */
  readonly addAgain: (mod: ModGroup, affinity: string) => void;
  /** 沒有官方 ID 的詞綴或階級：把文字填進官方搜尋框 */
  readonly fillSearchBox: (mod: ModGroup, tier?: ModTier) => void;
  /** 目標群組裡同詞綴條件的補充說明；沒有需要提醒時為 null */
  readonly getExistingNote: (modId: string, affinity: string) => ExistingNote | null;
  readonly toggleTag: (tag: string) => void;
  readonly toggleExcludeTag: (tag: string) => void;
}

export const FILTER_AFFIX_LIST_CONTEXT_KEY: InjectionKey<FilterAffixListContext> =
  Symbol('poexd-filter-affix-list');

export function provideFilterAffixListContext(
  context: FilterAffixListContext,
): FilterAffixListContext {
  provide(FILTER_AFFIX_LIST_CONTEXT_KEY, context);
  return context;
}

export function useFilterAffixListContext(): FilterAffixListContext {
  const context = inject(FILTER_AFFIX_LIST_CONTEXT_KEY);
  if (!context) {
    throw new Error('useFilterAffixListContext requires a FilterPane affix list provider');
  }
  return context;
}
