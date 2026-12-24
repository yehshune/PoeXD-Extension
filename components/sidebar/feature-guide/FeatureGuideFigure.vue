<script setup lang="ts">
/** 功能說明的整體圖解：把幾個介面位置畫在一起，標上對應的步驟編號。 */
import FeatureGuidePartView from './FeatureGuidePart.vue';
import type { FeatureGuidePart } from './feature-guides';

const { parts } = defineProps<{ parts: readonly FeatureGuidePart[] }>();
</script>

<template>
  <!-- 步驟文字已完整說明操作，圖解對螢幕報讀只是重複 -->
  <div
    aria-hidden="true"
    data-guide-figure
    class="flex flex-wrap items-center gap-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)]"
  >
    <span
      v-for="(part, index) in parts"
      :key="index"
      class="inline-flex items-center gap-[var(--pxd-space-xs)]"
    >
      <span v-if="part.mark" class="font-medium text-primary tabular-nums">{{ part.mark }}</span>
      <FeatureGuidePartView :part="part" />
    </span>
  </div>
</template>
