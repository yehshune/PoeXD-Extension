<script setup lang="ts">
import { computed } from 'vue';
import { Minus, Plus } from '@lucide/vue';
import ModItem from './ModItem.vue';
import type { ModGroup } from './types';
import type { RenderedCategoryGroup } from './composables/useProgressiveAffixRender';
import { useFilterAffixListContext } from './filter-affix-context';
import { t } from '@/utils/i18n';
import { partitionModsByMutexCluster, type ColumnRenderSegment } from '@/utils/mod-mutex';
import { usePageGuide } from './page-guide/usePageGuide';

const pageGuide = usePageGuide();
const affixDemoHoveredModId = computed(() => pageGuide.demoState.affixHoveredModId);
const affixList = useFilterAffixListContext();

const props = defineProps<{
  category: RenderedCategoryGroup;
  expanded: boolean;
}>();

/** 共用的 v-memo 依賴表（僅涵蓋逐列差異 prop；共享查詢／標籤／顯示設定由 ModItem 直接透過 context 訂閱） */
const modMemoDeps = (mod: ModGroup) => [
  mod,
  props.category.affinity,
  affixList.expandedKeys.value.has(mod.id),
  affixList.isModSelected(mod.id, props.category.affinity),
  affixDemoHoveredModId.value === mod.id,
  affixList.conflictsByModId.value.get(mod.id),
];

/** 沒有 mods 的欄位為對齊用佔位欄 */
interface AffixColumn {
  key: string;
  className: string;
  listClass?: string;
  isFullWidth?: boolean;
  title?: string;
  /** 可單獨檢視的欄位（前綴／後綴）；點標題切換只看這一欄 */
  generation?: 'prefix' | 'suffix';
  mods?: ModGroup[];
  segments?: ColumnRenderSegment[];
}

interface AffixRow {
  key: string;
  className: string;
  columns: AffixColumn[];
}

const TWO_COLUMN_ROW = 'category-columns flex flex-row flex-wrap gap-[var(--pxd-space-lg)] w-full';
const SINGLE_COLUMN_ROW = 'category-single-column w-full';
const LEFT_COLUMN = 'column-left flex-1 min-w-[280px]';
const RIGHT_COLUMN = 'column-right flex-1 min-w-[280px]';
const SPLIT_MODS_LIST = 'mods-list-grid grid grid-cols-1 items-start';
const FULL_WIDTH_MODS_LIST =
  'mods-list-grid grid grid-cols-1 @[572px]:grid-cols-2 gap-x-[var(--pxd-space-lg)] items-start';

const toggleGeneration = (generation: 'prefix' | 'suffix') => {
  affixList.setGenerationFilter(
    affixList.generationFilter.value === generation ? 'all' : generation,
  );
};

const generationToggleLabel = (generation: 'prefix' | 'suffix'): string => {
  if (affixList.generationFilter.value === generation) return t('filterPane.column.showBoth');
  return generation === 'prefix'
    ? t('filterPane.column.onlyPrefixes')
    : t('filterPane.column.onlySuffixes');
};

/**
 * 排版規則：
 * - 前後綴雙欄：左前綴、右後綴各佔半寬，欄內固定單列（每列 1 詞綴），避免寬螢幕變成 4 欄擁擠與展開階級產生跨欄空白。
 * - 僅前綴／僅後綴：「全部」模式維持左前綴／右後綴對齊（另一側放佔位欄），前／後綴篩選模式展全寬並最多 2 欄。
 * - 其他世代（固定詞、腐化等）：全寬最多 2 欄，欄寬與中縫對齊前後綴雙欄；與前後綴同區塊時加上分隔標題。
 */
