<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue';
import { Pin, X } from '@lucide/vue';
import { t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import type { SaleMod } from './sales-workspace/mod-comparison';
import SaleItemCard from './SaleItemCard.vue';

/**
 * 售出的浮動物品卡：放在那一列（或圖上的點）旁邊並限制在視窗內。
 * 懸停時不攔截滑鼠，釘選後才能點詞綴與關閉。
 */
const props = defineProps<{
  record: SaleRecord;
  localizer: SaleTextLocalizer;
  anchor: Element;
  pinned: boolean;
  /** 卡片上方的摘要行（圖上的點：售價、當時行情、詞綴數值） */
  summary?: readonly string[];
  /** 釘選時可以點選的詞綴 */
  pickableMods?: readonly SaleMod[];
  activeMod?: string | null;
  /** 還沒釘選時顯示在卡片下方的操作提示 */
  hint?: string;
  /** 變了就重新定位（例如換了選定詞綴，圖上的點移動、摘要變長） */
  relayoutKey?: unknown;
}>();
/** `detached`：對齊的元素已不在頁面上，由上層改對齊別處或收起 */
const emit = defineEmits<{ close: []; pick: [key: string]; detached: [] }>();

const GAP = 12;
const EDGE = 8;
const card = useTemplateRef<HTMLElement>('card');
const position = shallowRef({ left: -9999, top: 0 });

/**
 * 依序嘗試：列的右側、左側，都放不下時改放在列的下方（下方不夠就上方）。
 * 不論放哪裡都不與這一列重疊，詞綴標籤才點得到。
 */
const place = () => {
  const box = card.value;
  if (!box) return;
  if (!props.anchor.isConnected) {
    emit('detached');
    return;
  }
  const row = props.anchor.getBoundingClientRect();
  const { width, height } = box.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const clampTop = (top: number) => Math.max(EDGE, Math.min(top, viewportHeight - height - EDGE));
  if (row.right + GAP + width <= viewportWidth - EDGE) {
    position.value = { left: row.right + GAP, top: clampTop(row.top) };
  } else if (row.left - GAP - width >= EDGE) {
    position.value = { left: row.left - GAP - width, top: clampTop(row.top) };
  } else {
    const below = row.bottom + GAP;
    const top = below + height <= viewportHeight - EDGE ? below : row.top - GAP - height;
    const left = Math.max(EDGE, Math.min(row.left, viewportWidth - width - EDGE));
    position.value = { left, top: Math.max(EDGE, top) };
  }
};

watch(
  () => [props.record, props.anchor, props.pinned, props.summary, props.relayoutKey],
  () => void nextTick(place),
);
// 卡片高度變了（摘要行數、詞綴標示）也重新定位，避免超出視窗
let resizeObserver: ResizeObserver | undefined;
onMounted(() => {
  void nextTick(place);
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
  if (typeof ResizeObserver !== 'undefined' && card.value) {
    resizeObserver = new ResizeObserver(() => place());
    resizeObserver.observe(card.value);
  }
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll', place, true);
  window.removeEventListener('resize', place);
  resizeObserver?.disconnect();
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
      <div
        v-if="summary && summary.length > 0"
        data-ma-item-summary
        class="w-[360px] max-w-full border-b border-border bg-popover py-[var(--pxd-space-xs)] pl-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
        :class="pinned ? 'pr-[calc(var(--pxd-space-md)+48px)]' : 'pr-[var(--pxd-space-md)]'"
      >
        <div
          v-for="(line, index) in summary"
          :key="index"
          class="break-words"
          :class="index === 0 ? 'font-medium text-popover-foreground' : ''"
        >
          {{ line }}
        </div>
      </div>
      <SaleItemCard
        :record="record"
        :localizer="localizer"
        :hide-right-ornament="pinned && !(summary && summary.length > 0)"
        :pickable-mods="pinned ? pickableMods : undefined"
        :active-mod="activeMod"
        @pick="emit('pick', $event)"
      />
      <div
        v-if="hint && !pinned"
        data-ma-item-hint
        class="w-[360px] max-w-full border-t border-border bg-popover px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] text-center text-[length:var(--pxd-font-caption)] text-muted-foreground"
      >
        {{ hint }}
      </div>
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
