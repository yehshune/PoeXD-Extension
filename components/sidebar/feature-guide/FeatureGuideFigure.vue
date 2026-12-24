<script setup lang="ts">
/** 功能說明的靜態圖解：畫出要按的按鈕並標上步驟編號，沒有動畫也不能操作。 */
import { SquareCheck } from '@lucide/vue';
import { t } from '@/utils/i18n';
import type { FeatureGuideFigurePart } from './feature-guides';

const { rows } = defineProps<{
  rows: readonly (readonly FeatureGuideFigurePart[])[];
}>();

const KIND_CLASSES: Readonly<Record<FeatureGuideFigurePart['kind'], string>> = {
  text: 'text-foreground',
  muted: 'text-muted-foreground tabular-nums',
  button: 'rounded-sm border border-border bg-secondary px-2 py-0.5 text-secondary-foreground',
  field: 'min-w-14 rounded-sm border border-border bg-background px-2 py-0.5 text-muted-foreground',
  check: 'text-foreground',
  highlight: 'rounded-sm border border-primary/70 px-2 py-0.5 text-foreground',
};
</script>

<template>
  <!-- 步驟文字已完整說明操作，圖解對螢幕報讀只是重複 -->
  <div
    aria-hidden="true"
    data-guide-figure
    class="flex flex-col gap-[var(--pxd-space-sm)] rounded-sm bg-muted/40 p-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)]"
  >
    <div
      v-for="(row, rowIndex) in rows"
      :key="rowIndex"
      class="flex flex-wrap items-center gap-[var(--pxd-space-sm)]"
    >
      <span
        v-for="(part, partIndex) in row"
        :key="partIndex"
        class="inline-flex items-center gap-[var(--pxd-space-xs)]"
      >
        <span v-if="part.mark" data-guide-mark class="font-medium text-primary tabular-nums">{{
          part.mark
        }}</span>
        <span
          class="inline-flex min-h-6 items-center gap-[var(--pxd-space-xs)]"
          :class="KIND_CLASSES[part.kind]"
        >
          <SquareCheck v-if="part.kind === 'check'" class="size-3.5 shrink-0 text-primary" />
          <component :is="part.icon" v-if="part.icon" class="size-3.5 shrink-0" />
          <template v-if="part.prefix || part.textKey"
            >{{ part.prefix }}{{ part.textKey ? t(part.textKey, part.params) : '' }}</template
          >
        </span>
      </span>
    </div>
  </div>
</template>
