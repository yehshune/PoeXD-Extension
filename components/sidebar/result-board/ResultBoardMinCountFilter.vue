<script setup lang="ts">
/**
 * 搜尋結果看板工具列的「賣家 ≥ N」分割開關按鈕：
 * - 左側主按鈕一鍵開關賣家分組模式（與官方頁共用記憶門檻，最低 2）
 * - 右側箭頭展開門檻調整面板（快捷 ≥ 2 / ≥ 3 / ≥ 5 與步進器 min = 2）
 */
import { shallowRef } from 'vue';
import { ChevronDown, Users } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { t } from '@/utils/i18n';
import { MIN_OFFICIAL_SELLER_COUNT } from '@/utils/result-board/board-filter-store';
import ResultBoardMinCountStepper from './ResultBoardMinCountStepper.vue';

const QUICK_PRESETS = [2, 3, 5] as const;

const { active, threshold } = defineProps<{
  /** 賣家分組篩選目前是否開啟 */
  active: boolean;
  /** 記住的門檻值（最低 2） */
  threshold: number;
}>();

const emit = defineEmits<{
  toggle: [];
  selectThreshold: [count: number];
}>();

const open = shallowRef(false);

function handleSelectThreshold(count: number): void {
  emit('selectThreshold', count);
}
</script>

<template>
  <div
    class="inline-flex h-[var(--control-height-sm)] shrink-0 items-stretch overflow-hidden rounded-md border border-border shadow-sm"
    :class="active ? 'bg-primary' : 'bg-background'"
    data-board-seller-filter-split
  >
    <Button
      :variant="active ? 'default' : 'ghost'"
      size="sm"
      class="h-full rounded-none border-0 shadow-none tabular-nums"
      :aria-pressed="active"
      :title="t('resultBoard.officialFilter.sellerToggleTitle')"
      data-board-seller-filter-toggle
      @click="emit('toggle')"
    >
      <Users />
      {{ t('resultBoard.officialFilter.sellerCountActive', { count: threshold }) }}
    </Button>
    <span
      class="w-px self-stretch"
      :class="active ? 'bg-primary-foreground/20' : 'bg-border'"
      aria-hidden="true"
    />
    <Popover v-model:open="open">
      <PopoverTrigger as-child>
        <Button
          :variant="active || open ? 'default' : 'ghost'"
          size="icon-sm"
          class="h-full w-[calc(var(--control-height-sm)-4px)] rounded-none border-0 shadow-none"
          :aria-expanded="open"
          :title="t('resultBoard.officialFilter.sellerCountMenuTitle')"
          :aria-label="t('resultBoard.officialFilter.sellerCountMenuTitle')"
          data-board-min-count-toggle
        >
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        :side-offset="6"
        :collision-padding="8"
        class="flex w-auto flex-col gap-[var(--pxd-space-sm)] p-[var(--pxd-space-md)]"
        data-board-min-count-popover
      >
        <div class="flex flex-wrap items-center gap-[var(--pxd-space-xs)]" role="group">
          <Button
            v-for="preset in QUICK_PRESETS"
            :key="preset"
            :variant="active && threshold === preset ? 'default' : 'outline'"
            size="sm"
            class="tabular-nums"
            :aria-pressed="active && threshold === preset"
            :data-board-min-count-preset="String(preset)"
            @click="handleSelectThreshold(preset)"
          >
            {{ t('resultBoard.filter.minCountShort', { count: preset }) }}
          </Button>
        </div>
        <ResultBoardMinCountStepper
          :model-value="threshold"
          :min="MIN_OFFICIAL_SELLER_COUNT"
          @update:model-value="handleSelectThreshold"
        />
      </PopoverContent>
    </Popover>
  </div>
</template>
