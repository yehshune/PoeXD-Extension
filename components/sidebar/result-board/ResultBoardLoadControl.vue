<script setup lang="ts">
/**
 * 搜尋結果看板與官方頁浮動篩選面板共用的批次載入列：
 * 顯示已取得筆數、可切換預設筆數（10 / 20 / 30 / 50 / 全部）的分割載入鈕、載入中停止鈕與停止原因。
 */
import { computed, shallowRef } from 'vue';
import { Check, ChevronDown, Loader2 } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { t } from '@/utils/i18n';
import {
  LOAD_PRESETS,
  loadPresetLabel,
  type BoardLoadPreset,
} from '@/utils/result-board/board-load-preset';
import type { LoaderState } from '@/utils/result-board/board-loader';
import { stopMessage } from './result-board-format';

const {
  retrievedCount,
  listedCount,
  hasSearchId,
  canLoadMore,
  loaderState,
  loadPreset,
  compact = false,
} = defineProps<{
  retrievedCount: number;
  listedCount?: number;
  hasSearchId: boolean;
  canLoadMore: boolean;
  loaderState: LoaderState;
  loadPreset: BoardLoadPreset;
  /** 嵌入精簡浮動面板時使用次級字級 */
  compact?: boolean;
}>();

const emit = defineEmits<{
  load: [preset: BoardLoadPreset];
  selectPreset: [preset: BoardLoadPreset];
  stop: [];
}>();

const isLoadMenuOpen = shallowRef(false);

const statusText = computed(() =>
  listedCount === undefined
    ? t('resultBoard.status.retrievedOnly', { count: retrievedCount })
    : t('resultBoard.status.retrieved', { count: retrievedCount, listed: listedCount }),
);

const showCompleteLabel = computed(
  () => retrievedCount > 0 && (!loaderState.lastStop || loaderState.lastStop === 'complete'),
);

const showStopReason = computed(
  () =>
    !loaderState.running && Boolean(loaderState.lastStop) && loaderState.lastStop !== 'complete',
);
</script>

<template>
  <div class="flex flex-col gap-[var(--pxd-space-xs)]">
    <div
      class="flex min-h-[var(--control-height-sm)] min-w-0 items-center gap-[var(--pxd-space-sm)]"
    >
      <span
        class="flex-1 truncate tabular-nums"
        :class="
          compact
            ? 'text-[length:var(--pxd-font-caption)] text-muted-foreground'
            : 'text-[length:var(--pxd-font-body)] text-foreground'
        "
        data-board-status
      >
        {{ statusText }}
      </span>
      <template v-if="loaderState.running">
        <Loader2
          class="size-[var(--control-icon-sm)] shrink-0 animate-spin text-muted-foreground"
        />
        <Button variant="secondary" size="sm" data-board-stop @click="emit('stop')">
          {{ t('resultBoard.load.stop') }}
        </Button>
      </template>
      <template v-else-if="canLoadMore && hasSearchId">
        <div
          class="inline-flex h-[var(--control-height-sm)] shrink-0 items-stretch overflow-hidden rounded-md border border-border bg-primary shadow-sm"
        >
          <Button
            size="sm"
            class="h-full rounded-none border-0 shadow-none"
            data-board-load-action
            @click="emit('load', loadPreset)"
          >
            {{ loadPresetLabel(loadPreset) }}
          </Button>
          <span class="w-px self-stretch bg-primary-foreground/20" aria-hidden="true" />
          <DropdownMenu v-model:open="isLoadMenuOpen">
            <DropdownMenuTrigger as-child>
              <Button
                size="icon-sm"
                class="h-full w-[calc(var(--control-height-sm)-4px)] rounded-none border-0 shadow-none"
                :title="t('resultBoard.load.choosePreset')"
                :aria-label="t('resultBoard.load.choosePreset')"
                data-board-load-preset
              >
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent v-if="isLoadMenuOpen" align="end">
              <DropdownMenuItem
                v-for="preset in LOAD_PRESETS"
                :key="String(preset)"
                :data-board-load-option="String(preset)"
                class="justify-between gap-[var(--pxd-space-md)]"
                @click="emit('selectPreset', preset)"
              >
                <span>{{ loadPresetLabel(preset) }}</span>
                <Check
                  v-if="loadPreset === preset"
                  class="size-[var(--control-icon-sm)] text-primary"
                />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </template>
      <span
        v-else-if="showCompleteLabel"
        class="shrink-0 text-[length:var(--pxd-font-micro)] text-muted-foreground"
        data-board-stop-reason
      >
        {{ stopMessage('complete') }}
      </span>
    </div>

    <p
      v-if="showStopReason && loaderState.lastStop"
      class="m-0 text-[length:var(--pxd-font-micro)]"
      :class="loaderState.lastStop === 'stopped' ? 'text-muted-foreground' : 'text-destructive'"
      data-board-stop-reason
    >
      {{ stopMessage(loaderState.lastStop) }}
    </p>
  </div>
</template>
