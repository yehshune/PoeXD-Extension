import {
  computed,
  nextTick,
  onScopeDispose,
  shallowReadonly,
  shallowRef,
  watch,
  type Ref,
} from 'vue';
import {
  clampGuideRectToViewport,
  padGuideRect,
  placeGuideBubble,
  type GuideBubblePosition,
  type GuideRect,
} from './page-guide-geometry';
import type { PageGuideSession } from './usePageGuide';

const RING_PADDING = 6;

const sameRect = (a: GuideRect | null, b: GuideRect | null) =>
  a === b ||
  Boolean(
    a && b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height,
  );

export interface UsePageGuideOverlayGeometryOptions {
  guide: PageGuideSession;
  /** 指出位置時的名稱標籤 */
  label: Readonly<Ref<HTMLElement | null>>;
}

/** 量測外框、名稱標籤與預覽列的位置。頁面捲動、縮放或內容改變時才重算，不逐幀輪詢。 */
export function usePageGuideOverlayGeometry({ guide, label }: UsePageGuideOverlayGeometryOptions) {
  const ringRect = shallowRef<GuideRect | null>(null);
  const labelPosition = shallowRef<GuideBubblePosition | null>(null);
  const previewRect = shallowRef<GuideRect | null>(null);
  const mode = computed(() => guide.state.mode);

  let frame = 0;
  let stopTracking: (() => void) | undefined;

  const measure = () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const target = guide.element.value?.getBoundingClientRect();
    const ring =
      target && target.width > 0 && target.height > 0
        ? clampGuideRectToViewport(padGuideRect(target, RING_PADDING), viewport)
        : null;
    if (!sameRect(ring, ringRect.value)) ringRect.value = ring;

    const previewFrame =
      mode.value === 'preview' ? document.querySelector('[data-page-guide-mock-frame]') : null;
    const preview = previewFrame
      ? padGuideRect(previewFrame.getBoundingClientRect(), RING_PADDING)
      : null;
    if (!sameRect(preview, previewRect.value)) previewRect.value = preview;

    if (!label.value) return;
    const next = placeGuideBubble(
      ring,
      { width: label.value.offsetWidth, height: label.value.offsetHeight },
      viewport,
    );
    const current = labelPosition.value;
    if (current?.top !== next.top || current.left !== next.left) labelPosition.value = next;
  };

  const scheduleMeasure = () => {
    if (mode.value === 'idle' || frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      measure();
    });
  };

  const startTracking = () => {
    const events = ['scroll', 'resize', 'transitionend', 'click'] as const;
    for (const name of events) window.addEventListener(name, scheduleMeasure, true);
    const resize = new ResizeObserver(scheduleMeasure);
    resize.observe(document.documentElement);
    const mutation = new MutationObserver(scheduleMeasure);
    mutation.observe(document.body, { childList: true, subtree: true });
    mutation.observe(document.documentElement, { attributes: true });
    return () => {
      for (const name of events) window.removeEventListener(name, scheduleMeasure, true);
      resize.disconnect();
      mutation.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
    };
  };

  watch(
    [mode, guide.element, label],
    ([nextMode]) => {
      if (nextMode === 'idle') {
        stopTracking?.();
        stopTracking = undefined;
        ringRect.value = null;
        labelPosition.value = null;
        previewRect.value = null;
        return;
      }
      stopTracking ??= startTracking();
      void nextTick(() => {
        if (mode.value === 'idle') return;
        measure();
        scheduleMeasure();
      });
    },
    { immediate: true, flush: 'post' },
  );

  onScopeDispose(() => stopTracking?.());

  return {
    ringRect: shallowReadonly(ringRect),
    labelPosition: shallowReadonly(labelPosition),
    previewRect: shallowReadonly(previewRect),
  };
}
