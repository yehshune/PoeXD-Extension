// @vitest-environment happy-dom
import { ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFolderDropIndicator } from '@/components/sidebar/composables/bookmark-folder-drop-indicator';
import { createHoverExpand } from '@/components/sidebar/composables/bookmark-hover-expand';

function makeCard(id: string, top: number, options: { placeholder?: boolean } = {}) {
  const card = document.createElement('div');
  card.className = 'group-container';
  card.setAttribute('data-group-id', id);
  card.setAttribute('data-depth', '0');
  if (options.placeholder) card.setAttribute('data-dnd-placeholder', '');
  const header = document.createElement('div');
  header.className = 'group-header-row';
  card.appendChild(header);
  const rect = { top, bottom: top + 40, left: 0, right: 200, width: 200, height: 40 } as DOMRect;
  card.getBoundingClientRect = () => rect;
  header.getBoundingClientRect = () => rect;
  return card;
}

describe('createFolderDropIndicator', () => {
  let container: HTMLElement;
  let cards: Record<string, HTMLElement>;

  beforeEach(() => {
    document.body.innerHTML = '';
    container = document.createElement('div');
    container.style.setProperty('--pxd-row-gap', '8px');
    // a、被拖曳的 x（佔位）、b 依序排列，彼此間隔 8px
    cards = {
      a: makeCard('a', 0),
      x: makeCard('x', 48, { placeholder: true }),
      b: makeCard('b', 96),
    };
    container.append(cards.a, cards.x, cards.b);
    document.body.appendChild(container);
  });

  const createIndicator = () => {
    const transientIds = ref(new Set<string>());
    return createFolderDropIndicator({
      groups: ref([
        { id: 'a', name: 'A', order: 0 },
        { id: 'x', name: 'X', order: 1 },
        { id: 'b', name: 'B', order: 2 },
      ]),
      isOverTrash: ref(false),
      collapsedGroupIds: ref(new Set<string>()),
      transientIds,
      hoverExpand: createHoverExpand({ transientIds }),
      resolveContainer: () => container,
      // 指標落在佔位或間隙上時，命中測試回傳的是外層容器
      elementFromPoint: () => container,
      indentationWidth: 20,
    });
  };

  it('shows no insertion line while the pointer is over the dragged folder placeholder', () => {
    const indicator = createIndicator();

    indicator.update('x', 100, 70);

    expect(indicator.intent).toBeNull();
    for (const card of Object.values(cards)) {
      expect(card.className).not.toMatch(/drop-indicator/);
    }
  });

  it('still resolves the real gap next to the placeholder to the adjacent card', () => {
    const indicator = createIndicator();

    // b 上方 92px：佔位底部 88 與 b 頂部 96 之間
    indicator.update('x', 100, 92);

    // 間隙的下半部歸給下方的 b：插入線畫在 b 上緣，就在指標旁
    expect(indicator.intent).toEqual({ targetFolderId: 'b', position: 'before' });
    expect(cards.b.classList.contains('drop-indicator-before')).toBe(true);
  });

  it('ignores the floating dragged source that stays in its DOM slot but paints beside the pointer', () => {
    // 實機：浮動來源（data-dnd-dragging）仍排在原 DOM 位置（a 之後），卻畫在指標右下方。
    // 算進卡片清單時，a 底部到浮動來源頂部整段被當成間隙，插入線跑到 a 後方。
    const chip = makeCard('x', 0);
    chip.removeAttribute('data-dnd-placeholder');
    chip.setAttribute('data-dnd-dragging', '');
    const nested = makeCard('x-child', 0);
    chip.appendChild(nested);
    // 浮動來源畫在指標右下（x+14、y+10），寬度被限制
    const chipRect = {
      top: 151,
      bottom: 191,
      left: 114,
      right: 314,
      width: 200,
      height: 40,
    } as DOMRect;
    chip.getBoundingClientRect = () => chipRect;
    (chip.firstElementChild as HTMLElement).getBoundingClientRect = () => chipRect;
    cards.c = makeCard('c', 144);
    cards.a.after(chip);
    container.append(cards.c);
    const transientIds = ref(new Set<string>());
    const indicator = createFolderDropIndicator({
      groups: ref([
        { id: 'a', name: 'A', order: 0 },
        { id: 'x', name: 'X', order: 1 },
        { id: 'x-child', name: 'XC', order: 0, parentId: 'x' },
        { id: 'b', name: 'B', order: 2 },
        { id: 'c', name: 'C', order: 3 },
      ]),
      isOverTrash: ref(false),
      collapsedGroupIds: ref(new Set<string>()),
      transientIds,
      hoverExpand: createHoverExpand({ transientIds }),
      resolveContainer: () => container,
      elementFromPoint: () => container,
      indentationWidth: 20,
    });

    // b（96–136）與 c（144–184）之間的間隙下半部
    indicator.update('x', 100, 141);
    expect(indicator.intent).toEqual({ targetFolderId: 'c', position: 'before' });

    // 同一間隙上半部：仍只在 b、c 之間（b 之後）
    indicator.update('x', 100, 137);
    expect(indicator.intent).toEqual({ targetFolderId: 'b', position: 'after' });
    expect(cards.a.className).not.toMatch(/drop-indicator/);
  });

  it('re-plans from the last pointer position when the list scrolls under a still pointer', async () => {
    let hit: Element = cards.b;
    const hitIndicator = createFolderDropIndicator({
      groups: ref([
        { id: 'a', name: 'A', order: 0 },
        { id: 'x', name: 'X', order: 1 },
        { id: 'b', name: 'B', order: 2 },
      ]),
      isOverTrash: ref(false),
      collapsedGroupIds: ref(new Set<string>()),
      transientIds: ref(new Set<string>()),
      hoverExpand: createHoverExpand({ transientIds: ref(new Set<string>()) }),
      resolveContainer: () => container,
      elementFromPoint: () => hit,
      indentationWidth: 20,
    });

    hitIndicator.update('x', 100, 116);
    expect(hitIndicator.intent).toEqual({ targetFolderId: 'b', position: 'inside' });

    const stop = hitIndicator.followScroll(container, 'x', () => ({ x: 100, y: 116 }));
    // 清單往上捲：指標不動，下方改由 a 位於指標處
    const shifted = {
      top: 100,
      bottom: 140,
      left: 0,
      right: 200,
      width: 200,
      height: 40,
    } as DOMRect;
    cards.a.getBoundingClientRect = () => shifted;
    (cards.a.firstElementChild as HTMLElement).getBoundingClientRect = () => shifted;
    hit = cards.a;
    container.dispatchEvent(new Event('scroll'));

    await vi.waitFor(() =>
      expect(hitIndicator.intent).toEqual({ targetFolderId: 'a', position: 'inside' }),
    );

    stop();
    hit = cards.b;
    container.dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(hitIndicator.intent).toEqual({ targetFolderId: 'a', position: 'inside' });
  });
});
