<script setup lang="ts">
/**
 * 賣家數量篩選的門檻調整區塊（快捷 ≥ 2 / ≥ 3 / ≥ 5 與步進器 min = 2）。
 */
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import { MIN_OFFICIAL_SELLER_COUNT } from '@/utils/result-board/board-filter-store';
import ResultBoardMinCountStepper from './ResultBoardMinCountStepper.vue';

const QUICK_PRESETS = [2, 3, 5] as const;

const { threshold, active } = defineProps<{
  threshold: number;
  active: boolean;
}>();

const emit = defineEmits<{
  select: [value: number];
}>();
</script>

<template>
  <div class="flex w-max max-w-full flex-wrap items-center gap-[var(--pxd-space-sm)]">
    <ResultBoardMinCountStepper
      :model-value="threshold"
      :min="MIN_OFFICIAL_SELLER_COUNT"
      @update:model-value="emit('select', $event)"
    />

    <div
      class="flex items-center gap-[var(--pxd-space-xs)]"
      role="group"
      data-board-official-seller-presets
    >
      <Button
        v-for="preset in QUICK_PRESETS"
        :key="preset"
        :variant="active && threshold === preset ? 'default' : 'outline'"
        size="sm"
        class="tabular-nums"
        :aria-label="t('resultBoard.filter.minCountShort', { count: preset })"
        :aria-pressed="active && threshold === preset"
        :data-board-official-seller-preset="preset"
        @click="emit('select', preset)"
      >
        ≥ {{ preset }}
      </Button>
    </div>
  </div>
</template>
