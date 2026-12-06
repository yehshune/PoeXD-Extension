import { getCurrentScope, nextTick, onScopeDispose, ref, toRaw, watch, type Ref } from 'vue';
import {
  AutoScroller,
  Cursor,
  DragDropManager,
  Draggable,
  Droppable,
  Feedback,
  PointerActivationConstraints,
  PointerSensor,
  PreventSelection,
  Scroller,
} from '@dnd-kit/dom';
import { Sortable, isSortable } from '@dnd-kit/dom/sortable';
import type { Bookmark, BookmarkGroup } from '../bookmark-types';
import type { BookmarkMutationIntent } from '../bookmark-model';
import { scheduleAfterSortableDrop } from './useDragTrash';
import { isPointInsideRect, shouldPreventDragActivation } from './useSortableTrashList';
import {
  getFolderDeleteImpact,
  isDirectlyDeletableEmptyFolder,
  type FolderDropIntent,
} from '@/utils/bookmark-folder-tree';
import {
  createFolderDropSession,
  type FolderCardGeometry,
  type FolderDropSession,
} from './bookmark-folder-drop-planner';
import { t } from '@/utils/i18n';

export type BookmarkDragKind = 'folder' | 'bookmark';

export interface BookmarkDragEntity {
  kind: BookmarkDragKind;
  id: string;
}

export const FOLDER_DRAG_HANDLE_SELECTOR = '.folder-drag-handle';
export const BOOKMARK_DRAG_FILTER_SELECTOR = 'input, button';

export const bookmarkDragId = (bookmarkId: string) => `bm:${bookmarkId}`;
export const wrapperDropId = (groupId: string) => `wrapper:${groupId}`;
export const folderDragId = (folderId: string) => `folder:${folderId}`;

const WRAPPER_COLLISION_PRIORITY_LOW = 1;

const BOOKMARK_SORTABLE_TRANSITION = {
  duration: 200,
  easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
  idle: false,
} as const;

const DROP_ANIMATION = {
  duration: 180,
  easing: 'ease',
} as const;

export interface BookmarkSortableOptions {
  bookmarks: Readonly<Ref<readonly Bookmark[]>>;
  groups: Readonly<Ref<readonly BookmarkGroup[]>>;
  listRenderKey: Ref<number>;
  isDragging: Readonly<Ref<boolean>>;
  isOverTrash: Ref<boolean>;
  trashZone?: Readonly<Ref<HTMLElement | null>>;
  beginDrag: (entity?: BookmarkDragEntity) => void;
  endDrag: () => void;
  execute: (intent: BookmarkMutationIntent) => Promise<boolean>;
  containerRef?: Readonly<Ref<HTMLElement | null>>;
  isDragEnabled?: Readonly<Ref<boolean>>;
  elementFromPoint?: (x: number, y: number) => Element | null;
  collapsedGroupIds?: Readonly<Ref<ReadonlySet<string>>>;
  transientExpandedFolderIds?: Ref<Set<string>>;
  onTransientExpand?: (folderId: string) => void;
  indentationWidth?: number;
  /** Workspace 樹狀態簽章；變動時自動同步拖曳實體，拖曳中延後到拖曳結束。 */
  syncSource?: Readonly<Ref<string>>;
  /** Workspace 是否仍在初始載入；載入完成後才會觸發反應式同步。 */
  isLoading?: Readonly<Ref<boolean>>;
}

function readCssVarNumber(el: HTMLElement, varName: string): number {
  let current: Element | null = el;
  while (current) {
    const style = window.getComputedStyle(current);
    const raw = style.getPropertyValue(varName);
    if (raw) {
      const val = parseFloat(raw);
      if (Number.isFinite(val) && val > 0) return val;
    }
    if (current instanceof HTMLElement && current.style) {
      const inlineRaw = current.style.getPropertyValue(varName);
      if (inlineRaw) {
        const val = parseFloat(inlineRaw);
        if (Number.isFinite(val) && val > 0) return val;
      }
    }
    if (current.parentElement) {
      current = current.parentElement;
    } else {
      const rootNode = current.getRootNode?.();
      if (rootNode && rootNode !== current && 'host' in rootNode) {
        current = (rootNode as ShadowRoot).host as Element;
      } else {
        break;
      }
    }
  }

  const docEl = el.ownerDocument?.documentElement;
  if (docEl) {
    const raw = window.getComputedStyle(docEl).getPropertyValue(varName);
    if (raw) {
      const val = parseFloat(raw);
      if (Number.isFinite(val) && val > 0) return val;
    }
    if (docEl.style) {
      const inlineRaw = docEl.style.getPropertyValue(varName);
      if (inlineRaw) {
        const val = parseFloat(inlineRaw);
        if (Number.isFinite(val) && val > 0) return val;
      }
    }
  }

  return 0;
}

/**
 * 依據當前 rendered DOM 與 CSS 變數動態測量樹狀每層縮排寬度 (Scale x Density)
 */
export function resolveTreeIndentationWidth(container: HTMLElement | null): number {
  if (!container || typeof window === 'undefined') {
    return 20;
  }

  // 1. 若 DOM 中已存在實際渲染的扁平兄弟資料夾，優先測量真實 left 差
  const containers = Array.from(
    container.querySelectorAll<HTMLElement>('.group-container[data-depth]'),
  );
  const rootContainer = containers.find((c) => c.getAttribute('data-depth') === '0');
  const childContainerFlat = containers.find((c) => {
    const d = parseInt(c.getAttribute('data-depth') ?? '0', 10);
    return d > 0;
  });
  if (rootContainer && childContainerFlat) {
    const depth = parseInt(childContainerFlat.getAttribute('data-depth') ?? '1', 10);
    const diff =
      (childContainerFlat.getBoundingClientRect().left -
        rootContainer.getBoundingClientRect().left) /
      (depth || 1);
    if (diff > 0) return Math.round(diff);
  }

  // 2. 從目前 runtime scale/density token 取得完整 nesting step (--pxd-space-lg + --pxd-space-md)
  const tokenLg = readCssVarNumber(container, '--pxd-space-lg');
  const tokenMd = readCssVarNumber(container, '--pxd-space-md');

  if (tokenLg > 0 && tokenMd > 0) {
    return Math.round(tokenLg + tokenMd);
  }

  const lgStep = tokenLg > 0 ? tokenLg : 12;
  const mdStep = tokenMd > 0 ? tokenMd : 8;

  const total = lgStep + mdStep;
  if (total > 0) {
    return Math.round(total);
  }

  return 20;
}

