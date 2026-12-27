// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  keepTargetGroupInView,
  markTargetGroup,
  resolveAffixPanelPlacement,
  returnFocusToTargetGroup,
  type AffixPanelPlacementInput,
} from '@/entrypoints/content/logic/affix-panel-layout';

const rect = (left: number, top: number, width: number, height = 700) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

const place = (overrides: Partial<AffixPanelPlacementInput>) =>
  resolveAffixPanelPlacement({
    viewportWidth: 1256,
    scale: 1,
    itemPane: rect(5, 150, 616),
    statPane: rect(621, 150, 616, 140),
    sidebar: null,
    maximized: false,
    currentSide: null,
    ...overrides,
  });

/** 官方單欄左右兩半：內容最寬 1520px 並置中 */
const official = (viewportWidth: number, overrides: Partial<AffixPanelPlacementInput> = {}) => {
  const half = Math.min(viewportWidth, 1520) / 2;
  const center = viewportWidth / 2;
  return place({
    viewportWidth,
    itemPane: rect(center - half, 150, half),
    statPane: rect(center, 150, half, 140),
    ...overrides,
  });
};

/** 官方上下排列：詞綴條件在物品條件下方 */
const stacked = (width: number, left = 5) => ({
  itemPane: rect(left, 150, width),
  statPane: rect(left, 850, width, 140),
});

describe('詞綴選擇器面板的位置', () => {
  it('官方左右兩半時蓋住物品條件那一半，不推頁', () => {
    expect(place({})).toMatchObject({ mode: 'cover', side: 'left', left: 0, width: 621 });
  });

  it('頁面左邊有留白時往左延伸，最寬到上限，右緣維持對齊物品條件', () => {
    // 沒有留白：就是物品條件的寬度
    expect(official(1520)).toMatchObject({ side: 'left', left: 0, width: 760 });
    // 留白不夠延伸到上限：用完為止
    expect(official(1920)).toMatchObject({ side: 'left', left: 0, width: 960 });
    // 留白足夠：停在上限，上限跟著介面縮放
    expect(official(2560)).toMatchObject({ side: 'left', left: 260, width: 1020 });
    expect(official(2560, { scale: 1.1 })).toMatchObject({ side: 'left', left: 158, width: 1122 });
    // 放不下大類直排，仍借留白排成兩欄，不必放大
    expect(official(1920, { scale: 1.5 })).toMatchObject({
      left: 0,
      width: 960,
      canMaximize: false,
    });
  });

  it('左側有側邊欄時：釘住的整個蓋住；浮著的不往它底下延伸，留白放不下它就不延伸', () => {
    const pinned = { width: 440, side: 'left', mode: 'push' } as const;
    const floating = { ...pinned, mode: 'float' } as const;
    expect(official(2560, { sidebar: pinned })).toMatchObject({ left: 0, width: 1280 });
    expect(official(2560, { sidebar: floating })).toMatchObject({ left: 440, width: 840 });
    expect(official(2200, { sidebar: floating })).toMatchObject({ left: 340, width: 760 });
    expect(official(1920, { sidebar: floating })).toMatchObject({ left: 200, width: 760 });
  });

  it('雙欄左欄夠寬而左右並排時，留白借了仍放不下大類直排就換到右側', () => {
    const panes = { itemPane: rect(180, 150, 500), statPane: rect(680, 150, 500, 140) };
    expect(place({ ...panes, viewportWidth: 2560 })).toMatchObject({
      side: 'right',
      left: 1180,
      width: 1020,
    });
    // 右側也排不下兩欄，或已經開在左側：留在左側並借留白
    const extended = { side: 'left', left: 0, width: 680 };
    expect(place({ ...panes, viewportWidth: 1700 })).toMatchObject(extended);
    expect(place({ ...panes, viewportWidth: 2560, currentSide: 'left' })).toMatchObject(extended);
  });

  it('側邊欄在左側展開時連同側邊欄一起蓋住；在右側時只蓋物品條件', () => {
    const halves = { itemPane: rect(445, 150, 396), statPane: rect(841, 150, 396, 140) };
    const pinned = { width: 440, side: 'left', mode: 'push' } as const;
    expect(place({ ...halves, sidebar: pinned })).toMatchObject({
      mode: 'cover',
      left: 0,
      width: 841,
    });
    expect(
      place({
        itemPane: rect(5, 150, 396),
        statPane: rect(401, 150, 396, 140),
        sidebar: { width: 440, side: 'right', mode: 'push' },
      }),
    ).toMatchObject({ mode: 'cover', left: 0, width: 401 });
  });

  it('預設側排不下兩欄而另一側排得下時才換邊', () => {
    const halves = { itemPane: rect(5, 150, 396), statPane: rect(401, 150, 396, 140) };
    const sidebar = { width: 700, side: 'right', mode: 'push' } as const;
    // 右側較寬但仍排不下兩欄：留在預設側
    expect(place({ ...halves, viewportWidth: 1400 })).toMatchObject({ side: 'left' });
    expect(place({ ...halves, viewportWidth: 1500, sidebar })).toMatchObject({
      mode: 'cover',
      side: 'right',
      left: 797,
      width: 703,
    });
    // 兩側都排得下：右側再寬也不換
    expect(place({ viewportWidth: 2200 })).toMatchObject({ side: 'left', width: 621 });
  });

  it('開著時留在原本那一側，直到那一側放不下', () => {
    const halves = { itemPane: rect(5, 150, 396), statPane: rect(401, 150, 396, 140) };
    expect(place({ ...halves, viewportWidth: 1500, currentSide: 'left' })).toMatchObject({
      side: 'left',
    });
    expect(place({ viewportWidth: 1700, currentSide: 'right' })).toMatchObject({ side: 'right' });
    expect(place({ currentSide: 'right' })).toMatchObject({ side: 'left' });
  });

  it('官方上下排列時停靠左側；側邊欄開著就蓋住它，不推頁', () => {
    expect(place({ viewportWidth: 1024, ...stacked(1000) })).toMatchObject({
      mode: 'dock',
      left: 0,
      width: 390,
    });
    expect(
      place({
        viewportWidth: 1256,
        ...stacked(780, 460),
        sidebar: { width: 453, side: 'left', mode: 'push' },
      }),
    ).toMatchObject({ mode: 'cover', left: 0, width: 460 });
    expect(
      place({
        viewportWidth: 1256,
        ...stacked(780),
        sidebar: { width: 453, side: 'right', mode: 'push' },
      }),
    ).toMatchObject({ mode: 'cover', left: 785, width: 471 });
  });

  it('側邊欄太窄蓋不下面板時，停靠在側邊欄那一側', () => {
    expect(
      place({
        viewportWidth: 1100,
        ...stacked(730),
        sidebar: { width: 360, side: 'right', mode: 'push' },
      }),
    ).toMatchObject({ mode: 'dock', side: 'right', left: 710, width: 390 });
  });

  it('停靠在左側時展開右邊的側邊欄，面板留在左側', () => {
    expect(
      place({
        viewportWidth: 1100,
        ...stacked(730),
        sidebar: { width: 360, side: 'right', mode: 'push' },
        currentSide: 'left',
      }),
    ).toMatchObject({ mode: 'dock', side: 'left', left: 0, width: 390 });
  });

  it('停靠寬度跟著介面縮放，但一定留下可操作的頁面寬度', () => {
    expect(place({ viewportWidth: 1024, scale: 1.2, ...stacked(1000) }).width).toBe(468);
    expect(place({ viewportWidth: 1024, scale: 2, ...stacked(1000) }).width).toBe(604);
  });

  it('視窗太窄時蓋住整頁', () => {
    expect(place({ viewportWidth: 740, ...stacked(700) })).toMatchObject({
      mode: 'full',
      left: 0,
      width: 740,
    });
  });

  it('雙欄版面的條件在左欄，面板改蓋右側結果；避開右邊的側邊欄就排不下兩欄時才整個蓋住', () => {
    const twoColumn = { viewportWidth: 1700, ...stacked(480) };
    expect(place(twoColumn)).toMatchObject({ mode: 'cover', left: 485, width: 1020 });
    expect(
      place({ ...twoColumn, sidebar: { width: 500, side: 'right', mode: 'push' } }),
    ).toMatchObject({ mode: 'cover', left: 485, width: 715 });
    // 整個蓋住時不受寬度上限限制，側邊欄才不會露出一截
    expect(
      place({ ...twoColumn, sidebar: { width: 650, side: 'right', mode: 'push' } }),
    ).toMatchObject({ mode: 'cover', left: 485, width: 1215 });
  });

  it('讀不到官方條件區塊時仍有位置', () => {
    expect(place({ itemPane: null, statPane: null })).toMatchObject({ mode: 'dock', width: 390 });
  });

  it('並排排不下兩欄時可以放大成整個畫面；排得下時忽略放大', () => {
    const narrow = { viewportWidth: 1024, ...stacked(1000) };
    expect(place(narrow)).toMatchObject({ mode: 'dock', canMaximize: true });
    expect(place({ ...narrow, maximized: true })).toEqual({
      mode: 'full',
      side: null,
      left: 0,
      width: 1024,
      canMaximize: true,
    });
    expect(place({ maximized: true })).toMatchObject({ mode: 'cover', canMaximize: false });
    // 介面放大後同樣的寬度就排不下
    expect(place({ scale: 1.2, maximized: true })).toMatchObject({ mode: 'full' });
  });

  it('視窗窄到只能蓋住整頁時不提供放大', () => {
    expect(place({ viewportWidth: 740, ...stacked(700) }).canMaximize).toBe(false);
  });
});

