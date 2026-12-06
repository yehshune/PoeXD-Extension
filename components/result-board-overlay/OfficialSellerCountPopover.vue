<script setup lang="ts">
/**
 * 官方結果數列「賣家數量」按鈕開啟的浮動面板：
 * 提供快捷門檻（不限／≥ 2／≥ 3／≥ 5 件）與步進微調，點選即刻直接過濾官方結果列。
 */
import { X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import ResultBoardLoadControl from '@/components/sidebar/result-board/ResultBoardLoadControl.vue';
import ResultBoardMinCountStepper from '@/components/sidebar/result-board/ResultBoardMinCountStepper.vue';
import { t } from '@/utils/i18n';
import type { BoardLoadPreset } from '@/utils/result-board/board-load-preset';
import type { BoardLoadView } from './quick-filter-overlay-context';

const QUICK_PRESETS = [0, 2, 3, 5] as const;

const minCount = defineModel<number>('minCount', { required: true });

const { sellerCount, matchedCount, totalCount, loadView } = defineProps<{
  /** 符合目前門檻的賣家數 */
  sellerCount: number;
  matchedCount: number;
  totalCount: number;
  loadView: BoardLoadView;
}>();

const emit = defineEmits<{
  load: [preset: BoardLoadPreset];
  selectLoadPreset: [preset: BoardLoadPreset];
  stopLoading: [];
  close: [];
}>();

function presetLabel(preset: number): string {
  return preset === 0
    ? t('resultBoard.officialFilter.unlimited')
    : t('resultBoard.filter.minCountShort', { count: preset });
}
</script>

<template>
  <section
    class="flex w-auto min-w-[min(var(--pxd-result-board-seller-popover-width,260px),calc(100vw-16px))] max-w-[calc(100vw-16px)] flex-col gap-[var(--pxd-space-sm)] rounded-md border border-border bg-popover p-[var(--pxd-space-md)] text-popover-foreground shadow-xl"
    role="dialog"
    :aria-label="t('resultBoard.officialFilter.sellerCount')"
    data-board-official-seller-count-popover
  >
    <header class="flex items-center justify-between gap-[var(--pxd-space-sm)]">
      <span class="text-[length:var(--pxd-font-body)] font-semibold text-foreground">
        {{ t('resultBoard.officialFilter.sellerCount') }}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        class="text-muted-foreground"
        :title="t('resultBoard.officialFilter.close')"
        :aria-label="t('resultBoard.officialFilter.close')"
        data-board-official-popover-close
        @click="emit('close')"
      >
        <X />
      </Button>
    </header>

    <div
      class="flex flex-wrap items-center gap-[var(--pxd-space-xs)]"
      role="group"
      data-board-official-seller-presets
    >
      <Button
        v-for="preset in QUICK_PRESETS"
        :key="preset"
        :variant="minCount === preset ? 'default' : 'outline'"
        size="sm"
        class="tabular-nums"
        :aria-pressed="minCount === preset"
        :data-board-official-seller-preset="String(preset)"
        @click="minCount = preset"
      >
        {{ presetLabel(preset) }}
      </Button>
    </div>

    <ResultBoardMinCountStepper v-model="minCount" />

    <p
      v-if="totalCount === 0"
      class="m-0 text-[length:var(--pxd-font-micro)] text-muted-foreground"
      data-board-official-seller-summary
    >
      {{ t('resultBoard.officialFilter.noResultsHint') }}
    </p>
    <p
      v-else-if="minCount > 0"
      class="m-0 text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
      data-board-official-seller-summary
    >
      {{
        t('resultBoard.officialFilter.sellerMatchedSummary', {
          sellers: sellerCount,
          matched: matchedCount,
          total: totalCount,
        })
      }}
    </p>

    <template
      v-if="loadView.retrievedCount > 0 || loadView.hasSearchId || loadView.loaderState.running"
    >
      <Separator />
      <div data-board-official-load-bar>
        <ResultBoardLoadControl
          compact
          :retrieved-count="loadView.retrievedCount"
          :listed-count="loadView.listedCount"
          :has-search-id="loadView.hasSearchId"
          :can-load-more="loadView.canLoadMore"
          :loader-state="loadView.loaderState"
          :load-preset="loadView.loadPreset"
          @load="emit('load', $event)"
          @select-preset="emit('selectLoadPreset', $event)"
          @stop="emit('stopLoading')"
        />
      </div>
    </template>
  </section>
</template>
