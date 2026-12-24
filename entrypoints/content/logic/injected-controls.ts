import { createSvgIcon } from '@/utils/safe-dom';
import {
  HOST_TIER_TRIGGER_SPEC,
  HOST_FILTER_SELECT_BUTTON_SPEC,
  HOST_CATEGORY_BUTTON_SPEC,
} from '@/lib/tokens';
import { type PoeVersion } from '@/utils/trade-context';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import { PAGE_GUIDE_MOCK_ATTR } from '@/utils/trade-results-root';
import { NEXT_FRAME_APP_CSS_SELECTOR, TRADE_ROOT_SELECTOR } from '@/utils/trade-page-dom';
import {
  ADD_STAT_FILTER_SELECTOR,
  STAT_FILTER_GROUP_SELECTOR,
} from '@/utils/official-page-anchors';
import { TWO_COLUMN_HIDE_HEADER_ATTR } from '@/utils/two-column-dom-contract';

/**
 * 「類別過濾」群組標題：國際服英文、台服，以及市集漢化（ADR-0012）改寫後的繁中／簡中
 * （與 public/json/<ver>/locales/<locale>/trade-filters.json 的 type_filters 相同）
 */
const TYPE_FILTERS_TITLES = ['Type Filters', '類別過濾', '类型过滤器'] as const;

/** 「詞綴表」按鈕寬度與左側間距；官方控制項讓出同樣寬度，兩者維持在同一列 */
const AFFIX_TABLE_BUTTON_SPEC = { widthPx: 76, heightPx: 30, gapPx: 4, fontPx: 13 } as const;

export interface InjectedControlsOptions {
  version: PoeVersion;
}

export interface InjectedControls {
  injectCustomStyles(): void;
  updatePureBackgroundClass(enable: boolean): void;
  injectFilterGroupButtons(): void;
  cleanFilterGroupButtons(): void;
  updateInjectedControlsLocale(): void;
}