describe('目標群組的「詞綴表」按鈕', () => {
  const renderGroups = () => {
    document.body.innerHTML = `
      <div class="search-advanced-pane brown">
        <div class="filter-group"><button class="poexd-affix-table-btn"></button></div>
        <div class="filter-group"><button class="poexd-affix-table-btn"></button></div>
      </div>
      <input id="panel" /><input id="official" />`;
    const [first, second] = [
      ...document.querySelectorAll<HTMLButtonElement>('.poexd-affix-table-btn'),
    ];
    return {
      first: first!,
      second: second!,
      panel: document.querySelector<HTMLElement>('#panel')!,
      official: document.querySelector<HTMLElement>('#official')!,
    };
  };

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('只標示目前的目標群組，關閉後清除', () => {
    const { first, second } = renderGroups();
    markTargetGroup(0);
    markTargetGroup(1);
    expect(first.hasAttribute('aria-pressed')).toBe(false);
    expect(second.getAttribute('aria-pressed')).toBe('true');
    markTargetGroup(null);
    expect(second.hasAttribute('aria-pressed')).toBe(false);
  });

  it('關閉時焦點交回按鈕且不捲動；焦點已在官方頁面時不搶', () => {
    const { second, panel, official } = renderGroups();
    const focus = vi.spyOn(second, 'focus');
    panel.focus();
    returnFocusToTargetGroup(1, panel);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(second);

    official.focus();
    returnFocusToTargetGroup(1, panel);
    expect(document.activeElement).toBe(official);
  });

  it('頁面重排後捲動同樣的距離，讓目標群組留在原來的高度', () => {
    const { first } = renderGroups();
    let top = 200;
    vi.spyOn(first, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect);
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    keepTargetGroupInView(0, () => {
      top = 950;
    });
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ top: 750 }));
  });
});
