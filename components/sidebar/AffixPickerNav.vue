<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { CategoryGroup } from './types';
import type { GenerationFilter } from './composables/useAffixFilter';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { getAffinityNavTier } from '@/utils/affinity-registry';
import { t } from '@/utils/i18n';

const { categories, generation } = defineProps<{
  targetGroupIndex: number;
  categories: readonly CategoryGroup[];
  activeCategory: string;
  /** 各大類已加入的詞綴數 */
  selectedCounts: Readonly<Record<string, number>>;
  generation: GenerationFilter;
}>();

const emit = defineEmits<{
  'update:generation': [generation: GenerationFilter];
  jump: [label: string];
}>();

const rootRef = useTemplateRef<HTMLElement>('rootRef');
defineExpose({ root: rootRef });

const GENERATION_OPTIONS = ['all', 'prefix', 'suffix'] as const satisfies GenerationFilter[];

// 再點一次已選項目會送出空值，維持原選項
const handleGenerationChange = (value: unknown) => {
  const next = GENERATION_OPTIONS.find((option) => option === value);
  if (next) emit('update:generation', next);
};

const shouldShowDivider = (index: number): boolean => {
  const prev = categories[index - 1];
  const curr = categories[index];
  if (!prev || !curr) return false;
  return getAffinityNavTier(prev.affinity) !== getAffinityNavTier(curr.affinity);
};
</script>

<template>
  <!-- 不隨清單捲動：目標群組、前後綴切換，以及大類快速跳轉（放不下時換到下一排） -->
  <div
    ref="rootRef"
    class="affix-nav mb-[var(--pxd-space-sm)] flex shrink-0 flex-wrap items-center gap-x-[var(--pxd-space-md)] gap-y-[var(--pxd-space-xs)]"
  >
    <div class="flex shrink-0 items-center gap-[var(--pxd-space-sm)]">
      <span
        data-affix-target-group
        class="text-[length:var(--pxd-font-caption)] text-primary tabular-nums"
        >{{ t('filterPane.header.targetGroup', { index: targetGroupIndex + 1 }) }}</span
      >
      <ToggleGroup
        :model-value="generation"
        type="single"
        variant="outline"
        size="sm"
        :aria-label="t('filterPane.generation.aria')"
        @update:model-value="handleGenerationChange"
      >
        <ToggleGroupItem
          v-for="option in GENERATION_OPTIONS"
          :key="option"
          :value="option"
          :data-generation-option="option"
          class="select-none"
        >
          {{ t(`filterPane.generation.${option}`) }}
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
    <!-- 大類最多顯示兩排 -->
    <div
      v-if="categories.length > 0"
      class="pxd-scrollbar flex max-h-[calc(var(--control-height-sm,28px)*2+2px)] min-w-[min(100%,24em)] flex-1 flex-wrap items-center gap-[2px] overflow-y-auto"
    >
      <template v-for="(cat, idx) in categories" :key="cat.label">
        <div
          v-if="shouldShowDivider(idx)"
          class="mx-[var(--pxd-space-xs)] h-[1em] shrink-0 border-l border-border"
          aria-hidden="true"
        />
        <button
          type="button"
          class="anchor-btn-inline flex h-[var(--control-height-sm,28px)] shrink-0 cursor-pointer items-center gap-1 rounded-sm border-0 px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          :class="
            activeCategory === cat.label
              ? 'active bg-muted text-foreground'
              : 'bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground'
          "
          :title="t('filterPane.nav.jumpTo', { category: cat.label })"
          @click="emit('jump', cat.label)"
        >
          <span class="anchor-text-inline">{{ cat.label }}</span>
          <span
            v-if="selectedCounts[cat.affinity]"
            class="shrink-0 text-primary text-[length:var(--pxd-font-micro)] tabular-nums leading-none"
          >
            {{ selectedCounts[cat.affinity] }}
          </span>
        </button>
      </template>
    </div>
  </div>
</template>
