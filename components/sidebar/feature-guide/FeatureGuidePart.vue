<script setup lang="ts">
/** 功能說明裡的介面圖樣：只表示按鈕或結果長什麼樣子，不能操作。 */
import { SquareCheck } from '@lucide/vue';
import type { FeatureGuidePart } from './feature-guides';
import { partText } from './feature-guide-text';

const { part } = defineProps<{ part: FeatureGuidePart }>();

const KIND_CLASSES: Readonly<Record<FeatureGuidePart['kind'], string>> = {
  text: 'text-foreground',
  muted: 'text-muted-foreground tabular-nums',
  button: 'rounded-sm border border-border bg-secondary px-2 text-secondary-foreground',
  field: 'min-w-14 rounded-sm border border-border bg-background px-2 text-muted-foreground',
  check: 'text-foreground',
  highlight: 'rounded-sm border border-primary/70 px-2 text-foreground',
};
</script>

<template>
  <span
    class="inline-flex min-h-6 items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
    :class="KIND_CLASSES[part.kind]"
  >
    <SquareCheck v-if="part.kind === 'check'" class="size-3.5 shrink-0 text-primary" />
    <component :is="part.icon" v-if="part.icon" class="size-3.5 shrink-0" />
    <template v-if="part.prefix || part.textKey">{{ partText(part) }}</template>
  </span>
</template>
