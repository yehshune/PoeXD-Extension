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
    reservedSidebar: null,
    maximized: false,
    currentSide: null,
    ...overrides,
  });

/** 官方上下排列：詞綴條件在物品條件下方 */
const stacked = (width: number, left = 5) => ({
  itemPane: rect(left, 150, width),
  statPane: rect(left, 850, width, 140),
});

describe('詞綴選擇器面板的位置', () => {
  it('官方左右兩半時蓋住物品條件那一半，不推頁', () => {
    expect(place({})).toMatchObject({ mode: 'cover', left: 5, width: 616 });
  });

  it('頁面左邊有留白時往左延伸到放得下大類直排，不夠就對齊物品條件', () => {
    const halves = { itemPane: rect(294, 150, 760), statPane: rect(1054, 150, 760, 140) };
    // 介面縮放 110%：760px 差一點，往左借留白
    expect(place({ ...halves, viewportWidth: 2108, scale: 1.1 })).toMatchObject({
      mode: 'cover',
      side: 'left',
      left: 236,
      width: 818,
    });
    // 原本就放得下：維持對齊
    expect(place({ ...halves, viewportWidth: 2108 })).toMatchObject({ left: 294, width: 760 });
    // 連同留白也放不下：維持對齊
    expect(place({ ...halves, viewportWidth: 2108, scale: 1.5 })).toMatchObject({
      left: 294,
      width: 760,
    });
  });

  it('側邊欄在左側展開時連同側邊欄一起蓋住；在右側時只蓋物品條件', () => {
    const halves = { itemPane: rect(445, 150, 396), statPane: rect(841, 150, 396, 140) };
    expect(place({ ...halves, reservedSidebar: { width: 440, position: 'left' } })).toMatchObject({
      mode: 'cover',
      left: 0,
      width: 841,
    });
    expect(
      place({
        itemPane: rect(5, 150, 396),
        statPane: rect(401, 150, 396, 140),
        reservedSidebar: { width: 440, position: 'right' },
      }),
    ).toMatchObject({ mode: 'cover', left: 5, width: 396 });
  });

  it('預設側排不下兩欄而另一側排得下時才換邊', () => {
    const halves = { itemPane: rect(5, 150, 396), statPane: rect(401, 150, 396, 140) };
    const sidebar = { width: 700, position: 'right' as const };
    // 右側較寬但仍排不下兩欄：留在預設側
    expect(place({ ...halves, viewportWidth: 1400 })).toMatchObject({ side: 'left' });
    expect(place({ ...halves, viewportWidth: 1500, reservedSidebar: sidebar })).toMatchObject({
      mode: 'cover',
      side: 'right',
      left: 797,
      width: 703,
    });
    // 兩側都排得下：右側再寬也不換
    expect(place({ viewportWidth: 2200 })).toMatchObject({ side: 'left', width: 616 });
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
        reservedSidebar: { width: 453, position: 'left' },
      }),
    ).toMatchObject({ mode: 'cover', left: 0, width: 460 });
    expect(
      place({
        viewportWidth: 1256,
        ...stacked(780),
        reservedSidebar: { width: 453, position: 'right' },
      }),
    ).toMatchObject({ mode: 'cover', left: 785, width: 471 });
  });

  it('側邊欄太窄蓋不下面板時，停靠在側邊欄那一側', () => {
    expect(
      place({
        viewportWidth: 1100,
        ...stacked(730),
        reservedSidebar: { width: 360, position: 'right' },
      }),
    ).toMatchObject({ mode: 'dock', side: 'right', left: 710, width: 390 });
  });

  it('停靠在左側時展開右邊的側邊欄，面板留在左側', () => {
    expect(
      place({
        viewportWidth: 1100,
        ...stacked(730),
        reservedSidebar: { width: 360, position: 'right' },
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
      place({ ...twoColumn, reservedSidebar: { width: 500, position: 'right' } }),
    ).toMatchObject({ mode: 'cover', left: 485, width: 715 });
    // 整個蓋住時不受寬度上限限制，側邊欄才不會露出一截
    expect(
      place({ ...twoColumn, reservedSidebar: { width: 650, position: 'right' } }),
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
