import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';

interface CardTarget {
  readonly itemId: string;
  readonly anchor: HTMLElement;
}

export interface SaleItemCardOptions {
  /** 目前表格裡的售出；被篩掉的紀錄不再顯示物品卡 */
  readonly rows: () => readonly { readonly record: SaleRecord }[];
  /** 一列的選擇器：物品卡對齊整列，點在列上不算點到外面 */
  readonly rowSelector: string;
  /** 滑過物品名稱多久後才預覽（毫秒），掃過表格時不會一路閃出物品卡 */
  readonly previewDelay?: number;
}

/**
 * 售出表格共用的物品卡狀態：滑過物品名稱稍等一下預覽、點一列固定；
 * 固定時滑過其他列暫時預覽那一列，離開後回到固定的那張。點表格外或按 Esc 取消固定。
 */
export function useSaleItemCard({ rows, rowSelector, previewDelay = 250 }: SaleItemCardOptions) {
  const hovered = shallowRef<CardTarget | null>(null);
  const pinned = shallowRef<CardTarget | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const rowOf = (element: HTMLElement) => element.closest<HTMLElement>(rowSelector) ?? element;
  const cancelPreview = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const shown = computed(() => {
    // 滑過已固定的那一列時仍顯示固定狀態的物品卡
    const preview = hovered.value;
    const target = preview && preview.itemId !== pinned.value?.itemId ? preview : pinned.value;
    if (!target) return null;
    const record = rows().find((row) => row.record.itemId === target.itemId)?.record;
    return record ? { record, anchor: target.anchor, pinned: target === pinned.value } : null;
  });
  const pinnedId = computed(() => pinned.value?.itemId ?? null);

  const previewEnter = (itemId: string, event: Event) => {
    const anchor = rowOf(event.currentTarget as HTMLElement);
    cancelPreview();
    timer = setTimeout(() => {
      timer = undefined;
      hovered.value = { itemId, anchor };
    }, previewDelay);
  };
  const previewLeave = () => {
    cancelPreview();
    hovered.value = null;
  };
  const pinAt = (itemId: string, anchor: HTMLElement) => {
    pinned.value = { itemId, anchor: rowOf(anchor) };
  };
  const togglePin = (itemId: string, event: Event) => {
    cancelPreview();
    hovered.value = null;
    if (pinned.value?.itemId === itemId) pinned.value = null;
    else pinAt(itemId, event.currentTarget as HTMLElement);
  };
  const close = () => {
    pinned.value = null;
  };

  const onDocumentPointerDown = (event: PointerEvent) => {
    if (!pinned.value) return;
    const target = event.target as Element | null;
    if (target?.closest(`[data-ma-item-popover], ${rowSelector}`)) return;
    pinned.value = null;
  };
  const onDocumentKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') pinned.value = null;
  };
  onMounted(() => {
    document.addEventListener('pointerdown', onDocumentPointerDown);
    document.addEventListener('keydown', onDocumentKeydown);
  });
  onBeforeUnmount(() => {
    cancelPreview();
    document.removeEventListener('pointerdown', onDocumentPointerDown);
    document.removeEventListener('keydown', onDocumentKeydown);
  });

  watch(rows, (list) => {
    const ids = new Set(list.map((row) => row.record.itemId));
    if (pinned.value && !ids.has(pinned.value.itemId)) pinned.value = null;
    if (hovered.value && !ids.has(hovered.value.itemId)) hovered.value = null;
  });

  return { shown, pinnedId, previewEnter, previewLeave, togglePin, pinAt, close };
}