export function injectCustomStyles(): void {
  let styleEl = document.getElementById('poexd-custom-style') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'poexd-custom-style';
    (document.head || document.documentElement).appendChild(styleEl);
  }
  styleEl.textContent = `
    .logo a { max-width: 100px !important; height: auto !important; }
    body.poexd-pure-bg { background-image: none !important; background-color: #060607 !important; }
    /*
     * 新版頁框（pathofexile2.com）：官方在導覽列與搜尋區之間留 40px，給往下超出導覽列的市集分頁列與 Logo。
     * 收合頂部後導覽列已縮短、不再超出，才拿掉這段空白，讓搜尋區與舊版頁框一樣緊接導覽列。
     */
    html[${TWO_COLUMN_HIDE_HEADER_ATTR}="true"] ${NEXT_FRAME_APP_CSS_SELECTOR} > main.trade__main > .top { margin-top: 0 !important; }
    .filter .input-group-btn { cursor: grab !important; }
    .filter .input-group-btn:active { cursor: grabbing !important; }

    /* 顏色貼齊官網群組標題列按鈕（.edit-btn / .remove-btn），不隨擴充主題變動 */
    .poexd-inline-btn {
      background-color: transparent !important;
      border: 0 !important;
      color: oklch(0.913 0 0) !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      cursor: pointer !important;
      transition: color 0.15s, background-color 0.15s !important;
      border-radius: 0 !important;
      box-sizing: border-box !important;
      vertical-align: middle !important;
    }
    .poexd-inline-btn:hover {
      color: oklch(0.913 0 0) !important;
      background-color: oklch(0.312 0.008 248) !important;
    }
    .poexd-inline-btn:focus,
    .poexd-inline-btn:focus-visible {
      outline: none !important;
      box-shadow: inset 0 0 0 1px oklch(0.6 0 0) !important;
    }

    .poexd-filter-select-btn {
      width: ${HOST_FILTER_SELECT_BUTTON_SPEC.sizePx}px !important;
      height: ${HOST_FILTER_SELECT_BUTTON_SPEC.sizePx}px !important;
      padding: 0 !important;
      margin: 0 !important;
    }
    .poexd-filter-select-btn svg {
      width: ${HOST_FILTER_SELECT_BUTTON_SPEC.iconSizePx}px !important;
      height: ${HOST_FILTER_SELECT_BUTTON_SPEC.iconSizePx}px !important;
    }

    /* 與「新增屬性組合」旁的「常用」一致：沿用官網 .btn 樣式，僅固定嵌入排版幾何 */
    .poexd-affix-table-btn {
      float: left !important;
      width: ${AFFIX_TABLE_BUTTON_SPEC.widthPx}px !important;
      min-width: 0 !important;
      height: ${AFFIX_TABLE_BUTTON_SPEC.heightPx}px !important;
      margin: 0 0 0 ${AFFIX_TABLE_BUTTON_SPEC.gapPx}px !important;
      padding: 0 !important;
      font-size: ${AFFIX_TABLE_BUTTON_SPEC.fontPx}px !important;
      box-sizing: border-box !important;
      border-radius: 0 !important;
      text-align: center !important;
      white-space: nowrap !important;
      cursor: pointer !important;
    }
    /* 詞綴選擇器正在加入的群組 */
    .poexd-affix-table-btn[aria-pressed='true'] {
      color: oklch(0.18 0 0) !important;
      background-color: oklch(0.78 0.1 75) !important;
    }
    .filter-group:has(.poexd-affix-table-btn[aria-pressed='true']) {
      box-shadow: -3px 0 0 oklch(0.78 0.1 75) !important;
    }
    .filter-select-mutate:has(+ .poexd-affix-table-btn) {
      width: calc(100% - ${AFFIX_TABLE_BUTTON_SPEC.widthPx + AFFIX_TABLE_BUTTON_SPEC.gapPx}px) !important;
    }
    /* 官方下拉箭頭以整列定位，不移開會蓋住按鈕並攔走點擊 */
    .filter-select-mutate:has(+ .poexd-affix-table-btn) > .multiselect__select {
      right: ${AFFIX_TABLE_BUTTON_SPEC.widthPx + AFFIX_TABLE_BUTTON_SPEC.gapPx}px !important;
    }

    .poexd-tier-trigger-slot {
      display: table-cell !important;
      position: relative !important;
      vertical-align: middle !important;
      white-space: nowrap !important;
      width: ${HOST_TIER_TRIGGER_SPEC.widthPx}px !important;
    }

    /* 顏色以 oklch() 對齊官網詞綴列（輸入欄底色、按鈕懸停與官網經典金），不隨擴充主題變動 */
    .poexd-tier-trigger {
      position: absolute !important;
      inset: 0 !important;
      width: auto !important;
      height: auto !important;
      background-color: oklch(0.246 0.007 248) !important;
      border: 1px solid transparent !important;
      color: oklch(0.76 0.006 248) !important;
      padding: 0 ${HOST_TIER_TRIGGER_SPEC.paddingXPx}px !important;
      cursor: pointer !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      font-size: ${HOST_TIER_TRIGGER_SPEC.fontPx}px !important;
      line-height: ${HOST_TIER_TRIGGER_SPEC.lineHeightPx}px !important;
      font-weight: ${HOST_TIER_TRIGGER_SPEC.fontWeight} !important;
      box-sizing: border-box !important;
      flex-shrink: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      transition: color 0.15s, background-color 0.15s, border-color 0.15s !important;
    }
    .poexd-tier-trigger:hover {
      border-color: transparent !important;
      color: oklch(0.913 0 0) !important;
      background-color: oklch(0.312 0.008 248) !important;
    }
    .poexd-tier-trigger[data-tier-active="true"] {
      color: oklch(0.654 0.055 78) !important;
      border-color: oklch(0.654 0.055 78 / 0.65) !important;
    }
    .poexd-tier-trigger[data-state="open"],
    .poexd-tier-trigger[aria-expanded="true"] {
      background-color: oklch(0.312 0.008 248) !important;
      color: oklch(0.75 0.06 78) !important;
      border-color: oklch(0.654 0.055 78) !important;
    }
    .poexd-tier-trigger:focus,
    .poexd-tier-trigger:focus-visible {
      outline: none !important;
      box-shadow: inset 0 0 0 1px oklch(0.654 0.055 78) !important;
    }

    /* 直接沿用官網 .btn 樣式，不隨擴充主題變動，僅固定嵌入排版幾何 */
    .poexd-category-select-btn {
      padding: ${HOST_CATEGORY_BUTTON_SPEC.paddingYPx}px ${HOST_CATEGORY_BUTTON_SPEC.paddingXPx}px !important;
      margin-left: ${HOST_CATEGORY_BUTTON_SPEC.marginLeftPx}px !important;
      font-size: ${HOST_CATEGORY_BUTTON_SPEC.fontPx}px !important;
      height: ${HOST_CATEGORY_BUTTON_SPEC.heightPx}px !important;
      line-height: ${HOST_CATEGORY_BUTTON_SPEC.lineHeightPx}px !important;
      border-radius: 0 !important;
      display: inline-flex !important;
      align-items: center !important;
      vertical-align: middle !important;
      cursor: pointer !important;
    }

    ${TRADE_ROOT_SELECTOR} .controls .controls-left:has(.poexd-send-to-console-btn) {
      display: flex !important;
      flex-wrap: wrap !important;
      align-items: center !important;
      gap: 4px !important;
    }
    @media (max-width: 767px) {
      ${TRADE_ROOT_SELECTOR} .controls .controls-left:has(.poexd-send-to-console-btn) {
        margin-bottom: 5px !important;
      }
      ${TRADE_ROOT_SELECTOR} .controls .controls-left:has(.poexd-send-to-console-btn) .livesearch-btn {
        margin-bottom: 0 !important;
      }
    }
    @media (min-width: 1200px) {
      ${TRADE_ROOT_SELECTOR} .controls:has(.poexd-send-to-console-btn) {
        display: flex !important;
        align-items: flex-start !important;
      }
      ${TRADE_ROOT_SELECTOR} .controls:has(.poexd-send-to-console-btn) .controls-left,
      ${TRADE_ROOT_SELECTOR} .controls:has(.poexd-send-to-console-btn) .controls-right {
        flex: 1 1 0 !important;
        width: auto !important;
        float: none !important;
      }
      ${TRADE_ROOT_SELECTOR} .controls:has(.poexd-send-to-console-btn) .controls-center {
        flex: 0 0 28% !important;
        width: auto !important;
        float: none !important;
      }
      ${TRADE_ROOT_SELECTOR} .controls:has(.poexd-send-to-console-btn) .controls-center .search-btn {
        width: 100% !important;
      }
      ${TRADE_ROOT_SELECTOR} .controls:has(.poexd-send-to-console-btn) > .clear {
        display: none !important;
      }
    }

    /* 顏色以 oklch() 對齊官網搜尋按鈕藍，不寫原始 hex/rgb */
    .poexd-send-to-console-btn {
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      min-width: 96px !important;
      min-height: 34px !important;
      margin: 0 !important;
      padding: 6px 12px !important;
      font-family: FontinSmallcaps, Verdana, Arial, Helvetica, sans-serif !important;
      font-size: 13px !important;
      line-height: 16px !important;
      font-weight: 400 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      background-color: oklch(0.295 0.062 246) !important;
      border: 1px solid oklch(0.45 0.075 268) !important;
      color: oklch(0.913 0 0) !important;
      cursor: pointer !important;
      transition: background-color 0.15s, border-color 0.15s, opacity 0.15s !important;
    }
    .poexd-send-to-console-btn:hover:not(:disabled) {
      background-color: oklch(0.345 0.075 246) !important;
      border-color: oklch(0.55 0.085 268) !important;
      color: oklch(0.913 0 0) !important;
    }
    .poexd-send-to-console-btn:focus,
    .poexd-send-to-console-btn:focus-visible {
      outline: none !important;
      box-shadow: 0 0 0 2px var(--ring) !important;
    }
    .poexd-send-to-console-btn:disabled {
      opacity: 0.6 !important;
      cursor: wait !important;
    }

    .search-advanced-pane.brown .filter[data-dnd-placeholder],
    .poexd-sortable-ghost {
      opacity: 0.35 !important;
      border: 1px dashed var(--primary) !important;
      background-color: var(--accent) !important;
    }
    .search-advanced-pane.brown .filter[data-dnd-dragging],
    .poexd-sortable-drag {
      /* 覆蓋官網 .search-advanced-pane.brown > .filter 的 margin-top（33px），避免浮動預覽偏離滑鼠 */
      margin: 0 !important;
      background-color: var(--popover) !important;
      color: var(--popover-foreground) !important;
      box-shadow: var(--shadow-md) !important;
      border: 1px solid var(--border) !important;
      border-radius: var(--radius) !important;
    }

    /* 官方結果列離屏虛擬化：80～100 筆結果時跳過畫面外卡片排版與繪製，避免調整側欄或視窗寬度時卡頓。
       不含「載入更多」列（.controls）：清空結果時只剩這一列，先以 280px 估算再縮回實際高度，
       會讓瀏覽器的捲動錨定在新結果插入後把頁面帶到最下方 */
    ${TRADE_ROOT_SELECTOR} .results:not([${PAGE_GUIDE_MOCK_ATTR}]) .resultset > .row:not(.controls) {
      content-visibility: auto !important;
      contain-intrinsic-block-size: auto 280px !important;
    }
    ${TRADE_ROOT_SELECTOR} .results:not([${PAGE_GUIDE_MOCK_ATTR}]) .resultset.exchange > .row.exchange {
      contain-intrinsic-block-size: auto 81px !important;
    }
  `;
}

