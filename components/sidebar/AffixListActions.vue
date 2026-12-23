<script setup lang="ts">
import { ChevronsDownUp, ChevronsUpDown, ListPlus, ListX } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';

const { matchCount, allSelected, empty, expanded, compact, narrow } = defineProps<{
  /** 可以一次加入的詞綴數；沒有搜尋時為 0，不顯示按鈕 */
  matchCount: number;
  allSelected: boolean;
  /** 清單沒有任何詞綴 */
  empty: boolean;
  /** 有任何大類展開 */
  expanded: boolean;
  /** 收合鈕只顯示圖示 */
  compact: boolean;
  /** 單欄：搜尋時「加入符合」只留圖示並取代收合鈕，控件才排得成一排 */
  narrow: boolean;
}>();

const emit = defineEmits<{ 'toggle-all': []; 'toggle-categories': [] }>();
</script>

<template>
  <!-- 對整份清單的操作：搜尋時全選符合；一律提供全部收合／全部展開 -->
  <div class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]" :class="{ 'ml-auto': !narrow }">
    <Button
      v-if="matchCount > 0"
      type="button"
      variant="outline"
      :size="narrow ? 'icon-sm' : 'sm'"
      class="font-normal"
      data-filter-action="toggle-all-filtered"
      :title="
        allSelected
          ? t('filterPane.actions.removeAllTitle')
          : t('filterPane.actions.selectAllTitle')
      "
      @click="emit('toggle-all')"
    >
      <component :is="allSelected ? ListX : ListPlus" v-if="narrow" class="shrink-0" />
      <span :class="{ 'sr-only': narrow }">{{
        allSelected
          ? t('filterPane.actions.removeAllFiltered', { count: matchCount })
          : t('filterPane.actions.selectAllFiltered', { count: matchCount })
      }}</span>
    </Button>
    <Button
      v-if="!empty && !(narrow && matchCount > 0)"
      type="button"
      variant="ghost"
      :size="compact ? 'icon-sm' : 'sm'"
      data-filter-action="toggle-all-categories"
      class="font-normal gap-1"
      :title="
        expanded ? t('filterPane.actions.collapseAllTitle') : t('filterPane.actions.expandAllTitle')
      "
      @click="emit('toggle-categories')"
    >
      <ChevronsDownUp v-if="expanded" class="size-[var(--control-icon-sm,14px)] shrink-0" />
      <ChevronsUpDown v-else class="size-[var(--control-icon-sm,14px)] shrink-0" />
      <span :class="{ 'sr-only': compact }">{{
        expanded ? t('common.collapseAll') : t('common.expandAll')
      }}</span>
    </Button>
  </div>
</template>
