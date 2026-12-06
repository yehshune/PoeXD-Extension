import { Draggable, Droppable, type DragDropManager } from '@dnd-kit/dom';
import { Sortable } from '@dnd-kit/dom/sortable';
import { SIDEBAR_SORTABLE_TRANSITION } from './dnd-kit-shared';
import { createDropTargetWindow } from './drop-target-window';

export const bookmarkDragId = (bookmarkId: string) => `bm:${bookmarkId}`;
export const wrapperDropId = (groupId: string) => `wrapper:${groupId}`;
export const folderDragId = (folderId: string) => `folder:${folderId}`;

const WRAPPER_COLLISION_PRIORITY_LOW = 1;

export interface BookmarkDragRegistryOptions {
  manager: DragDropManager;
  resolveScrollRoot: () => Element | null;
  /** 拖曳來源本身必須保持可放置，否則 dnd-kit 的排序索引會失準 */
  isDragSource: (element: Element) => boolean;
}

export interface BookmarkDragRegistry {
  /** 依 DOM 完整同步資料夾、書籤清單容器與書籤列（僅在沒有拖曳進行時呼叫） */
  sync: (container: ParentNode) => void;
  /**
   * 拖曳中只註冊新出現的書籤清單容器與書籤列（例如懸停暫時展開的資料夾），
   * 不更動既有實體的索引，避免干擾 dnd-kit 的樂觀排序。
   */
  registerNewDropTargets: (container: ParentNode) => void;
  /** 目前註冊的書籤 Sortable（跨資料夾搬移佔位列時重新編排索引用） */
  sortables: () => IterableIterator<Sortable>;
  /** 拖曳中的佔位位置動畫只處理捲動視窗附近的元素 */
  isNear: (element: Element) => boolean;
  observe: (element: Element) => void;
  clear: () => void;
  dispose: () => void;
}

function listWrapperEls(container: ParentNode): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('.bookmark-list-wrapper[data-group-id]'),
  ).filter((el) => !el.closest('[data-dnd-placeholder]'));
}

function listRowEls(wrapperEl: HTMLElement): HTMLElement[] {
  return Array.from(wrapperEl.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement &&
      !child.hasAttribute('data-dnd-placeholder') &&
      child.classList.contains('bookmark-row-item') &&
      Boolean(child.getAttribute('data-id')),
  );
}

