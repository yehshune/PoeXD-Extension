<script setup lang="ts">
import { onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue';

const { show, text, besidePin } = defineProps<{
  /** 跟著特效播放：顯示時淡入，結束時淡出 */
  show: boolean;
  text: string;
  /** 標題列右側有釘選按鈕時，文字放在按鈕左邊 */
  besidePin: boolean;
}>();

const label = useTemplateRef<HTMLElement>('label');
/** 會碰到標題時就不顯示；側邊欄寬度、介面字級與分頁標題都會影響，只能實際量 */
const fits = shallowRef(false);

/** scrollWidth 是整數、位置可能有小數，留 1px 容差 */
const FIT_TOLERANCE_PX = 1;

const findTitle = (element: HTMLElement) =>
  element.parentElement?.querySelector<HTMLElement>('[data-sidebar-header-title]');

/** 標題完整顯示時的右緣不能超過祝賀的左緣（祝賀左側自帶間距） */
function measureFit(element: HTMLElement) {
  const title = findTitle(element);
  fits.value =
    !!title &&
    title.getBoundingClientRect().left + title.scrollWidth <=
      element.getBoundingClientRect().left + FIT_TOLERANCE_PX;
}

let resizeObserver: ResizeObserver | undefined;

// 顯示期間側邊欄被拖寬拖窄、切到標題更長的分頁、切換介面語言時重新量
watch(
  label,
  (element) => {
    resizeObserver?.disconnect();
    resizeObserver = undefined;
    if (!element) return;
    measureFit(element);
    if (typeof ResizeObserver === 'undefined') return;
    resizeObserver = new ResizeObserver(() => measureFit(element));
    for (const target of [element, element.parentElement, findTitle(element)]) {
      if (target) resizeObserver.observe(target);
    }
  },
  { flush: 'post' },
);

onBeforeUnmount(() => resizeObserver?.disconnect());
</script>

<template>
  <!-- 疊在標題列上，不佔版面、不擋點擊；量完放得下才顯示 -->
  <Transition name="seasonal-greeting" appear>
    <span
      v-if="show"
      ref="label"
      class="seasonal-greeting pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-[var(--pxd-space-lg)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
      :class="[besidePin ? 'seasonal-greeting--beside-pin' : '', fits ? '' : 'invisible']"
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
