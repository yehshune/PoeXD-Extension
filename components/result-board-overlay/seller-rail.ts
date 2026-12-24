import { useResizeObserver } from '@vueuse/core';
import { computed, nextTick, shallowRef, watch, type Ref } from 'vue';

/**
 * 只露出一行的賣家排行：放不下的收起來，展開時浮在結果上方。
 * 選中的賣家若剛好放不下，就排到最前面，讓使用者一直看得到目前看的是誰。
 */
export function useSellerRail(input: {
  rail: Readonly<Ref<HTMLElement | null>>;
  /** 晶片顯示的內容；任何變動都可能改變寬度，要重新判斷放不放得下 */
  chips: () => readonly unknown[];
  selected: () => string | null;
  /** 每張賣家晶片上記錄帳號的 `dataset` 名稱 */
  datasetKey: string;
}) {
  const { rail, chips, selected, datasetKey } = input;
  const expanded = shallowRef(false);
  const overflowed = shallowRef<ReadonlySet<string>>(new Set());
  const pinned = shallowRef<string | null>(null);

  /** 換到第二行以後的賣家就是放不下的 */
  function measure(): void {
    const elements = Array.from(rail.value?.children ?? []) as HTMLElement[];
    const firstTop = Math.min(...elements.map((chip) => chip.offsetTop));
    const next = new Set<string>();
    for (const chip of elements) {
      const account = chip.dataset[datasetKey];
      if (account && chip.offsetTop > firstTop + 2) next.add(account);
    }
    const current = overflowed.value;
    if (next.size === current.size && [...next].every((account) => current.has(account))) return;
    overflowed.value = next;
  }

  useResizeObserver(rail, measure);
  watch([chips, pinned, rail], () => void nextTick(measure), { flush: 'post' });
  watch(
    [selected, overflowed],
    ([account]) => {
      if (account !== pinned.value) {
        pinned.value = account && overflowed.value.has(account) ? account : null;
      }
    },
    { flush: 'post' },
  );

  return {
    expanded,
    overflowed,
    hasMore: computed(() => expanded.value || overflowed.value.size > 0),
    chipClass: (account: string) => [
      account === pinned.value ? 'order-first' : '',
      !expanded.value && overflowed.value.has(account) ? 'invisible' : '',
    ],
    railClass: computed(() =>
      expanded.value
        ? 'z-20 max-h-[45vh] overflow-y-auto overscroll-contain border border-border bg-card shadow-md'
        : 'max-h-[var(--control-height-sm)] overflow-hidden',
    ),
    collapse: () => {
      expanded.value = false;
    },
  };
}
