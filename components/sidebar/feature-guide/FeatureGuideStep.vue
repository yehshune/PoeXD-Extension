<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/utils/i18n';
import FeatureGuidePartView from './FeatureGuidePart.vue';
import { partText, splitAtButton } from './feature-guide-text';
import type { FeatureGuideStep } from './feature-guides';

const { step } = defineProps<{ step: FeatureGuideStep }>();

const text = computed(() => t(step.textKey));
const button = computed(() => {
  if (!step.button) return null;
  const label = partText(step.button);
  const around = splitAtButton(text.value, label);
  return around && { label, ...around };
});
</script>

<template>
  <div class="min-w-0">
    <template v-if="button"
      >{{ button.before
      }}<span
        data-guide-button
        class="mx-0.5 inline-block rounded-sm border border-border bg-secondary px-1.5 text-[length:var(--pxd-font-caption)] leading-[1.4] whitespace-nowrap text-secondary-foreground"
        >{{ button.label }}</span
      >{{ button.after }}</template
    >
    <template v-else>{{ text }}</template>
    <!-- 步驟文字已說明操作，圖樣對螢幕報讀只是重複 -->
    <div
      v-if="step.example"
      aria-hidden="true"
      data-guide-example
      class="mt-[var(--pxd-space-xs)] flex flex-wrap items-center gap-[var(--pxd-space-md)]"
    >
      <FeatureGuidePartView v-for="(part, index) in step.example" :key="index" :part="part" />
    </div>
  </div>
</template>