export function updatePureBackgroundClass(enable: boolean): void {
  const body = document.body;
  if (!body) {
    setTimeout(() => updatePureBackgroundClass(enable), 50);
    return;
  }
  if (enable) {
    body.classList.add('poexd-pure-bg');
  } else {
    body.classList.remove('poexd-pure-bg');
  }
}

type MercenaryButtonMode = 'mercenary' | 'mercenary-condition';

const MERCENARY_GROUP_TYPE = 'mercenary';
/** 可以放傭兵技能的一般條件群組（weight 需逐條填權重，不提供）。 */
const MERCENARY_CONDITION_GROUP_TYPES: ReadonlySet<string> = new Set(['and', 'not', 'count', 'if']);
const MERCENARY_ICON_PATH =
  'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z';

/**
 * 官方「傭兵技能群組」只能加入傭兵技能，一般詞綴選擇器對它沒有用。
 * 優先使用 Main World 依 Vuex 標記的群組類型；尚未標記時，以群組內只出現傭兵選項判斷。
 */
export function isMercenaryFilterGroup(group: Element): boolean {
  const tagged = group.getAttribute('data-poexd-group-type');
  if (tagged) return tagged === MERCENARY_GROUP_TYPE;
  const body = group.querySelector('.filter-group-body');
  if (!body) return false;
  const typed = body.querySelectorAll('.mutate-type');
  return (
    typed.length > 0 &&
    Array.from(typed).every((el) => el.classList.contains('mutate-type-mercenary'))
  );
}

