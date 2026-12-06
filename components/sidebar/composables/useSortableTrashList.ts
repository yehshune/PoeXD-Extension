import {
  getCurrentInstance,
  getCurrentScope,
  nextTick,
  onMounted,
  onScopeDispose,
  onUnmounted,
  watch,
  type ComputedRef,
  type Ref,
} from 'vue';
import type SortableJS from 'sortablejs';
import {
  AutoScroller,
  Cursor,
  DragDropManager,
  Feedback,
  PointerActivationConstraints,
  PointerSensor,
  PreventSelection,
  Scroller,
} from '@dnd-kit/dom';
import { Sortable, isSortable } from '@dnd-kit/dom/sortable';
import { scheduleAfterSortableDrop, useDragTrash } from './useDragTrash';

type SidebarDragScrollOptions = Pick<
  SortableJS.Options,
  'scroll' | 'forceAutoScrollFallback' | 'scrollSensitivity' | 'scrollSpeed' | 'bubbleScroll'
>;

/**
 * 側邊欄清單拖曳時靠近上下邊緣自動捲動的 SortableJS 設定（供尚未遷移的 BookmarkPane 使用）。
 * 側邊欄在 shadow root 內，瀏覽器原生的拖曳自動捲動不會作用，因此強制使用 Sortable 的 fallback，
 * 並指定實際捲動的 viewport，避免冒泡去捲動官方頁面。
 */
export function createSidebarDragScrollOptions(
  scrollEl: HTMLElement | null,
): SidebarDragScrollOptions {
  return {
    scroll: scrollEl ?? undefined,
    forceAutoScrollFallback: true,
    scrollSensitivity: 48,
    scrollSpeed: 20,
    bubbleScroll: false,
  };
}

/**
 * 依拖曳結果把 id 從 from 位置移到 to 位置，回傳新陣列（不修改輸入）。
 * 索引超出範圍或位置不變時回傳原順序的複本。
 */
export function moveListId(ids: readonly string[], from: number, to: number): string[] {
  const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < ids.length;
  if (!inRange(from) || !inRange(to) || from === to) return [...ids];
  const without = ids.filter((_, i) => i !== from);
  return [...without.slice(0, to), ids[from], ...without.slice(to)];
}

export interface Point2D {
  x: number;
  y: number;
}

export function isPointInsideRect(
  point: Point2D,
  rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
): boolean {
  if (rect.right <= rect.left || rect.bottom <= rect.top) return false;
  return (
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
  );
}

function resolveEventTargetElement(event: Event): Element | null {
  if (typeof event.composedPath === 'function') {
    const first = event.composedPath()[0];
    if (first instanceof Element) return first;
  }
  return event.target instanceof Element ? event.target : null;
}

function matchesWithinBoundary(target: Element, selector: string, boundary: Element): boolean {
  let current: Element | null = target;
  while (current) {
    if (typeof current.matches === 'function' && current.matches(selector)) {
      return true;
    }
    if (current === boundary) break;
    current = current.parentElement;
  }
  return false;
}

/**
 * 判斷 pointerdown 是否應阻止開始拖曳（穿透 Shadow DOM `composedPath` 並限定在單一項目邊界內）。
 */
export function shouldPreventDragActivation(
  event: Event,
  sourceElement: Element | undefined,
  handleSelector?: string,
  filterSelector?: string,
): boolean {
  if (!sourceElement) return true;
  const target = resolveEventTargetElement(event);
  if (!target) return false;
  if (filterSelector && matchesWithinBoundary(target, filterSelector, sourceElement)) {
    return true;
  }
  if (handleSelector && !matchesWithinBoundary(target, handleSelector, sourceElement)) {
    return true;
  }
  return false;
}

export type ScheduleDropFn = (work: () => void | Promise<void>) => (() => void) | void;

export interface SortableTrashListOptions {
  listRef: Readonly<Ref<HTMLElement | null>>;
  scrollSelector: string;
  draggableSelector: string;
  handle?: string;
  filter?: string;
  canDrag: Readonly<Ref<boolean>>;
  hasItems: Readonly<Ref<boolean>>;
  getItemId: (el: HTMLElement) => string | undefined;
  getOrderedIds: () => readonly string[];
  onReorder: (nextIds: string[]) => void | Promise<void>;
  onTrashDrop: (itemId: string) => void | Promise<void>;
  scheduleDrop?: ScheduleDropFn;
}