const layoutRows = computed<AffixRow[]>(() => {
  const cat = props.category;
  const keepAligned = affixList.generationFilter.value === 'all';
  const prefixColumn = (className: string, listClass: string): AffixColumn => ({
    key: 'prefixes',
    generation: 'prefix',
    className,
    listClass,
    isFullWidth: listClass === FULL_WIDTH_MODS_LIST,
    title: t('filterPane.column.prefixes', { count: cat.totals.prefixes }),
    mods: cat.prefixes,
    segments: partitionModsByMutexCluster(cat.prefixes),
  });
  const suffixColumn = (className: string, listClass: string): AffixColumn => ({
    key: 'suffixes',
    generation: 'suffix',
    className,
    listClass,
    isFullWidth: listClass === FULL_WIDTH_MODS_LIST,
    title: t('filterPane.column.suffixes', { count: cat.totals.suffixes }),
    mods: cat.suffixes,
    segments: partitionModsByMutexCluster(cat.suffixes),
  });

  const rows: AffixRow[] = [];
  if (cat.hasBothSplit) {
    rows.push({
      key: 'split',
      className: TWO_COLUMN_ROW,
      columns: [
        prefixColumn(LEFT_COLUMN, SPLIT_MODS_LIST),
        suffixColumn(RIGHT_COLUMN, SPLIT_MODS_LIST),
      ],
    });
  } else if (cat.hasOnlyPrefix) {
    rows.push({
      key: 'split',
      className: keepAligned ? TWO_COLUMN_ROW : SINGLE_COLUMN_ROW,
      columns: keepAligned
        ? [
            prefixColumn(LEFT_COLUMN, SPLIT_MODS_LIST),
            { key: 'suffix-spacer', className: RIGHT_COLUMN },
          ]
        : [prefixColumn('', FULL_WIDTH_MODS_LIST)],
    });
  } else if (cat.hasOnlySuffix) {
    rows.push({
      key: 'split',
      className: keepAligned ? TWO_COLUMN_ROW : SINGLE_COLUMN_ROW,
      columns: keepAligned
        ? [
            { key: 'prefix-spacer', className: LEFT_COLUMN },
            suffixColumn(RIGHT_COLUMN, SPLIT_MODS_LIST),
          ]
        : [suffixColumn('', FULL_WIDTH_MODS_LIST)],
    });
  }

  if (cat.all.length > 0) {
    let title: string | undefined;
    if (cat.hasSplit) {
      title =
        cat.affinity === 'normal'
          ? t('filterPane.column.implicits', { count: cat.totals.all })
          : t('filterPane.column.others', { count: cat.totals.all });
    }
    rows.push({
      key: 'all',
      className: cat.hasSplit ? 'mt-[var(--pxd-space-md)] w-full' : 'w-full',
      columns: [
        {
          key: 'all',
          className: '',
          listClass: FULL_WIDTH_MODS_LIST,
          isFullWidth: true,
          title,
          mods: cat.all,
          segments: cat.all.map((mod) => ({ kind: 'single' as const, key: mod.id, mod })),
        },
      ],
    });
  }
  return rows;
});
</script>