/** 書籤樹的 dnd-kit 實體（資料夾 Draggable、清單容器 Droppable、書籤 Sortable）註冊表。 */
export function createBookmarkDragRegistry(
  options: BookmarkDragRegistryOptions,
): BookmarkDragRegistry {
  const { manager } = options;
  const folderDraggableMap = new Map<HTMLElement, Draggable>();
  const wrapperDroppableMap = new Map<HTMLElement, Droppable>();
  const bookmarkSortableMap = new Map<HTMLElement, Sortable>();

  // 只讓捲動視窗附近的書籤列與資料夾容器參與碰撞偵測（拖曳那一半保持啟用，索引計算不受影響）
  const isDropDisabled = (element: Element) =>
    !dropWindow.isNear(element) && !options.isDragSource(element);
  const sortableDisabledState = (element: Element) => ({
    draggable: false,
    droppable: isDropDisabled(element),
  });
  const dropWindow = createDropTargetWindow({
    resolveRoot: options.resolveScrollRoot,
    onChange: (element) => {
      const sortable = bookmarkSortableMap.get(element as HTMLElement);
      if (sortable) sortable.disabled = sortableDisabledState(element);
      const droppable = wrapperDroppableMap.get(element as HTMLElement);
      if (droppable) droppable.disabled = isDropDisabled(element);
    },
  });

  const createWrapperDroppable = (wrapperEl: HTMLElement, groupId: string) => {
    const droppable = new Droppable(
      {
        id: wrapperDropId(groupId),
        accept: 'bookmark',
        collisionPriority: WRAPPER_COLLISION_PRIORITY_LOW,
        element: wrapperEl,
        data: { kind: 'bookmark-wrapper', groupId },
        disabled: isDropDisabled(wrapperEl),
      },
      manager,
    );
    droppable.register();
    wrapperDroppableMap.set(wrapperEl, droppable);
    dropWindow.observe(wrapperEl);
  };

  const createBookmarkSortable = (
    rowEl: HTMLElement,
    bookmarkId: string,
    groupId: string,
    index: number,
  ) => {
    const sortable = new Sortable(
      {
        id: bookmarkDragId(bookmarkId),
        type: 'bookmark',
        accept: 'bookmark',
        group: groupId,
        index,
        element: rowEl,
        transition: SIDEBAR_SORTABLE_TRANSITION,
        data: { kind: 'bookmark', bookmarkId, groupId },
        disabled: sortableDisabledState(rowEl),
      },
      manager,
    );
    sortable.register();
    bookmarkSortableMap.set(rowEl, sortable);
    dropWindow.observe(rowEl);
  };

  const syncFolders = (container: ParentNode) => {
    const folderEls = Array.from(
      container.querySelectorAll<HTMLElement>('.group-container[data-group-id]'),
    ).filter((el) => !el.hasAttribute('data-dnd-placeholder'));
    const folderElSet = new Set(folderEls);

    for (const [el, draggable] of folderDraggableMap.entries()) {
      if (!folderElSet.has(el)) {
        dropWindow.unobserve(el);
        draggable.destroy();
        folderDraggableMap.delete(el);
      }
    }

    for (const folderEl of folderEls) {
      const folderId = folderEl.getAttribute('data-group-id');
      if (!folderId) continue;
      const existing = folderDraggableMap.get(folderEl);
      if (existing) {
        existing.id = folderDragId(folderId);
        existing.data = { kind: 'folder', folderId };
        existing.disabled = false;
        continue;
      }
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
      // 資料夾卡片只用於判斷是否在捲動視窗附近（佔位位置動畫），不參與碰撞偵測
      dropWindow.observe(folderEl);
    }
  };

  const sync = (container: ParentNode) => {
    syncFolders(container);

    const wrapperEls = listWrapperEls(container);
    const wrapperElSet = new Set(wrapperEls);
    for (const [el, droppable] of wrapperDroppableMap.entries()) {
      if (!wrapperElSet.has(el)) {
        dropWindow.unobserve(el);
        droppable.destroy();
        wrapperDroppableMap.delete(el);
      }
    }

    const activeBookmarkEls = new Set<HTMLElement>();
    for (const wrapperEl of wrapperEls) {
      const groupId = wrapperEl.getAttribute('data-group-id');
      if (!groupId) continue;
      const existingWrapper = wrapperDroppableMap.get(wrapperEl);
      if (existingWrapper) {
        existingWrapper.id = wrapperDropId(groupId);
        existingWrapper.data = { kind: 'bookmark-wrapper', groupId };
        existingWrapper.disabled = isDropDisabled(wrapperEl);
      } else {
        createWrapperDroppable(wrapperEl, groupId);
      }

      listRowEls(wrapperEl).forEach((rowEl, index) => {
        const bookmarkId = rowEl.getAttribute('data-id');
        if (!bookmarkId) return;
        activeBookmarkEls.add(rowEl);
        const existing = bookmarkSortableMap.get(rowEl);
        if (existing) {
          existing.id = bookmarkDragId(bookmarkId);
          existing.group = groupId;
          existing.index = index;
          existing.data = { kind: 'bookmark', bookmarkId, groupId };
          existing.disabled = sortableDisabledState(rowEl);
        } else {
          createBookmarkSortable(rowEl, bookmarkId, groupId, index);
        }
      });
    }

    for (const [el, sortable] of bookmarkSortableMap.entries()) {
      if (!activeBookmarkEls.has(el)) {
        dropWindow.unobserve(el);
        sortable.destroy();
        bookmarkSortableMap.delete(el);
      }
    }
  };

  const registerNewDropTargets = (container: ParentNode) => {
    for (const wrapperEl of listWrapperEls(container)) {
      const groupId = wrapperEl.getAttribute('data-group-id');
      if (!groupId || wrapperDroppableMap.has(wrapperEl)) continue;
      createWrapperDroppable(wrapperEl, groupId);
      listRowEls(wrapperEl).forEach((rowEl, index) => {
        const bookmarkId = rowEl.getAttribute('data-id');
        if (!bookmarkId || bookmarkSortableMap.has(rowEl)) return;
        createBookmarkSortable(rowEl, bookmarkId, groupId, index);
      });
    }
  };

  const clear = () => {
    for (const [el, draggable] of folderDraggableMap.entries()) {
      dropWindow.unobserve(el);
      draggable.destroy();
    }
    folderDraggableMap.clear();
    for (const [el, droppable] of wrapperDroppableMap.entries()) {
      dropWindow.unobserve(el);
      droppable.destroy();
    }
    wrapperDroppableMap.clear();
    for (const [el, sortable] of bookmarkSortableMap.entries()) {
      dropWindow.unobserve(el);
      sortable.destroy();
    }
    bookmarkSortableMap.clear();
  };

  return {
    sync,
    registerNewDropTargets,
    sortables: () => bookmarkSortableMap.values(),
    isNear: (element) => dropWindow.isNear(element),
    observe: (element) => dropWindow.observe(element),
    clear,
    dispose: () => {
      clear();
      dropWindow.disconnect();
    },
  };
}