export interface SortableTrashListSession {
  setTrashZoneRef: (target: unknown) => void;
  isDragging: Ref<boolean>;
  isOverTrash: Ref<boolean>;
  trashStyle: ComputedRef<Record<string, string>>;
  dispose: () => void;
  /** 供整合測試檢視或驅動底層 @dnd-kit/dom 管理器。 */
  manager: DragDropManager;
}

const SORTABLE_TRANSITION = {
  duration: 200,
  easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
  idle: false,
} as const;

const DROP_ANIMATION = {
  duration: 200,
  easing: 'ease',
} as const;

export function useSortableTrashList(options: SortableTrashListOptions): SortableTrashListSession {
  const scheduleDrop: ScheduleDropFn = options.scheduleDrop ?? scheduleAfterSortableDrop;
  const dragTrash = useDragTrash(options.scrollSelector);

  const manager = new DragDropManager({
    sensors: [
      PointerSensor.configure({
        activationConstraints: [new PointerActivationConstraints.Distance({ value: 5 })],
        preventActivation: (event, source) =>
          shouldPreventDragActivation(event, source.element, options.handle, options.filter),
      }),
    ],
    plugins: [
      AutoScroller.configure({
        threshold: { x: 0, y: 0.12 },
      }),
      Cursor,
      Feedback.configure({
        feedback: 'clone',
        dropAnimation: DROP_ANIMATION,
      }),
      PreventSelection,
    ],
  });

  manager.renderer = {
    get rendering() {
      return nextTick();
    },
  };

  // 只允許自動捲動側邊欄清單本身的 scroll container，避免靠近上下緣時捲動到官方頁面
  const scroller = manager.registry.plugins.get(Scroller);
  if (scroller) {
    scroller.getScrollableElements = () => {
      const scrollEl = options.listRef.value?.closest<HTMLElement>(options.scrollSelector);
      return scrollEl ? new Set([scrollEl]) : null;
    };
  }

  const sortableMap = new Map<HTMLElement, Sortable>();
  const pendingDropCancels = new Set<() => void>();
  let listObserver: MutationObserver | null = null;
  let observedListEl: HTMLElement | null = null;
  let disposed = false;
  let pendingSync = false;
  let syncQueued = false;

  const cancelPendingDrops = () => {
    for (const cancel of pendingDropCancels) {
      cancel();
    }
    pendingDropCancels.clear();
  };

  const enqueueDropWork = (work: () => void | Promise<void>) => {
    if (disposed) return;
    let cancel: (() => void) | undefined;
    const maybeCancel = scheduleDrop(() => {
      if (cancel) pendingDropCancels.delete(cancel);
      if (disposed) return;
      return work();
    });
    if (typeof maybeCancel === 'function') {
      cancel = maybeCancel;
      pendingDropCancels.add(maybeCancel);
    }
  };

  const destroySortables = () => {
    for (const sortable of sortableMap.values()) {
      sortable.destroy();
    }
    sortableMap.clear();
  };

  const disconnectObserver = () => {
    listObserver?.disconnect();
    listObserver = null;
    observedListEl = null;
  };

  const updateTrashHover = (point: Point2D | undefined) => {
    const trashEl = dragTrash.trashZone.value;
    if (!trashEl || !point) {
      dragTrash.isOverTrash.value = false;
      trashEl?.classList.remove('drag-hover');
      return;
    }
    const over = isPointInsideRect(point, trashEl.getBoundingClientRect());
    dragTrash.isOverTrash.value = over;
    trashEl.classList.toggle('drag-hover', over);
  };

  const syncItems = () => {
    if (disposed) return;
    const listEl = options.listRef.value;
    if (!listEl) {
      disconnectObserver();
      destroySortables();
      return;
    }

    if (listEl !== observedListEl) {
      disconnectObserver();
      if (typeof MutationObserver !== 'undefined') {
        listObserver = new MutationObserver((mutations) => {
          if (disposed) return;
          const hasRelevantChange = mutations.some((mutation) =>
            [...mutation.addedNodes, ...mutation.removedNodes].some(
              (node) => node instanceof HTMLElement && node.matches(options.draggableSelector),
            ),
          );
          if (hasRelevantChange) {
            scheduleSync();
          }
        });
        listObserver.observe(listEl, { childList: true });
        observedListEl = listEl;
      }
    }

    if (!manager.dragOperation.status.idle) {
      pendingSync = true;
      return;
    }

    pendingSync = false;
    const itemElements = Array.from(listEl.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement &&
        !child.hasAttribute('data-dnd-placeholder') &&
        child.matches(options.draggableSelector),
    );
    const activeElements = new Set(itemElements);

    for (const [el, sortable] of sortableMap.entries()) {
      if (!activeElements.has(el)) {
        sortable.destroy();
        sortableMap.delete(el);
      }
    }

    const disabled = !options.canDrag.value;
    itemElements.forEach((el, index) => {
      const id = options.getItemId(el);
      if (!id) return;
      const existing = sortableMap.get(el);
      if (existing) {
        existing.id = id;
        existing.index = index;
        existing.disabled = disabled;
      } else {
        const sortable = new Sortable(
          {
            id,
            index,
            element: el,
            disabled,
            transition: SORTABLE_TRANSITION,
          },
          manager,
        );
        sortable.register();
        sortableMap.set(el, sortable);
      }
    });
  };

  const scheduleSync = () => {
    if (disposed || syncQueued) return;
    syncQueued = true;
    void nextTick(() => {
      syncQueued = false;
      syncItems();
    });
  };

  const unsubDragStart = manager.monitor.addEventListener('dragstart', () => {
    if (disposed) return;
    const feedback = manager.registry.plugins.get(Feedback);
    if (feedback) {
      feedback.dropAnimation = undefined;
    }
    dragTrash.beginDrag();
  });

  const unsubDragMove = manager.monitor.addEventListener('dragmove', (event) => {
    if (disposed || !dragTrash.isDragging.value) return;
    const current = manager.dragOperation.position.current;
    const nextPoint =
      event.to ??
      (event.by && current ? { x: current.x + event.by.x, y: current.y + event.by.y } : current);
    updateTrashHover(nextPoint);
  });

  const unsubDragEnd = manager.monitor.addEventListener('dragend', (event) => {
    if (disposed) return;
    const droppedOverTrash = dragTrash.isOverTrash.value;
    const canceled = event.canceled;
    const source = event.operation.source;
    const itemId = source ? String(source.id) : undefined;
    const oldIndex = isSortable(source) ? source.initialIndex : undefined;
    const newIndex = isSortable(source) ? source.index : undefined;

    if (droppedOverTrash && !canceled) {
      const feedback = manager.registry.plugins.get(Feedback);
      if (feedback) {
        feedback.dropAnimation = null;
      }
    }

    dragTrash.endDrag();
    pendingSync = true;

    const ids = options.getOrderedIds();
    enqueueDropWork(async () => {
      try {
        if (canceled) return;
        if (droppedOverTrash) {
          if (itemId) await options.onTrashDrop(itemId);
          return;
        }
        if (typeof oldIndex !== 'number' || typeof newIndex !== 'number' || newIndex === oldIndex) {
          return;
        }
        await options.onReorder(moveListId(ids, oldIndex, newIndex));
      } finally {
        if (!disposed && pendingSync) {
          scheduleSync();
        }
      }
    });
  });

  const stopCanDragWatch = watch(options.canDrag, (enabled) => {
    for (const sortable of sortableMap.values()) {
      sortable.disabled = !enabled;
    }
  });

  const stopListWatch = watch(
    [options.listRef, options.hasItems, () => options.getOrderedIds().join('\0')],
    scheduleSync,
    { flush: 'post' },
  );

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelPendingDrops();
    stopCanDragWatch();
    stopListWatch();
    unsubDragStart();
    unsubDragMove();
    unsubDragEnd();
    disconnectObserver();
    destroySortables();
    manager.destroy();
    dragTrash.dispose();
  };

  if (getCurrentInstance()) {
    onMounted(scheduleSync);
    onUnmounted(dispose);
  } else {
    syncItems();
    if (getCurrentScope()) {
      onScopeDispose(dispose);
    }
  }

  return {
    setTrashZoneRef: dragTrash.setTrashZoneRef,
    isDragging: dragTrash.isDragging,
    isOverTrash: dragTrash.isOverTrash,
    trashStyle: dragTrash.trashStyle,
    dispose,
    manager,
  };
}