/**
 * 傭兵搜尋中的一般條件群組（and / not / count / if）也能放傭兵技能，額外提供傭兵按鈕。
 * 依 Main World 標記的群組類型與傭兵搜尋旗標判斷。
 */
export function isMercenaryConditionGroup(group: Element): boolean {
  if (group.getAttribute('data-poexd-mercenary-search') !== '1') return false;
  return MERCENARY_CONDITION_GROUP_TYPES.has(group.getAttribute('data-poexd-group-type') ?? '');
}

function mercenaryButtonTitle(mode: MercenaryButtonMode): string {
  return mode === 'mercenary'
    ? t('injectedControls.selectMercenaryGroupTitle')
    : t('mercenaryPicker.groupTitle');
}

function resolveFilterGroupIndex(button: HTMLButtonElement, fallbackIndex: number): number {
  const groupEl = button.closest('.filter-group');
  if (!groupEl) return fallbackIndex;
  const groups = Array.from(document.querySelectorAll(STAT_FILTER_GROUP_SELECTOR));
  const currentIndex = groups.indexOf(groupEl);
  return currentIndex >= 0 ? currentIndex : fallbackIndex;
}

function createMercenaryGroupButton(
  mode: MercenaryButtonMode,
  fallbackGroupIndex: number,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className =
    mode === 'mercenary-condition'
      ? 'btn poexd-inline-btn poexd-filter-select-btn poexd-mercenary-condition-btn'
      : 'btn poexd-inline-btn poexd-filter-select-btn';
  button.dataset.poexdMode = mode;
  button.title = mercenaryButtonTitle(mode);
  button.replaceChildren(
    createSvgIcon({
      attrs: { viewBox: '0 0 24 24', style: 'fill: currentColor; pointer-events: none;' },
      paths: [MERCENARY_ICON_PATH],
    }),
  );
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    const groupIndex = resolveFilterGroupIndex(button, fallbackGroupIndex);
    dispatchPoeEvent(
      'poexd-open-mercenary-picker',
      mode === 'mercenary-condition' ? { groupIndex, condition: true } : { groupIndex },
    );
  });
  return button;
}

function labelAffixTableButton(button: HTMLElement): void {
  button.title = t('injectedControls.selectAffixGroupTitle');
  button.textContent = t('injectedControls.affixTable');
}

function createAffixTableButton(fallbackGroupIndex: number): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn poexd-affix-table-btn';
  labelAffixTableButton(button);
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    dispatchPoeEvent('poexd-open-affix-modal', {
      groupIndex: resolveFilterGroupIndex(button, fallbackGroupIndex),
    });
  });
  return button;
}