<template>
  <div class="mods-group mb-[var(--pxd-space-md)] [&+&]:pt-[var(--pxd-section-gap)]">
    <!-- 區塊標題（包含展開收合狀態及 Toggle 功能） -->
    <div
      :id="'category_' + category.label"
      class="group-header group/header flex items-center justify-between rounded-md cursor-pointer select-none transition-colors mb-[var(--pxd-space-sm)] px-[var(--pxd-space-sm)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-section-title)] font-semibold text-foreground hover:bg-accent hover:text-accent-foreground"
      :class="expanded ? 'bg-muted' : 'bg-transparent'"
      :aria-expanded="expanded"
      @click="affixList.toggleCategory(category.label)"
    >
      <div class="flex items-center gap-[var(--pxd-space-sm)] min-w-0">
        <span class="group-title font-semibold text-current min-w-0 truncate">
          {{ category.label }}
        </span>
        <span
          class="group-count text-[length:var(--pxd-font-caption)] text-muted-foreground group-hover/header:text-accent-foreground shrink-0 select-none"
        >
          {{ category.totals.prefixes + category.totals.suffixes + category.totals.all }}
        </span>
      </div>
      <Minus
        v-if="expanded"
        class="size-[var(--control-icon-sm,14px)] text-muted-foreground group-hover/header:text-accent-foreground shrink-0"
      />
      <Plus
        v-else
        class="size-[var(--control-icon-sm,14px)] text-muted-foreground group-hover/header:text-accent-foreground shrink-0"
      />
    </div>

    <!-- 展開狀態下顯示內容：前後綴分欄列＋其他世代單欄列，皆由 layoutRows 描述 -->
    <div v-if="expanded" class="group-content @container mb-[var(--pxd-space-lg)]">
      <div v-for="row in layoutRows" :key="row.key" :class="row.className">
        <template v-for="column in row.columns" :key="column.key">
          <!-- 佔位欄：單側命中時維持左前綴／右後綴的對齊 -->
          <div v-if="!column.mods" :class="column.className" aria-hidden="true" />
          <div v-else :class="column.className">
            <!-- 欄位標題：數值欄寬與 ModItem 對齊；清單排成兩欄時，右欄也有自己的標題 -->
            <div
              class="column-title grid grid-cols-1 gap-x-[var(--pxd-space-lg)] text-[length:var(--pxd-font-secondary)] text-muted-foreground"
              :class="column.isFullWidth ? '@[572px]:grid-cols-2' : ''"
            >
              <div
                v-for="half in column.isFullWidth ? 2 : 1"
                :key="half"
                class="min-w-0 items-center border-b border-border py-[var(--pxd-space-xs)] pl-[var(--pxd-space-sm)]"
                :class="half === 1 ? 'flex' : 'hidden @[572px]:flex'"
                :aria-hidden="half === 2 ? 'true' : undefined"
              >
                <button
                  v-if="half === 1 && column.generation"
                  type="button"
                  class="group/title appearance-none m-0 border-0 bg-transparent p-0 [font:inherit] text-inherit cursor-pointer flex min-w-0 flex-1 items-baseline gap-[var(--pxd-space-sm)] text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  :data-generation-toggle="column.generation"
                  :aria-pressed="affixList.generationFilter.value === column.generation"
                  @click="toggleGeneration(column.generation)"
                >
                  <span class="shrink-0 tabular-nums">{{ column.title }}</span>
                  <span
                    class="truncate text-[length:var(--pxd-font-caption)] group-hover/title:opacity-100 group-focus-visible/title:opacity-100"
                    :class="
                      affixList.generationFilter.value === column.generation
                        ? 'text-primary'
                        : 'opacity-0'
                    "
                    >{{ generationToggleLabel(column.generation) }}</span
                  >
                </button>
                <span v-else class="min-w-0 flex-1 truncate tabular-nums">{{
                  half === 1 ? column.title : ''
                }}</span>
                <span class="w-[7em] shrink-0 text-right">{{
                  affixList.itemLevelMax.value === null
                    ? t('filterPane.column.t1Values')
                    : t('filterPane.column.bestTier')
                }}</span>
                <span class="w-[var(--control-height-default,32px)] shrink-0" aria-hidden="true" />
              </div>
            </div>
            <div :class="column.listClass">
              <template v-for="segment in column.segments" :key="segment.key">
                <div
                  v-if="segment.kind === 'cluster'"
                  data-mutex-cluster
                  :data-mutex-family="segment.family"
                  class="mutex-cluster relative mb-[var(--pxd-space-sm)] after:absolute after:pointer-events-none after:inset-y-0 after:left-0 after:w-0.5 after:bg-muted-foreground/50"
                  :class="column.isFullWidth ? 'col-span-full' : ''"
                >
                  <div
                    class="mutex-cluster-header px-[var(--pxd-space-sm)] pt-[var(--pxd-space-sm)] pb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground select-none"
                  >
                    {{ t('filterPane.mutex.clusterHeader', { count: segment.mods.length }) }}
                  </div>
                  <div
                    :class="
                      column.isFullWidth
                        ? 'grid grid-cols-1 @[572px]:grid-cols-2 gap-x-[var(--pxd-space-lg)]'
                        : ''
                    "
                  >
                    <ModItem
                      v-for="mod in segment.mods"
                      :key="mod.id"
                      v-memo="modMemoDeps(mod)"
                      :mod="mod"
                      :affinity="category.affinity"
                      :is-expanded="affixList.expandedKeys.value.has(mod.id)"
                      :is-selected="affixList.isModSelected(mod.id, category.affinity)"
                      :demo-highlighted="affixDemoHoveredModId === mod.id"
                      :mutex-conflict-labels="affixList.conflictsByModId.value.get(mod.id)"
                    />
                  </div>
                </div>

                <ModItem
                  v-else
                  v-memo="modMemoDeps(segment.mod)"
                  :mod="segment.mod"
                  :affinity="category.affinity"
                  :is-expanded="affixList.expandedKeys.value.has(segment.mod.id)"
                  :is-selected="affixList.isModSelected(segment.mod.id, category.affinity)"
                  :demo-highlighted="affixDemoHoveredModId === segment.mod.id"
                  :mutex-conflict-labels="affixList.conflictsByModId.value.get(segment.mod.id)"
                />
              </template>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
