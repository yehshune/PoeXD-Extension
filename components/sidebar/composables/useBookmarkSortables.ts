import { getCurrentScope, nextTick, onScopeDispose, ref, toRaw, watch, type Ref } from 'vue';
import Sortable from 'sortablejs';
import type { Bookmark, BookmarkGroup } from '../bookmark-types';
import type { BookmarkMutationIntent } from '../bookmark-model';
import { scheduleAfterSortableDrop } from './useDragTrash';
import { createSidebarDragScrollOptions } from './useSortableTrashList';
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

export interface BookmarkSortableOptions {
  bookmarks: Readonly<Ref<readonly Bookmark[]>>;
  groups: Readonly<Ref<readonly BookmarkGroup[]>>;
  listRenderKey: Ref<number>;
  isDragging: Readonly<Ref<boolean>>;
  isOverTrash: Readonly<Ref<boolean>>;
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
  /** Workspace 樹狀態簽章；變動時自動同步 Sortable，拖曳中延後到拖曳結束。 */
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

/**
 * 原生 HTML5 拖曳被取消（Esc，或在不接受 drop 的位置放開）時瀏覽器只觸發 dragend、不會有 drop；
 * Sortable 兩者都會呼叫 onEnd，因此以 originalEvent.type 判斷這次拖曳是否應套用。
 * fallback 模式（mouseup / pointerup / touchend）與未帶 originalEvent 的呼叫視為完成。
 */
export function isCancelledNativeDrag(event: unknown): boolean {
  // Sortable 執行期會在 SortableEvent 上帶 originalEvent，但型別定義沒有宣告
  if (!event || typeof event !== 'object') return false;
  const originalEvent = (event as { originalEvent?: unknown }).originalEvent;
  if (!originalEvent || typeof originalEvent !== 'object') return false;
  return (originalEvent as { type?: unknown }).type === 'dragend';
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

export function useBookmarkSortables(options: BookmarkSortableOptions) {
  let folderSortables: Sortable[] = [];
  let boundFolderRoot: HTMLElement | null = null;
  const bookmarkSortableMap = new Map<HTMLElement, Sortable>();
  let lastFolderStructureKey = '';
  const isReconciling = ref(false);
  let activeDropIntent: FolderDropIntent | null = null;
  let activeIndicatorEl: HTMLElement | null = null;
  let activeContainerEl: HTMLElement | null = null;
  let cleanupPointerListeners: (() => void) | undefined;
  let hoverExpandTimer: ReturnType<typeof setTimeout> | null = null;
  let hoverExpandTargetId: string | null = null;
  let pendingDragOverPoint: {
    draggedFolderId: string;
    clientX: number;
    clientY: number;
  } | null = null;
  let dragOverFrameId: number | null = null;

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

    // Transient auto-expand: 僅影響本次 drag，不寫 storage，不重置 Sortable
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
        `.group-container[data-group-id="${plan.slotFolderId}"]`,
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

  /** 立即處理尚未執行的 dragover（drop 時需要以最後一個指標位置決定 intent） */
  const flushPendingDragOver = () => {
    const point = pendingDragOverPoint;
    cancelPendingDragOver();
    if (point) {
      updateFolderDropIntentFromPoint(point.draggedFolderId, point.clientX, point.clientY);
    }
  };

  /**
   * 原生 dragover 不像 pointermove 會被瀏覽器合併到每個 frame，高回報率滑鼠下每秒可觸發上千次；
   * 這裡合併成每個 animation frame 最多計算一次。
   */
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

  const cleanupDragState = () => {
    cleanupPointerListeners?.();
    cleanupDropAcceptance?.();
    cancelPendingDragOver();
    clearHoverExpandTimer();
    transientIds.value.clear();
    activeDropSession = null;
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

    bookmarkSortableMap.forEach((sb) =>
      sb.option('group', {
        name: 'bookmarks-shared-pool',
        pull: true,
        put: true,
      }),
    );
  };

  const destroy = () => {
    cancelPendingDrops();
    cleanupDragState();
    folderSortables.forEach((sortable) => sortable.destroy());
    folderSortables = [];
    boundFolderRoot = null;
    bookmarkSortableMap.forEach((sortable) => sortable.destroy());
    bookmarkSortableMap.clear();
  };

  const dispose = () => {
    disposed = true;
    destroy();
  };

  if (getCurrentScope()) {
    onScopeDispose(dispose);
  }

  if (options.isDragEnabled) {
    watch(options.isDragEnabled, (enabled) => {
      if (!enabled) {
        destroy();
      }
    });
  }

  let cleanupDropAcceptance: (() => void) | undefined;

  /**
   * 讓整個 sidebar 清單範圍都接受 drop（Sortable 預設只在 list 元素上 preventDefault），
   * 這樣在卡片間隙或清單邊緣放開也會產生 drop 事件；只有 Esc 或拖到 sidebar 外放開才會是 dragend 取消。
   */
  const installDropAcceptance = () => {
    cleanupDropAcceptance?.();
    if (typeof window === 'undefined') return;
    const handleDragOver = (e: DragEvent) => {
      const containerEl = options.containerRef?.value;
      if (containerEl) {
        const rect = containerEl.getBoundingClientRect();
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        ) {
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    };
    window.addEventListener('dragover', handleDragOver);
    cleanupDropAcceptance = () => {
      window.removeEventListener('dragover', handleDragOver);
      cleanupDropAcceptance = undefined;
    };
  };

  const startDrag = (entity?: BookmarkDragEntity) => {
    options.beginDrag(entity);
    installDropAcceptance();
  };

  const runSortableTransaction = async (performIntent?: () => Promise<boolean | void>) => {
    if (disposed) return;
    isReconciling.value = true;
    try {
      destroy();
      if (disposed) return;
      options.listRenderKey.value++;
      if (performIntent && isEnabled()) {
        await performIntent();
      }
    } catch {
      // Transaction error handled to guarantee clean DOM recovery
    } finally {
      await nextTick();
      isReconciling.value = false;
      if (!disposed) {
        await init();
      }
    }
  };

  const createBookmarkSortableOptions = (accordion: HTMLElement | null): Sortable.Options => ({
    group: { name: 'bookmarks-shared-pool', pull: true, put: true },
    animation: 200,
    draggable: '.bookmark-row-item',
    ghostClass: 'sortable-ghost',
    filter: 'input',
    preventOnFilter: false,
    ...createSidebarDragScrollOptions(accordion),
    onStart: (event) => {
      const bookmarkId = event?.item?.getAttribute?.('data-id') ?? '';
      startDrag({ kind: 'bookmark', id: bookmarkId });
    },
    onEnd: (event) => {
      if (isCancelledNativeDrag(event)) {
        // 取消：不套用任何 mutation，只重繪讓 Sortable 已搬動的 DOM 回到 canonical 狀態
        cleanupDragState();
        scheduleDropWork(() => runSortableTransaction());
        return;
      }
      const droppedOverTrash = options.isOverTrash.value;
      const bookmarkId = event.item.getAttribute('data-id');
      const targetWrapper =
        (event.to as HTMLElement)?.closest?.('.bookmark-list-wrapper') ?? (event.to as HTMLElement);
      const sourceWrapper =
        (event.from as HTMLElement)?.closest?.('.bookmark-list-wrapper') ??
        (event.from as HTMLElement);
      const targetGroupId = targetWrapper?.getAttribute?.('data-group-id') ?? undefined;
      const sourceGroupId = sourceWrapper?.getAttribute?.('data-group-id') ?? undefined;
      const newIndex =
        typeof event.newDraggableIndex === 'number'
          ? event.newDraggableIndex
          : typeof event.newIndex === 'number'
            ? event.newIndex
            : undefined;

      cleanupDragState();

      scheduleDropWork(async () => {
        if (droppedOverTrash) {
          if (bookmarkId) {
            await runSortableTransaction(() =>
              options.execute({ type: 'delete-bookmark', bookmarkId }),
            );
          } else {
            await runSortableTransaction();
          }
        } else {
          if (bookmarkId) {
            const placements = calculateBookmarkReorderPlacements({
              bookmarks: options.bookmarks.value,
              groups: options.groups.value,
              draggedBookmarkId: bookmarkId,
              sourceGroupId,
              targetGroupId,
              newIndex,
            });
            if (placements) {
              await runSortableTransaction(() =>
                options.execute({ type: 'reorder-bookmarks', placements }),
              );
            } else {
              await runSortableTransaction();
            }
          } else {
            await runSortableTransaction();
          }
        }
      });
    },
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
    if (!container) {
      destroy();
      return;
    }
    const currentFolderStructureKey = options.groups.value
      .map((g) => `${g.id}:${g.parentId ?? ''}:${g.order}`)
      .join(',');
    const isStructureChanged =
      lastFolderStructureKey !== '' && lastFolderStructureKey !== currentFolderStructureKey;
    lastFolderStructureKey = currentFolderStructureKey;

    if (options.isDragging.value || isStructureChanged) {
      destroy();
    }
    const accordion = container.querySelector('.bookmark-accordion-list') as HTMLElement | null;
    const rootEl = container as HTMLElement | null;
    const isSelfFolderContainer =
      typeof (rootEl as any)?.matches === 'function' &&
      Boolean((rootEl as any).matches('.bookmark-sortable-root, .bookmark-accordion-list'));
    const folderRoot =
      (rootEl?.querySelector?.('.bookmark-sortable-root') as HTMLElement | null) ??
      (isSelfFolderContainer ? rootEl : null) ??
      accordion;

    if (options.groups.value.length > 0 && folderRoot) {
      if (boundFolderRoot !== folderRoot || folderSortables.length === 0) {
        folderSortables.forEach((sortable) => sortable.destroy());
        folderSortables = [];
        boundFolderRoot = folderRoot;
        const sortable = Sortable.create(folderRoot, {
          group: 'folders-root-list',
          sort: false,
          onMove: () => false,
          animation: 0,
          handle: '.folder-drag-handle',
          draggable: '.group-container',
          ghostClass: 'sortable-ghost',
          filter: 'input',
          preventOnFilter: false,
          ...createSidebarDragScrollOptions(accordion),
          onStart: (event) => {
            const draggedFolderId = event?.item?.getAttribute?.('data-group-id') ?? '';
            startDrag({ kind: 'folder', id: draggedFolderId });
            clearFolderDropIndicator();
            event?.item?.classList?.add('dragging-subtree-origin');

            // 保持 subtree 視覺回饋：標記被拖曳項自身的所有後代子資料夾 DOM，保留原始 layout footprint
            const subtreeIds = draggedFolderId
              ? getFolderDropSession(draggedFolderId).session.draggedSubtreeIds
              : new Set<string>();

            if (subtreeIds.size > 1 && typeof folderRoot?.querySelectorAll === 'function') {
              folderRoot.querySelectorAll<HTMLElement>('.group-container').forEach((el) => {
                const gid = el.getAttribute('data-group-id');
                if (gid && gid !== draggedFolderId && subtreeIds.has(gid)) {
                  el.classList?.add?.('dragging-subtree-descendant');
                }
              });
            }

            bookmarkSortableMap.forEach((sb) =>
              sb.option('group', {
                name: 'bookmarks-shared-pool',
                pull: true,
                put: false,
              }),
            );

            const handlePointerMove = (e: MouseEvent) => {
              // pointermove 已由瀏覽器按 frame 合併；同步處理並丟棄較舊的 dragover 座標
              cancelPendingDragOver();
              updateFolderDropIntentFromPoint(draggedFolderId, e.clientX, e.clientY);
            };
            const handleDragOver = (e: DragEvent) => {
              scheduleDragOverUpdate(draggedFolderId, e.clientX, e.clientY);
            };
            if (typeof window !== 'undefined') {
              window.addEventListener('pointermove', handlePointerMove, {
                passive: true,
              });
              window.addEventListener('dragover', handleDragOver, {
                passive: true,
              });
            }

            cleanupPointerListeners = () => {
              if (typeof window !== 'undefined') {
                window.removeEventListener('pointermove', handlePointerMove);
                window.removeEventListener('dragover', handleDragOver);
              }
              cleanupPointerListeners = undefined;
            };
          },
          onEnd: (event) => {
            if (isCancelledNativeDrag(event)) {
              // 取消：即使拖曳中曾有插入線也不移動、不刪除
              cleanupDragState();
              scheduleDropWork(() => runSortableTransaction());
              return;
            }
            flushPendingDragOver();
            const finalDropIntent = activeDropIntent;
            const droppedOverTrash = options.isOverTrash.value;
            const folderId = event?.item?.getAttribute?.('data-group-id');

            cleanupDragState();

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
                    await runSortableTransaction(() =>
                      options.execute({
                        type: 'delete-group',
                        groupId: folderId,
                      }),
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
                      await runSortableTransaction(() =>
                        options.execute({
                          type: 'delete-group',
                          groupId: folderId,
                        }),
                      );
                    } else {
                      await runSortableTransaction();
                    }
                  }
                } else {
                  await runSortableTransaction();
                }
              } else {
                if (folderId && finalDropIntent) {
                  await runSortableTransaction(() =>
                    options.execute({
                      type: 'move-folder',
                      folderId,
                      dropIntent: finalDropIntent,
                    }),
                  );
                } else {
                  await runSortableTransaction();
                }
              }
            });
          },
        });
        folderSortables.push(sortable);
      }
    } else {
      folderSortables.forEach((sortable) => sortable.destroy());
      folderSortables = [];
      boundFolderRoot = null;
    }

    const currentWrappers = Array.from(
      container.querySelectorAll<HTMLElement>('.bookmark-list-wrapper'),
    );
    const currentWrapperSet = new Set(currentWrappers);

    // 局部化銷毀：僅銷毀已從 DOM 移除或折疊的 wrapper
    for (const [el, sortable] of bookmarkSortableMap.entries()) {
      if (!currentWrapperSet.has(el)) {
        sortable.destroy();
        bookmarkSortableMap.delete(el);
      }
    }

    // 局部化掛載：僅為新增展開的 wrapper 建立 Sortable 實例
    const bookmarkOptions = createBookmarkSortableOptions(accordion);
    currentWrappers.forEach((wrapper) => {
      if (!bookmarkSortableMap.has(wrapper)) {
        const sortable = Sortable.create(wrapper, bookmarkOptions);
        bookmarkSortableMap.set(wrapper, sortable);
      }
    });
  };

  if (options.syncSource) {
    const loadingRef = options.isLoading ?? ref(false);
    watch(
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
    watch(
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

  return {
    init,
    destroy,
    dispose,
    isReconciling,
    transientExpandedFolderIds: transientIds,
  };
}