/** 詞綴表按鈕緊貼在官方「新增數值過濾」右側；傭兵群組不提供 */
function syncAffixTableButton(group: Element, index: number, wanted: boolean): void {
  const control = group.querySelector(ADD_STAT_FILTER_SELECTOR);
  let isInPlace = false;
  group.querySelectorAll('.poexd-affix-table-btn').forEach((button) => {
    if (wanted && control && button.previousElementSibling === control) isInPlace = true;
    else button.remove();
  });
  if (wanted && control && !isInPlace) {
    control.insertAdjacentElement('afterend', createAffixTableButton(index));
  }
}

/** 傭兵技能按鈕維持在群組標題列、刪除鈕左側 */
function syncMercenaryButton(
  group: Element,
  index: number,
  mode: MercenaryButtonMode,
  wanted: boolean,
): void {
  const existing = group.querySelector(`.poexd-filter-select-btn[data-poexd-mode="${mode}"]`);
  if (!wanted) {
    existing?.remove();
    return;
  }
  const removeBtn = group.querySelector('.filter-group-header .filter .remove-btn');
  const container = removeBtn?.closest('.input-group-btn');
  if (existing || !removeBtn || !container) return;
  container.insertBefore(createMercenaryGroupButton(mode, index), removeBtn);
}

export function cleanFilterGroupButtons(): void {
  document
    .querySelectorAll<HTMLElement>(
      '.poexd-filter-select-btn, .poexd-affix-table-btn, .poexd-category-select-btn',
    )
    .forEach((btn) => {
      btn.remove();
    });
}

export function createInjectedControls(options: InjectedControlsOptions): InjectedControls {
  const injectFilterGroupButtons = (): void => {
    try {
      chrome.runtime.getURL('');
    } catch {
      return;
    }

    const groups = document.querySelectorAll(STAT_FILTER_GROUP_SELECTOR);
    groups.forEach((group, index) => {
      const isPoe1 = options.version === 'poe1';
      const isMercenary = isPoe1 && isMercenaryFilterGroup(group);
      syncAffixTableButton(group, index, !isMercenary);
      syncMercenaryButton(group, index, 'mercenary', isMercenary);
      syncMercenaryButton(
        group,
        index,
        'mercenary-condition',
        isPoe1 && !isMercenary && isMercenaryConditionGroup(group),
      );
    });

    let categoryGroup: Element | null = null;
    for (const group of Array.from(groups)) {
      const headerTitleEl = group.querySelector('.filter-group-header .filter-title');
      if (headerTitleEl) {
        const text = headerTitleEl.textContent?.trim() || '';
        if (TYPE_FILTERS_TITLES.some((title) => text.includes(title))) {
          categoryGroup = group;
          break;
        }
      }
    }

    if (categoryGroup) {
      const header =
        categoryGroup.querySelector('.filter-group-header .filter') ||
        categoryGroup.querySelector('.filter-group-header');
      if (header && !header.querySelector('.poexd-category-select-btn')) {
        const selectBtn = document.createElement('button');
        selectBtn.type = 'button';
        selectBtn.className = 'btn poexd-category-select-btn';
        selectBtn.title = t('injectedControls.selectAffixTitle');
        selectBtn.textContent = t('injectedControls.selectAffix');

        selectBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const currentGroupsCount = document.querySelectorAll(STAT_FILTER_GROUP_SELECTOR).length;
          const targetIdx = currentGroupsCount > 0 ? currentGroupsCount - 1 : 0;
          dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: targetIdx });
        });
        header.appendChild(selectBtn);
      }
    }
  };

  const updateInjectedControlsLocale = (): void => {
    document.querySelectorAll<HTMLElement>('.poexd-filter-select-btn').forEach((btn) => {
      btn.title = mercenaryButtonTitle(
        btn.dataset.poexdMode === 'mercenary' ? 'mercenary' : 'mercenary-condition',
      );
    });

    document.querySelectorAll<HTMLElement>('.poexd-affix-table-btn').forEach(labelAffixTableButton);

    document.querySelectorAll<HTMLElement>('.poexd-category-select-btn').forEach((btn) => {
      btn.title = t('injectedControls.selectAffixTitle');
      btn.textContent = t('injectedControls.selectAffix');
    });
  };

  return {
    injectCustomStyles,
    updatePureBackgroundClass,
    injectFilterGroupButtons,
    cleanFilterGroupButtons,
    updateInjectedControlsLocale,
  };
}
