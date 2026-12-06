import { onBeforeUnmount, watch, type Ref } from 'vue';

type ResizeCallback = (entry: ResizeObserverEntry) => void;

/** 數百個詞綴列共用一個 ResizeObserver，避免每列各自建立 observer */
let sharedObserver: ResizeObserver | null = null;
let sharedObserverCtor: typeof ResizeObserver | null = null;
const callbacks = new WeakMap<Element, ResizeCallback>();

const getObserver = (): ResizeObserver | null => {
  if (typeof ResizeObserver === 'undefined') return null;
  if (!sharedObserver || sharedObserverCtor !== ResizeObserver) {
    sharedObserver?.disconnect();
    sharedObserverCtor = ResizeObserver;
    sharedObserver = new ResizeObserver((entries) => {
      for (const entry of entries) callbacks.get(entry.target)?.(entry);
    });
  }
  return sharedObserver;
};

/** 元素尺寸變動（含首次觀察）時呼叫 callback；元素切換或元件卸載時自動解除 */
export function useSharedResizeObserver(
  target: Ref<HTMLElement | null | undefined>,
  callback: ResizeCallback,
): void {
  let observed: HTMLElement | null = null;

  const release = () => {
    if (!observed) return;
    callbacks.delete(observed);
    sharedObserver?.unobserve(observed);
    observed = null;
  };

  watch(
    target,
    (el) => {
      if (el === observed) return;
      release();
      const observer = el ? getObserver() : null;
      if (!el || !observer) return;
      observed = el;
      callbacks.set(el, callback);
      observer.observe(el);
    },
    { immediate: true, flush: 'post' },
  );

  onBeforeUnmount(release);
}
