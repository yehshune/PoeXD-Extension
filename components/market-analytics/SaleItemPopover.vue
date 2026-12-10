<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue';
import { Pin, X } from '@lucide/vue';
import { t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import SaleItemCard from './SaleItemCard.vue';

/**
 * 售出紀錄的浮動物品卡：放在物品名稱右側（右邊放不下時改放左側），並限制在視窗內。
 * 懸停時不攔截滑鼠，固定後才能點關閉。
 */
const props = defineProps<{
  record: SaleRecord;
  localizer: SaleTextLocalizer;
  anchor: HTMLElement;
  pinned: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const GAP = 12;
const EDGE = 8;
const card = useTemplateRef<HTMLElement>('card');
const position = shallowRef({ left: -9999, top: 0 });

const place = () => {
  const box = card.value;
  if (!box) return;
  const anchorRect = props.anchor.getBoundingClientRect();
  const { width, height } = box.getBoundingClientRect();
  let left = anchorRect.right + GAP;
  if (left + width > window.innerWidth - EDGE) left = anchorRect.left - width - GAP;
  left = Math.max(EDGE, left);
  const top = Math.max(EDGE, Math.min(anchorRect.top, window.innerHeight - height - EDGE));
  position.value = { left, top };
};

watch(
  () => [props.record, props.anchor],
  () => void nextTick(place),
);
onMounted(() => {
  void nextTick(place);
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll', place, true);
  window.removeEventListener('resize', place);
});
</script>

<template>
  <Teleport to="body">
    <div
      ref="card"
      role="dialog"
      :aria-label="t('marketAnalytics.table.itemCard')"
      data-ma-item-popover
      :data-pinned="pinned || undefined"
      class="fixed z-(--pxd-z-floating) shadow-lg"
      :class="pinned ? 'pointer-events-auto' : 'pointer-events-none'"
      :style="{ left: `${position.left}px`, top: `${position.top}px` }"
    >
      <SaleItemCard :record="record" :localizer="localizer" />
      <div
        v-if="pinned"
        class="absolute right-[var(--pxd-space-xs)] top-[var(--pxd-space-xs)] flex items-center gap-[var(--pxd-space-xs)] text-muted-foreground"
      >
        <Pin class="size-[var(--control-icon-default)]" aria-hidden="true" />
        <button
          type="button"
          class="flex cursor-pointer items-center rounded-sm border-0 bg-transparent p-[2px] text-inherit hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
          :aria-label="t('marketAnalytics.table.closeCard')"
          data-ma-item-popover-close
          @click="emit('close')"
        >
          <X class="size-[var(--control-icon-default)]" aria-hidden="true" />
        </button>
      </div>
    </div>
  </Teleport>
</template>