/**
 * 依據相鄰 rendered DOM 卡片或 runtime CSS 變數動態測量資料夾卡片之間的 gap (支援 UI Scale x Density)
 */
export function resolveFolderRowGap(
  container: HTMLElement | null,
  slotEl: HTMLElement,
  position: 'before' | 'after',
): number {
  if (typeof window !== 'undefined' && slotEl) {
    if (position === 'before') {
      const prevEl = slotEl.previousElementSibling as HTMLElement | null;
      if (prevEl && prevEl.classList.contains('group-container')) {
        const prevRect = prevEl.getBoundingClientRect();
        const currRect = slotEl.getBoundingClientRect();
        const measured = currRect.top - prevRect.bottom;
        if (measured > 0) return measured;
      }
    } else {
      const nextEl = slotEl.nextElementSibling as HTMLElement | null;
      if (nextEl && nextEl.classList.contains('group-container')) {
        const nextRect = nextEl.getBoundingClientRect();
        const currRect = slotEl.getBoundingClientRect();
        const measured = nextRect.top - currRect.bottom;
        if (measured > 0) return measured;
      }
    }
  }

  // Fallback to runtime CSS variables
  if (container) {
    const tokenBookmarkGap = readCssVarNumber(container, '--pxd-bookmark-tree-gap');
    if (tokenBookmarkGap > 0) return tokenBookmarkGap;
    const tokenGap = readCssVarNumber(container, '--pxd-row-gap');
    if (tokenGap > 0) return tokenGap;
    const tokenMd = readCssVarNumber(container, '--pxd-space-md');
    if (tokenMd > 0) return tokenMd;
  }
  return 8;
}

