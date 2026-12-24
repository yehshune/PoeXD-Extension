<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { CategoryGroup } from './types';
import { startsNewNavTier } from '@/utils/affinity-registry';
import { t } from '@/utils/i18n';

const { categories } = defineProps<{
  categories: readonly CategoryGroup[];
  activeCategory: string;
  /** 各大類已加入的詞綴數 */
  selectedCounts: Readonly<Record<string, number>>;
}>();

const emit = defineEmits<{ jump: [label: string] }>();

const rootRef = useTemplateRef<HTMLElement>('rootRef');
defineExpose({ root: rootRef });
</script>

<template>
  <!-- 寬面板的大類快速跳轉：左側直排，不隨清單捲動 -->
  <div
    v-if="categories.length > 0"
    ref="rootRef"
    data-affix-category-rail
    class="pxd-scrollbar flex w-max min-w-[6.5em] max-w-[8.5em] shrink-0 flex-col gap-[2px] overflow-y-auto border-r border-border pr-[var(--pxd-space-xs)]"
  >
    <template v-for="(cat, idx) in categories" :key="cat.label">
      <div
        v-if="startsNewNavTier(categories, idx)"
        class="m-[var(--pxd-space-xs)] shrink-0 border-t border-border"
        aria-hidden="true"
      />
      <button
        type="button"
        class="anchor-btn-inline flex min-h-[var(--control-height-sm,28px)] shrink-0 cursor-pointer items-center justify-between gap-1 rounded-sm border-0 px-[var(--pxd-space-sm)] text-left text-[length:var(--pxd-font-caption)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        :class="
          activeCategory === cat.label
            ? 'active bg-muted text-foreground'
            : 'bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground'
        "
        :title="t('filterPane.nav.jumpTo', { category: cat.label })"
        @click="emit('jump', cat.label)"
      >
        <span class="anchor-text-inline min-w-0 [overflow-wrap:anywhere]">{{ cat.label }}</span>
        <span
          v-if="selectedCounts[cat.affinity]"
          class="shrink-0 text-primary text-[length:var(--pxd-font-micro)] tabular-nums leading-none"
        >
          {{ selectedCounts[cat.affinity] }}
        </span>
      </button>
    </template>
  </div>
</template>
