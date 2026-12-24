<script setup lang="ts">
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';

/** 搜尋條件面板「詞綴條件」標題旁的批次操作：放寬 10%、清除數值（書籤／歷史與 PoB 共用） */
const {
  canRelax = false,
  canClear = false,
  relaxTitle = '',
} = defineProps<{
  canRelax?: boolean;
  canClear?: boolean;
  /** 放寬按鈕的提示；省略時說明會放寬已啟用的詞綴 */
  relaxTitle?: string;
}>();

const emit = defineEmits<{ relax: []; clear: [] }>();

const ACTION_CLASS =
  'h-auto px-[var(--pxd-space-xs)] py-0.5 text-[length:var(--pxd-font-caption)] text-muted-foreground hover:text-foreground';
</script>

<template>
  <div v-if="canRelax || canClear" class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
    <Button
      v-if="canRelax"
      variant="ghost"
      size="sm"
      :class="ACTION_CLASS"
      data-test="preview-relax-bounds"
      :title="relaxTitle || t('searchPreview.action.relaxBoundsTitle')"
      @click="emit('relax')"
    >
      {{ t('searchPreview.action.relaxBounds') }}
    </Button>
    <Button
      v-if="canClear"
      variant="ghost"
      size="sm"
      :class="ACTION_CLASS"
      data-test="preview-clear-bounds"
      :title="t('searchPreview.action.clearBoundsTitle')"
      @click="emit('clear')"
    >
      {{ t('common.clearValues') }}
    </Button>
  </div>
</template>
