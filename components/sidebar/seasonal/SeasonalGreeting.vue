<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core';
import { computed, shallowRef, useTemplateRef, watch } from 'vue';

const { show, text, besidePin } = defineProps<{
  /** 跟著特效播放：顯示時淡入，結束時淡出 */
  show: boolean;
  text: string;
  /** 標題列右側有釘選按鈕時，文字放在按鈕左邊 */
  besidePin: boolean;
}>();

/** scrollWidth 是整數、位置可能有小數，留 1px 容差 */
const FIT_TOLERANCE_PX = 1;
/** 優先用標題字級，放不下時退回小字（英文較長，預設寬度下多半放不下大字） */
const FONT_SIZES = ['var(--pxd-font-heading)', 'var(--pxd-font-caption)'];

const label = useTemplateRef<HTMLElement>('label');
const title = computed(() =>
  label.value?.parentElement?.querySelector<HTMLElement>('[data-sidebar-header-title]'),
);
/** 小字也會碰到標題時就不顯示；側邊欄寬度、介面字級與分頁標題都會影響，只能實際量 */
const fits = shallowRef(false);

/** 標題完整顯示時的右緣不能超過祝賀的左緣（祝賀左側自帶間距） */
function measureFit() {
  const element = label.value;
  const titleElement = title.value;
  if (!element) return;
  if (!titleElement) {
    fits.value = false;
    return;
  }
  const titleEnd = titleElement.getBoundingClientRect().left + titleElement.scrollWidth;
  fits.value = FONT_SIZES.some((size) => {
    element.style.fontSize = size;
    return titleEnd <= element.getBoundingClientRect().left + FIT_TOLERANCE_PX;
  });
}

// 出現時先量一次（不等 ResizeObserver 首次回報，沒有它的環境也量得到）；顯示期間側邊欄被拖寬拖窄、切到標題更長的分頁、切換介面語言時重新量
watch(label, measureFit, { flush: 'post' });
useResizeObserver(() => [label.value, label.value?.parentElement, title.value], measureFit);
</script>

<template>
  <!-- 疊在標題列上，不佔版面、不擋點擊；量完放得下才顯示 -->
  <Transition name="seasonal-greeting" appear>
    <span
      v-if="show"
      ref="label"
      class="seasonal-greeting pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-[var(--pxd-space-lg)] font-medium text-primary"
      :class="{ 'seasonal-greeting--beside-pin': besidePin, invisible: !fits }"
      data-seasonal-greeting
      aria-hidden="true"
    >
      {{ text }}
    </span>
  </Transition>
</template>

<style scoped>
.seasonal-greeting {
  right: var(--pxd-pane-padding);
}

.seasonal-greeting--beside-pin {
  right: calc(var(--pxd-pane-padding) + var(--control-height-sm) + var(--pxd-space-xs));
}

.seasonal-greeting-enter-active {
  transition: opacity 0.8s ease-out;
}

.seasonal-greeting-leave-active {
  transition: opacity 0.8s ease-in;
}

.seasonal-greeting-enter-from,
.seasonal-greeting-leave-to {
  opacity: 0;
}
</style>