export function resolveHitTestElement(
  container: ParentNode | null | undefined,
  clientX: number,
  clientY: number,
  customElementFromPoint?: (x: number, y: number) => Element | null,
): Element | null {
  if (customElementFromPoint) {
    return customElementFromPoint(clientX, clientY);
  }

  // 1. Resolve via container's root node (ShadowRoot in sidebar, Document otherwise)
  if (
    container &&
    'getRootNode' in container &&
    typeof (container as any).getRootNode === 'function'
  ) {
    const root = (container as any).getRootNode();
    if (root && typeof root.elementFromPoint === 'function') {
      const el = root.elementFromPoint(clientX, clientY);
      if (el) return el;
    }
  }

  // 2. Fall back to document.elementFromPoint with open shadow root penetration
  if (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
    let el = document.elementFromPoint(clientX, clientY);
    while (
      el &&
      (el as HTMLElement).shadowRoot &&
      typeof (el as HTMLElement).shadowRoot?.elementFromPoint === 'function'
    ) {
      const inner = (el as HTMLElement).shadowRoot!.elementFromPoint(clientX, clientY);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  return null;
}

export interface BookmarkReorderParams {
  bookmarks: readonly Bookmark[];
  groups: readonly BookmarkGroup[];
  draggedBookmarkId: string;
  sourceGroupId?: string;
  targetGroupId?: string;
  newIndex?: number;
}

export function calculateBookmarkReorderPlacements(
  params: BookmarkReorderParams,
): Array<{ id: string; groupId: string; order: number }> | null {
  const { bookmarks, groups, draggedBookmarkId } = params;
  if (!draggedBookmarkId) return null;

  const draggedBookmark = bookmarks.find((b) => b.id === draggedBookmarkId);
  if (!draggedBookmark) return null;

  const targetGroupId = params.targetGroupId || draggedBookmark.groupId;
  if (
    !groups.some((g) => g.id === targetGroupId) &&
    !bookmarks.some((b) => b.groupId === targetGroupId)
  ) {
    return null;
  }

  // 1. Group bookmarks by folder in order
  const sortedGroups = groups.slice().sort((a, b) => a.order - b.order);
  const groupBookmarksMap = new Map<string, Bookmark[]>();

  for (const g of sortedGroups) {
    groupBookmarksMap.set(g.id, []);
  }
  for (const b of bookmarks) {
    if (!groupBookmarksMap.has(b.groupId)) {
      groupBookmarksMap.set(b.groupId, []);
    }
  }
  for (const b of bookmarks) {
    groupBookmarksMap.get(b.groupId)!.push(b);
  }
  for (const list of groupBookmarksMap.values()) {
    list.sort((a, b) => a.order - b.order);
  }

  // 2. Remove dragged bookmark from its current location
  let found = false;
  for (const list of groupBookmarksMap.values()) {
    const idx = list.findIndex((b) => b.id === draggedBookmarkId);
    if (idx !== -1) {
      list.splice(idx, 1);
      found = true;
      break;
    }
  }
  if (!found) return null;

  // 3. Insert into target group at newIndex
  const targetList = groupBookmarksMap.get(targetGroupId);
  if (!targetList) return null;

  let insertIndex = targetList.length;
  if (typeof params.newIndex === 'number' && !isNaN(params.newIndex)) {
    insertIndex = Math.max(0, Math.min(params.newIndex, targetList.length));
  }
  targetList.splice(insertIndex, 0, {
    ...draggedBookmark,
    groupId: targetGroupId,
  });

  // 4. Generate deterministic placements in group order
  const placements: Array<{ id: string; groupId: string; order: number }> = [];
  for (const g of sortedGroups) {
    const list = groupBookmarksMap.get(g.id);
    if (list) {
      for (const b of list) {
        placements.push({
          id: b.id,
          groupId: g.id,
          order: placements.length,
        });
      }
    }
  }
  for (const [gid, list] of groupBookmarksMap.entries()) {
    if (!sortedGroups.some((g) => g.id === gid)) {
      for (const b of list) {
        placements.push({
          id: b.id,
          groupId: gid,
          order: placements.length,
        });
      }
    }
  }

  // 5. Ensure uniqueness and totality
  if (placements.length !== bookmarks.length) return null;
  const uniqueIds = new Set(placements.map((p) => p.id));
  if (uniqueIds.size !== bookmarks.length) return null;

  return placements;
}

type ActiveDragOrigin =
  | {
      kind: 'bookmark';
      bookmarkId: string;
      sourceGroupId: string;
      element: HTMLElement | undefined;
    }
  | {
      kind: 'folder';
      folderId: string;
      element: HTMLElement | undefined;
    };

class BookmarkPointerSensor extends PointerSensor {
  cancel(event?: Event) {
    this.handleCancel(
      (event ?? new Event('cancel')) as Parameters<PointerSensor['handleCancel']>[0],
    );
  }
}

export function useBookmarkSortables(options: BookmarkSortableOptions) {
  const folderDraggableMap = new Map<HTMLElement, Draggable>();
  const wrapperDroppableMap = new Map<HTMLElement, Droppable>();
  const bookmarkSortableMap = new Map<HTMLElement, Sortable>();

  const isReconciling = ref(false);
  let activeDropIntent: FolderDropIntent | null = null;
  let activeIndicatorEl: HTMLElement | null = null;
  let activeContainerEl: HTMLElement | null = null;
  let hoverExpandTimer: ReturnType<typeof setTimeout> | null = null;
  let hoverExpandTargetId: string | null = null;
  let pendingDragOverPoint: {
    draggedFolderId: string;
    clientX: number;
    clientY: number;
  } | null = null;
  let dragOverFrameId: number | null = null;
  let activeDragOrigin: ActiveDragOrigin | null = null;
  let lastDragPoint: { x: number; y: number } | undefined;
  let suppressingDestroyStop = false;
  let dropCleanupObserver: MutationObserver | null = null;
  const disconnectDropCleanupObserver = () => {
    dropCleanupObserver?.disconnect();
    dropCleanupObserver = null;
  };

  interface ActiveDropSessionHolder {
    source: readonly BookmarkGroup[];
    draggedFolderId: string;
    session: FolderDropSession;
    indentStep: number | null;
  }
  let activeDropSession: ActiveDropSessionHolder | null = null;

  const getFolderDropSession = (draggedFolderId: string): ActiveDropSessionHolder => {
    const source = options.groups.value;
    if (
      activeDropSession &&
      activeDropSession.source === source &&
      activeDropSession.draggedFolderId === draggedFolderId
    ) {
      return activeDropSession;
    }
    const folders = toRaw(source).map((group) => toRaw(group));
    activeDropSession = {
      source,
      draggedFolderId,
      session: createFolderDropSession(folders, draggedFolderId),
      indentStep: null,
    };
    return activeDropSession;
  };

  const findGroupHeader = (container: HTMLElement): HTMLElement | null =>
    (container.querySelector(':scope > .group-header-row') as HTMLElement | null) ??
    (container.querySelector('.group-header-row') as HTMLElement | null);

  const readCardGeometry = (
    container: HTMLElement,
    header: HTMLElement | null = findGroupHeader(container),
  ): FolderCardGeometry | null => {
    const folderId = container.getAttribute('data-group-id');
    if (!folderId) return null;
    const containerRect = container.getBoundingClientRect();
    const headerRect = header?.getBoundingClientRect();
    const rect =
      containerRect.height > 0
        ? containerRect
        : headerRect && headerRect.height > 0
          ? headerRect
          : containerRect;
    const depth = parseInt(container.getAttribute('data-depth') ?? '0', 10);
    return {
      folderId,
      depth: Number.isNaN(depth) ? 0 : depth,
      rect: {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        height: rect.height,
      },
      headerHeight: headerRect?.height,
    };
  };

  const internalTransientExpanded = ref<Set<string>>(new Set());
  const transientIds = options.transientExpandedFolderIds ?? internalTransientExpanded;

  let disposed = false;
  const pendingDropCancels = new Set<() => void>();
  const cancelPendingDrops = () => {
    for (const cancel of pendingDropCancels) {
      cancel();
    }
    pendingDropCancels.clear();
  };
  const scheduleDropWork = (work: () => void | Promise<void>) => {
    if (disposed) return;
    let cancel: (() => void) | undefined;
    cancel = scheduleAfterSortableDrop(() => {
      if (cancel) pendingDropCancels.delete(cancel);
      if (disposed) return;
      return work();
    });
    pendingDropCancels.add(cancel);
  };

  const hasContainerRef = options.containerRef !== undefined;
  const isEnabled = () => !disposed && (options.isDragEnabled ? options.isDragEnabled.value : true);

  const getContainer = (): ParentNode | null =>
    hasContainerRef ? (options.containerRef?.value ?? null) : document;

  const manager = new DragDropManager({
    sensors: [
      BookmarkPointerSensor.configure({
        activationConstraints: (_event, source) => [
          new PointerActivationConstraints.Distance({
            value: source.type === 'folder' ? 3 : 5,
          }),
        ],
        preventActivation: (event, source) => {
          if (source.type === 'folder') {
            return shouldPreventDragActivation(
              event,
              source.element,
              FOLDER_DRAG_HANDLE_SELECTOR,
              'input',
            );
          }
          return shouldPreventDragActivation(
            event,
            source.element,
            undefined,
            BOOKMARK_DRAG_FILTER_SELECTOR,
          );
        },
      }),
    ],
    plugins: [
      AutoScroller.configure({
        threshold: { x: 0, y: 0.1 },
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

  // 只允許自動捲動書籤清單的 viewport，避免冒泡捲動官方交易頁
  const scroller = manager.registry.plugins.get(Scroller);
  if (scroller) {
    scroller.getScrollableElements = () => {
      const container = getContainer();
      if (!container || typeof (container as Element).querySelector !== 'function') return null;
      const accordion = container.querySelector('.bookmark-accordion-list');
      return accordion ? new Set([accordion]) : null;
    };
  }

  const clearHoverExpandTimer = () => {
    if (hoverExpandTimer) {
      clearTimeout(hoverExpandTimer);
      hoverExpandTimer = null;
    }
    hoverExpandTargetId = null;
  };

  const clearFolderDropIndicator = () => {
    if (activeIndicatorEl) {
      activeIndicatorEl.classList.remove(
        'drop-indicator-before',
        'drop-indicator-inside',
        'drop-indicator-after',
      );
      activeIndicatorEl.style.removeProperty('--drop-indicator-indent');
      activeIndicatorEl.style.removeProperty('--drop-indicator-offset-y');
      activeIndicatorEl = null;
    }
    if (activeContainerEl) {
      activeContainerEl.classList.remove(
        'drop-indicator-before',
        'drop-indicator-inside',
        'drop-indicator-after',
      );
      activeContainerEl.style.removeProperty('--drop-indicator-indent');
      activeContainerEl.style.removeProperty('--drop-indicator-offset-y');
      activeContainerEl = null;
    }
    activeDropIntent = null;
  };

  const updateFolderDropIntentFromPoint = (
    draggedFolderId: string,
    clientX: number,
    clientY: number,
  ) => {
    if (typeof document === 'undefined') return;
    if (options.isOverTrash.value) {
      clearFolderDropIndicator();
      clearHoverExpandTimer();
      return;
    }

    const containerEl = options.containerRef?.value ?? (getContainer() as HTMLElement | null);
    const elem = resolveHitTestElement(containerEl, clientX, clientY, options.elementFromPoint);
    const targetContainer = elem?.closest('.group-container') as HTMLElement | null;

    let hitFolderId: string | null = null;
    let cards: FolderCardGeometry[] = [];

    if (targetContainer) {
      const targetHeader = findGroupHeader(targetContainer);
      if (!targetHeader) {
        clearFolderDropIndicator();
        clearHoverExpandTimer();
        return;
      }
      const hitGeometry = readCardGeometry(targetContainer, targetHeader);
      if (!hitGeometry) {
        clearFolderDropIndicator();
        clearHoverExpandTimer();
        return;
      }
      hitFolderId = hitGeometry.folderId;
      cards = [hitGeometry];
    } else if (containerEl) {
      cards = Array.from(
        containerEl.querySelectorAll<HTMLElement>('.group-container[data-group-id]'),
      )
        .filter((el) => !el.hasAttribute('data-dnd-placeholder'))
        .map((container) => readCardGeometry(container))
        .filter((card): card is FolderCardGeometry => card !== null);
    } else {
      clearFolderDropIndicator();
      clearHoverExpandTimer();
      return;
    }

    // 取得當前 effective 收合狀態 (排除拖曳中暫時展開的 transient 集合)
    const collapsedIds = options.collapsedGroupIds?.value ?? new Set<string>();
    const effectiveCollapsedIds = new Set<string>();
    for (const id of collapsedIds) {
      if (!transientIds.value.has(id)) {
        effectiveCollapsedIds.add(id);
      }
    }

    const sessionHolder = getFolderDropSession(draggedFolderId);
    const plan = sessionHolder.session.plan({
      pointer: { x: clientX, y: clientY },
      hitFolderId,
      cards,
      collapsedFolderIds: effectiveCollapsedIds,
    });

    if (!plan) {
      clearFolderDropIndicator();
      clearHoverExpandTimer();
      return;
    }

    // Transient auto-expand: 僅影響本次 drag，不寫 storage，不重置實體
    const targetFolderId = plan.dropIntent.targetFolderId;
    if (plan.shouldAutoExpand) {
      if (hoverExpandTargetId !== targetFolderId) {
        clearHoverExpandTimer();
        hoverExpandTargetId = targetFolderId;
        hoverExpandTimer = setTimeout(() => {
          if (hoverExpandTargetId === targetFolderId) {
            transientIds.value.add(targetFolderId);
            options.onTransientExpand?.(targetFolderId);
          }
        }, 500);
      }
    } else {
      clearHoverExpandTimer();
    }

    // 動態解析每層縮排寬度 (每次 drag 只量測一次，供 after 展開子樹負縮排使用)
    if (sessionHolder.indentStep === null) {
      sessionHolder.indentStep =
        options.indentationWidth ?? resolveTreeIndentationWidth(containerEl);
    }

    const slotContainer =
      (containerEl?.querySelector(
        `.group-container[data-group-id="${plan.slotFolderId}"]:not([data-dnd-placeholder])`,
      ) as HTMLElement | null) ?? targetContainer;
    if (!slotContainer) {
      clearFolderDropIndicator();
      return;
    }
    const slotHeader = findGroupHeader(slotContainer);

    const indentPx = plan.indentSteps * sessionHolder.indentStep;
    const indicatorPosition = plan.indicatorPosition;
    const offsetY =
      indicatorPosition === 'inside'
        ? 0
        : -(resolveFolderRowGap(containerEl, slotContainer, indicatorPosition) / 2);

    const currentIndent = activeContainerEl?.style.getPropertyValue('--drop-indicator-indent');
    const currentOffsetY = activeContainerEl?.style.getPropertyValue('--drop-indicator-offset-y');
    const newIndent = `${indentPx}px`;
    const newOffsetY = `${offsetY}px`;

    if (
      activeContainerEl !== slotContainer ||
      activeIndicatorEl !== slotHeader ||
      activeDropIntent?.position !== plan.dropIntent.position ||
      activeDropIntent?.targetFolderId !== plan.dropIntent.targetFolderId ||
      currentIndent !== newIndent ||
      (indicatorPosition !== 'inside' && currentOffsetY !== newOffsetY)
    ) {
      clearFolderDropIndicator();

      slotContainer.classList.add(`drop-indicator-${indicatorPosition}`);
      slotContainer.style.setProperty('--drop-indicator-indent', newIndent);
      if (indicatorPosition !== 'inside') {
        slotContainer.style.setProperty('--drop-indicator-offset-y', newOffsetY);
      }

      if (slotHeader) {
        slotHeader.classList.add(`drop-indicator-${indicatorPosition}`);
        slotHeader.style.setProperty('--drop-indicator-indent', newIndent);
        if (indicatorPosition !== 'inside') {
          slotHeader.style.setProperty('--drop-indicator-offset-y', newOffsetY);
        }
      }

      activeContainerEl = slotContainer;
      activeIndicatorEl = slotHeader;
      activeDropIntent = plan.dropIntent;
    }
  };

  const cancelPendingDragOver = () => {
    if (dragOverFrameId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(dragOverFrameId);
    }
    dragOverFrameId = null;
    pendingDragOverPoint = null;
  };

  /** 立即處理尚未執行的資料夾座標計算（drop 時需要以最後一個指標位置決定 intent） */
  const flushPendingDragOver = () => {
    const point = pendingDragOverPoint;
    cancelPendingDragOver();
    if (point) {
      updateFolderDropIntentFromPoint(point.draggedFolderId, point.clientX, point.clientY);
    }
  };

  const scheduleDragOverUpdate = (draggedFolderId: string, clientX: number, clientY: number) => {
    pendingDragOverPoint = { draggedFolderId, clientX, clientY };
    if (dragOverFrameId !== null) return;
    if (typeof requestAnimationFrame !== 'function') {
      flushPendingDragOver();
      return;
    }
    dragOverFrameId = requestAnimationFrame(() => {
      dragOverFrameId = null;
      flushPendingDragOver();
    });
  };

  const cancelActivePointerDrag = (event?: Event) => {
    const pointerSensor = manager.registry.sensors.get(BookmarkPointerSensor);
    if (pointerSensor) {
      pointerSensor.cancel(event);
      if (!manager.dragOperation.status.idle && !manager.dragOperation.controller?.signal.aborted) {
        manager.actions.stop({ event, canceled: true });
      }
      return;
    }
    manager.actions.stop({ event, canceled: true });
  };

  let removeEscapeCancelListener: (() => void) | null = null;
  const detachEscapeCancelListener = () => {
    removeEscapeCancelListener?.();
    removeEscapeCancelListener = null;
  };
  const attachEscapeCancelListener = () => {
    detachEscapeCancelListener();
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (manager.dragOperation.status.idle) return;
      e.preventDefault();
      e.stopPropagation();
      cancelActivePointerDrag(e);
    };
    window.addEventListener('keydown', onKeyDown, true);
    removeEscapeCancelListener = () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  };

  const cleanupDragState = () => {
    detachEscapeCancelListener();
    cancelPendingDragOver();
    clearHoverExpandTimer();
    transientIds.value.clear();
    activeDropSession = null;
    activeDragOrigin = null;
    lastDragPoint = undefined;
    clearFolderDropIndicator();

    const searchRoots: Array<{
      querySelectorAll?: typeof document.querySelectorAll;
    }> = [];
    if (options.containerRef?.value) searchRoots.push(options.containerRef.value);
    const container = getContainer();
    if (container && !searchRoots.includes(container)) searchRoots.push(container);
    if (typeof document !== 'undefined' && !searchRoots.includes(document)) {
      searchRoots.push(document);
    }
    for (const r of searchRoots) {
      if (typeof r.querySelectorAll === 'function') {
        r.querySelectorAll<HTMLElement>(
          '.dragging-subtree-origin, .dragging-subtree-descendant',
        ).forEach((el) => {
          el.classList?.remove?.('dragging-subtree-origin', 'dragging-subtree-descendant');
        });
      }
    }

    options.endDrag();
  };

  const clearRegisteredEntities = () => {
    for (const draggable of folderDraggableMap.values()) {
      draggable.destroy();
    }
    folderDraggableMap.clear();
    for (const droppable of wrapperDroppableMap.values()) {
      droppable.destroy();
    }
    wrapperDroppableMap.clear();
    for (const sortable of bookmarkSortableMap.values()) {
      sortable.destroy();
    }
    bookmarkSortableMap.clear();
  };

  const destroy = () => {
    cancelPendingDrops();
    disconnectDropCleanupObserver();
    if (!manager.dragOperation.status.idle) {
      suppressingDestroyStop = true;
      try {
        const feedback = manager.registry.plugins.get(Feedback);
        if (feedback) {
          feedback.dropAnimation = null;
        }
        cancelActivePointerDrag();
      } finally {
        suppressingDestroyStop = false;
      }
    }
    cleanupDragState();
    clearRegisteredEntities();
  };

  const runSortableTransaction = async (
    performIntent?: () => Promise<boolean | void>,
    txOptions: { remount?: boolean } = {},
  ) => {
    if (disposed) return;
    const shouldRemount = txOptions.remount ?? true;
    isReconciling.value = true;
    let intentSucceeded: boolean | void = true;
    try {
      if (shouldRemount) {
        clearRegisteredEntities();
        if (disposed) return;
        options.listRenderKey.value++;
      }
      if (performIntent && isEnabled()) {
        intentSucceeded = await performIntent();
      }
      if (!shouldRemount && intentSucceeded === false && !disposed) {
        clearRegisteredEntities();
        options.listRenderKey.value++;
      }
    } catch {
      if (!shouldRemount && !disposed) {
        clearRegisteredEntities();
        options.listRenderKey.value++;
      }
    } finally {
      await nextTick();
      isReconciling.value = false;
      if (!disposed) {
        await init();
      }
    }
  };

  const updateTrashHoverFromPoint = (point: { x: number; y: number } | undefined) => {
    const trashEl = options.trashZone?.value;
    if (!trashEl || !point) return;
    const over = isPointInsideRect(point, trashEl.getBoundingClientRect());
    options.isOverTrash.value = over;
    trashEl.classList.toggle('drag-hover', over);
  };

  const moveBookmarkIntoWrapper = (
    sourceSortable: Sortable,
    targetGroupId: string,
    wrapperEl: HTMLElement,
  ) => {
    const placeholderEl = sourceSortable.element as HTMLElement | undefined;
    if (!placeholderEl) return;
    const oldGroupId = sourceSortable.group != null ? String(sourceSortable.group) : undefined;
    if (oldGroupId === targetGroupId) return;

    // 僅搬移佔位框進目標容器（含空資料夾或無直屬書籤的父資料夾）
    wrapperEl.appendChild(placeholderEl);

    if (oldGroupId) {
      const remainingOld = Array.from(bookmarkSortableMap.values())
        .filter((s) => s !== sourceSortable && String(s.group) === oldGroupId)
        .sort((a, b) => a.index - b.index);
      remainingOld.forEach((s, idx) => {
        s.index = idx;
      });
    }

    const existingTarget = Array.from(bookmarkSortableMap.values()).filter(
      (s) => s !== sourceSortable && String(s.group) === targetGroupId,
    );
    sourceSortable.group = targetGroupId;
    sourceSortable.index = existingTarget.length;
    void manager.actions.setDropTarget(sourceSortable.id);
  };

  const unsubDragStart = manager.monitor.addEventListener('dragstart', (event) => {
    if (disposed) return;
    const feedback = manager.registry.plugins.get(Feedback);
    if (feedback) {
      feedback.dropAnimation = undefined;
    }

    const source = event.operation.source;
    if (!source) return;
    lastDragPoint = event.operation.position.current
      ? { x: event.operation.position.current.x, y: event.operation.position.current.y }
      : undefined;
    const data = source.data as Record<string, unknown> | undefined;

    if (data?.kind === 'bookmark') {
      const bookmarkId = String(data.bookmarkId ?? '');
      const sourceGroupId = String(data.groupId ?? '');
      activeDragOrigin = {
        kind: 'bookmark',
        bookmarkId,
        sourceGroupId,
        element: source.element as HTMLElement | undefined,
      };
      attachEscapeCancelListener();
      options.beginDrag({ kind: 'bookmark', id: bookmarkId });
      // 拖曳書籤開始後，無直屬書籤的父資料夾會展開 dropBookmarksHere，nextTick 刷新容器幾何
      void nextTick(() => {
        if (disposed || activeDragOrigin?.kind !== 'bookmark') return;
        for (const droppable of wrapperDroppableMap.values()) {
          droppable.refreshShape();
        }
      });
      return;
    }

    if (data?.kind === 'folder') {
      const draggedFolderId = String(data.folderId ?? '');
      const folderEl = source.element as HTMLElement | undefined;
      activeDragOrigin = {
        kind: 'folder',
        folderId: draggedFolderId,
        element: folderEl,
      };
      attachEscapeCancelListener();
      options.beginDrag({ kind: 'folder', id: draggedFolderId });
      clearFolderDropIndicator();
      folderEl?.classList?.add('dragging-subtree-origin');

      // 保持 subtree 視覺回饋：標記被拖曳項自身的所有後代子資料夾 DOM，保留原始 layout footprint
      const subtreeIds = draggedFolderId
        ? getFolderDropSession(draggedFolderId).session.draggedSubtreeIds
        : new Set<string>();
      const container = getContainer();
      if (subtreeIds.size > 1 && container && typeof container.querySelectorAll === 'function') {
        container.querySelectorAll<HTMLElement>('.group-container').forEach((el) => {
          const gid = el.getAttribute('data-group-id');
          if (gid && gid !== draggedFolderId && subtreeIds.has(gid)) {
            el.classList?.add?.('dragging-subtree-descendant');
          }
        });
      }
    }
  });

  const unsubDragOver = manager.monitor.addEventListener('dragover', (event) => {
    if (disposed) return;
    const { source, target } = event.operation;
    if (!source || !target) return;
    if (
      isSortable(source) &&
      (source.data as Record<string, unknown> | undefined)?.kind === 'bookmark' &&
      !isSortable(target) &&
      (target.data as Record<string, unknown> | undefined)?.kind === 'bookmark-wrapper'
    ) {
      const targetGroupId = String((target.data as Record<string, unknown>).groupId ?? '');
      const wrapperEl = target.element as HTMLElement | undefined;
      if (targetGroupId && wrapperEl) {
        moveBookmarkIntoWrapper(source.sortable, targetGroupId, wrapperEl);
      }
    }
  });

  const unsubDragMove = manager.monitor.addEventListener('dragmove', (event) => {
    if (disposed || !activeDragOrigin) return;
    const current = manager.dragOperation.position.current;
    const nextPoint =
      event.to ??
      (event.by && current ? { x: current.x + event.by.x, y: current.y + event.by.y } : current);
    if (nextPoint) {
      lastDragPoint = { x: nextPoint.x, y: nextPoint.y };
    }

    updateTrashHoverFromPoint(nextPoint);

    if (activeDragOrigin.kind === 'folder' && nextPoint) {
      updateFolderDropIntentFromPoint(activeDragOrigin.folderId, nextPoint.x, nextPoint.y);
    }
  });

  const unsubDragEnd = manager.monitor.addEventListener('dragend', (event) => {
    if (disposed || suppressingDestroyStop) return;
    flushPendingDragOver();

    const origin = activeDragOrigin;
    const source = event.operation.source;
    const finalDropIntent = activeDropIntent;
    const droppedOverTrash = options.isOverTrash.value;

    const endPoint = lastDragPoint ?? manager.dragOperation.position.current;
    const containerEl = options.containerRef?.value;
    const containerRect = containerEl?.getBoundingClientRect();
    const hasContainerGeometry =
      containerRect != null &&
      containerRect.right > containerRect.left &&
      containerRect.bottom > containerRect.top;
    const droppedOutsideSidebar =
      !droppedOverTrash &&
      hasContainerGeometry &&
      endPoint != null &&
      !isPointInsideRect(endPoint, containerRect);
    const canceled = Boolean(event.canceled) || droppedOutsideSidebar;

    const feedback = manager.registry.plugins.get(Feedback);
    if (feedback) {
      if (canceled || droppedOverTrash) {
        // 取消或丟入垃圾桶會立即觸發 listRenderKey remount，停用 dropAnimation 避免 status 滯留 dropping 阻擋重綁
        feedback.dropAnimation = null;
      } else if (origin?.kind === 'folder' && finalDropIntent) {
        feedback.dropAnimation = null;
      } else if (origin?.kind === 'bookmark' && isSortable(source)) {
        const targetGroupId = source.group != null ? String(source.group) : origin.sourceGroupId;
        if (targetGroupId !== origin.sourceGroupId) {
          // 跨資料夾移動會由目標資料夾掛載新 BookmarkRow，立即移除 placeholder 避免短暫雙重列
          feedback.dropAnimation = null;
        }
      }
    }

    cleanupDragState();

    // 若本次結束保留了 dropAnimation，在 Feedback 移除 data-dnd-dragging 回到 idle 後補跑一次 init 同步索引
    const draggedEl = source?.element;
    if (
      draggedEl &&
      typeof MutationObserver !== 'undefined' &&
      draggedEl.hasAttribute('data-dnd-dragging')
    ) {
      disconnectDropCleanupObserver();
      dropCleanupObserver = new MutationObserver(() => {
        if (!draggedEl.hasAttribute('data-dnd-dragging')) {
          disconnectDropCleanupObserver();
          if (!disposed && pendingSync) {
            void init();
          }
        }
      });
      dropCleanupObserver.observe(draggedEl, {
        attributes: true,
        attributeFilter: ['data-dnd-dragging'],
      });
    }

    if (!origin) return;

    if (canceled) {
      scheduleDropWork(() => runSortableTransaction(undefined, { remount: true }));
      return;
    }

    if (origin.kind === 'bookmark') {
      const targetGroupId =
        isSortable(source) && source.group != null ? String(source.group) : origin.sourceGroupId;
      const newIndex = isSortable(source) ? source.index : undefined;
      const oldIndex = isSortable(source) ? source.initialIndex : undefined;

      scheduleDropWork(async () => {
        if (droppedOverTrash) {
          if (origin.bookmarkId) {
            await runSortableTransaction(
              () => options.execute({ type: 'delete-bookmark', bookmarkId: origin.bookmarkId }),
              { remount: true },
            );
          } else {
            await runSortableTransaction(undefined, { remount: true });
          }
          return;
        }
        const didMove = targetGroupId !== origin.sourceGroupId || newIndex !== oldIndex;
        if (!didMove) {
          await init();
          return;
        }
        const placements = calculateBookmarkReorderPlacements({
          bookmarks: options.bookmarks.value,
          groups: options.groups.value,
          draggedBookmarkId: origin.bookmarkId,
          sourceGroupId: origin.sourceGroupId,
          targetGroupId,
          newIndex,
        });
        if (placements) {
          const isCrossFolder = targetGroupId !== origin.sourceGroupId;
          await runSortableTransaction(
            () => options.execute({ type: 'reorder-bookmarks', placements }),
            { remount: isCrossFolder },
          );
        } else {
          await runSortableTransaction(undefined, { remount: true });
        }
      });
      return;
    }

    // Folder drop
    const folderId = origin.folderId;
    scheduleDropWork(async () => {
      if (droppedOverTrash) {
        const group = options.groups.value.find((item) => item.id === folderId);
        if (folderId && group) {
          const impact = getFolderDeleteImpact(
            options.groups.value,
            options.bookmarks.value,
            folderId,
          );
          if (isDirectlyDeletableEmptyFolder(impact)) {
            await runSortableTransaction(
              () => options.execute({ type: 'delete-group', groupId: folderId }),
              { remount: true },
            );
          } else {
            const message =
              impact.descendantFolderCount > 0
                ? t('bookmark.dialog.deleteFolderWithSubfoldersConfirm', {
                    name: group.name,
                    subfolderCount: impact.descendantFolderCount,
                    bookmarkCount: impact.affectedBookmarkCount,
                  })
                : t('bookmark.dialog.deleteFolderWithBookmarksConfirm', {
                    name: group.name,
                    bookmarkCount: impact.affectedBookmarkCount,
                  });
            const confirmed = await (window as any).poexdConfirm(
              message,
              t('bookmark.dialog.dragDeleteFolderTitle'),
            );
            if (confirmed) {
              await runSortableTransaction(
                () => options.execute({ type: 'delete-group', groupId: folderId }),
                { remount: true },
              );
            } else {
              await runSortableTransaction(undefined, { remount: true });
            }
          }
        }
        return;
      }

      if (folderId && finalDropIntent) {
        await runSortableTransaction(
          () =>
            options.execute({
              type: 'move-folder',
              folderId,
              dropIntent: finalDropIntent,
            }),
          { remount: true },
        );
      } else {
        await init();
      }
    });
  });

  let pendingSync = false;
  const init = async () => {
    if (disposed || isReconciling.value) return;
    pendingSync = false;
    if (!isEnabled()) {
      destroy();
      return;
    }
    await nextTick();
    if (disposed || isReconciling.value) return;
    if (!isEnabled()) {
      destroy();
      return;
    }
    const container = getContainer();
    if (!container || typeof (container as Element).querySelectorAll !== 'function') {
      destroy();
      return;
    }
    if (
      !manager.dragOperation.status.idle &&
      (!manager.dragOperation.controller || manager.dragOperation.controller.signal.aborted)
    ) {
      await nextTick();
      await nextTick();
      if (disposed || isReconciling.value || !isEnabled()) return;
    }
    if (!manager.dragOperation.status.idle) {
      pendingSync = true;
      return;
    }

    // 1. 同步資料夾 Draggable
    const folderEls = Array.from(
      container.querySelectorAll<HTMLElement>('.group-container[data-group-id]'),
    ).filter((el) => !el.hasAttribute('data-dnd-placeholder'));
    const folderElSet = new Set(folderEls);

    for (const [el, draggable] of folderDraggableMap.entries()) {
      if (!folderElSet.has(el)) {
        draggable.destroy();
        folderDraggableMap.delete(el);
      }
    }

    folderEls.forEach((folderEl) => {
      const folderId = folderEl.getAttribute('data-group-id');
      if (!folderId) return;
      const existing = folderDraggableMap.get(folderEl);
      if (existing) {
        existing.id = folderDragId(folderId);
        existing.data = { kind: 'folder', folderId };
        existing.disabled = false;
      } else {
        const draggable = new Draggable(
          {
            id: folderDragId(folderId),
            type: 'folder',
            element: folderEl,
            data: { kind: 'folder', folderId },
          },
          manager,
        );
        draggable.register();
        folderDraggableMap.set(folderEl, draggable);
      }
    });

    // 2. 同步資料夾書籤清單 Droppable 容器（處理拖入空資料夾與父資料夾展開區）
    const wrapperEls = Array.from(
      container.querySelectorAll<HTMLElement>('.bookmark-list-wrapper[data-group-id]'),
    ).filter((el) => !el.closest('[data-dnd-placeholder]'));
    const wrapperElSet = new Set(wrapperEls);

    for (const [el, droppable] of wrapperDroppableMap.entries()) {
      if (!wrapperElSet.has(el)) {
        droppable.destroy();
        wrapperDroppableMap.delete(el);
      }
    }

    wrapperEls.forEach((wrapperEl) => {
      const groupId = wrapperEl.getAttribute('data-group-id');
      if (!groupId) return;
      const existing = wrapperDroppableMap.get(wrapperEl);
      if (existing) {
        existing.id = wrapperDropId(groupId);
        existing.data = { kind: 'bookmark-wrapper', groupId };
        existing.disabled = false;
      } else {
        const droppable = new Droppable(
          {
            id: wrapperDropId(groupId),
            accept: 'bookmark',
            collisionPriority: WRAPPER_COLLISION_PRIORITY_LOW,
            element: wrapperEl,
            data: { kind: 'bookmark-wrapper', groupId },
          },
          manager,
        );
        droppable.register();
        wrapperDroppableMap.set(wrapperEl, droppable);
      }
    });

    // 3. 同步各資料夾內的書籤 Sortable
    const activeBookmarkEls = new Set<HTMLElement>();
    wrapperEls.forEach((wrapperEl) => {
      const groupId = wrapperEl.getAttribute('data-group-id');
      if (!groupId) return;
      const rowEls = Array.from(wrapperEl.children).filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement &&
          !child.hasAttribute('data-dnd-placeholder') &&
          child.classList.contains('bookmark-row-item') &&
          Boolean(child.getAttribute('data-id')),
      );
      rowEls.forEach((rowEl, index) => {
        const bookmarkId = rowEl.getAttribute('data-id');
        if (!bookmarkId) return;
        activeBookmarkEls.add(rowEl);
        const existing = bookmarkSortableMap.get(rowEl);
        if (existing) {
          existing.id = bookmarkDragId(bookmarkId);
          existing.group = groupId;
          existing.index = index;
          existing.data = { kind: 'bookmark', bookmarkId, groupId };
          existing.disabled = false;
        } else {
          const sortable = new Sortable(
            {
              id: bookmarkDragId(bookmarkId),
              type: 'bookmark',
              accept: 'bookmark',
              group: groupId,
              index,
              element: rowEl,
              transition: BOOKMARK_SORTABLE_TRANSITION,
              data: { kind: 'bookmark', bookmarkId, groupId },
            },
            manager,
          );
          sortable.register();
          bookmarkSortableMap.set(rowEl, sortable);
        }
      });
    });

    for (const [el, sortable] of bookmarkSortableMap.entries()) {
      if (!activeBookmarkEls.has(el)) {
        sortable.destroy();
        bookmarkSortableMap.delete(el);
      }
    }
  };

  const stopDragEnabledWatch = options.isDragEnabled
    ? watch(options.isDragEnabled, (enabled) => {
        if (!enabled) {
          destroy();
        }
      })
    : undefined;

  let stopSyncWatch: (() => void) | undefined;
  let stopDraggingWatch: (() => void) | undefined;

  if (options.syncSource) {
    const loadingRef = options.isLoading ?? ref(false);
    stopSyncWatch = watch(
      [options.syncSource, loadingRef],
      ([, loading]) => {
        if (loading) return;
        if (options.isDragging.value) {
          pendingSync = true;
          return;
        }
        pendingSync = false;
        void init();
      },
      { flush: 'post' },
    );
    stopDraggingWatch = watch(
      options.isDragging,
      (dragging) => {
        if (!dragging && pendingSync && !loadingRef.value) {
          pendingSync = false;
          void init();
        }
      },
      { flush: 'post' },
    );
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopDragEnabledWatch?.();
    stopSyncWatch?.();
    stopDraggingWatch?.();
    destroy();
    unsubDragStart();
    unsubDragOver();
    unsubDragMove();
    unsubDragEnd();
    manager.destroy();
  };

  if (getCurrentScope()) {
    onScopeDispose(dispose);
  }

  return {
    init,
    destroy,
    dispose,
    isReconciling,
    transientExpandedFolderIds: transientIds,
    manager,
  };
}
