import { PAGE_GUIDE_REVEAL_ATTR } from '@/utils/page-guide-reveal';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';

/**
 * 「在頁面上指出」可以指到的位置。selectors 依序嘗試，取第一個畫面上看得到的元素；
 * 官方頁面改版時只需要更新這份對照表。
 */

/**
 * results：要先有搜尋結果；search-panel：雙欄收合左欄時先暫時展開；filters：篩選面板收起時先暫時展開；
 * stat-filter：展開面板並加入一條示範詞綴
 */
export type PageGuideNeed = 'results' | 'search-panel' | 'filters' | 'stat-filter';

export interface PageGuideTarget {
  selectors: readonly string[];
  needs?: PageGuideNeed;
}

const RESULT_ROW = `${TRADE_RESULTS_SELECTOR} .row[data-id]`;

export const PAGE_GUIDE_TARGETS = {
  'search-input': {
    selectors: ['.search-left .multiselect', '.search-left input', '.search-bar'],
    needs: 'search-panel',
  },
  'affix-selector': {
    selectors: ['.poexd-affix-table-btn', '.poexd-category-select-btn'],
    needs: 'filters',
  },
  // 傭兵選擇器用同一個按鈕 class，只能靠 data-test 分辨
  'stat-group-template': {
    selectors: ['[data-test="stat-group-template-trigger"]'],
    needs: 'filters',
  },
  'send-to-console': {
    selectors: ['.poexd-send-to-console-btn'],
    needs: 'filters',
  },
  'tier-trigger': {
    selectors: ['[data-poexd-page-guide-demo="true"] .poexd-tier-trigger', '.poexd-tier-trigger'],
    needs: 'stat-filter',
  },
  // 快捷篩選列的 Shadow DOM 宿主（見 filter-shortcut-host.ts）；單欄隱藏篩選時也會跟著隱藏，故需先展開篩選
  'filter-shortcut-bar': {
    selectors: ['poexd-filter-shortcut-bar'],
    needs: 'filters',
  },
  'result-quick-filter': {
    selectors: ['.poexd-board-quick-filters'],
    needs: 'results',
  },
  'result-pin': {
    selectors: [`${RESULT_ROW} .poexd-pin-btn`],
    needs: 'results',
  },
  'result-price': {
    selectors: [`${RESULT_ROW} .poexd-price-comparison`, `${RESULT_ROW} .price`],
    needs: 'results',
  },
  'result-mod-highlight': {
    selectors: [
      `${TRADE_RESULTS_SELECTOR} .poexd-filter-mod-highlight`,
      `${RESULT_ROW} [data-field^="stat."]`,
    ],
    needs: 'results',
  },
  'result-mod': {
    selectors: [
      `${RESULT_ROW} .poexd-result-mod-host[${PAGE_GUIDE_REVEAL_ATTR}] > .poexd-result-mod-actions`,
      `${RESULT_ROW} .poexd-result-mod-actions`,
      `${RESULT_ROW} [data-field^="stat."]`,
    ],
    needs: 'results',
  },
  'result-mod-ranges': {
    selectors: [`${RESULT_ROW} .item-mod > .lc.l`, `${RESULT_ROW} [data-field^="stat."]`],
    needs: 'results',
  },
  'result-mod-hover-guide': {
    selectors: [
      `${RESULT_ROW} .item-mod:not(.poexd-filter-mod-highlight)`,
      `${RESULT_ROW} [data-field^="stat."]`,
    ],
    needs: 'results',
  },
  'result-similar-search': {
    selectors: [`${RESULT_ROW} .poexd-similar-btn`],
    needs: 'results',
  },
  'result-pob-copy': {
    selectors: [`${RESULT_ROW} .poexd-pob-copy-btn`],
    needs: 'results',
  },
  'result-external-links': {
    selectors: [`${RESULT_ROW} .poexd-result-link-btn`],
    needs: 'results',
  },
  'result-normalizer': {
    selectors: ['.poexd-total-controls'],
    needs: 'results',
  },
  'result-mod-en': {
    selectors: [
      `${TRADE_RESULTS_SELECTOR} .poexd-result-mod-en`,
      `${RESULT_ROW} [data-field^="stat."]`,
    ],
    needs: 'results',
  },
} as const satisfies Record<string, PageGuideTarget>;

export type PageGuideTargetId = keyof typeof PAGE_GUIDE_TARGETS;

export function getPageGuideTarget(id: PageGuideTargetId): PageGuideTarget {
  return PAGE_GUIDE_TARGETS[id];
}

function isScrollableOverflow(value: string): boolean {
  return value === 'auto' || value === 'scroll';
}

function clipsAxis(value: string): boolean {
  return Boolean(value && value !== 'visible');
}

/**
 * 寬高大於零、而且沒有被無法捲動的父層整個裁切掉。
 * - 官方收起篩選面板（height: 0; overflow: hidden）或雙欄收合左欄（width: 0; overflow: hidden）會回傳 false。
 * - 若祖先是可捲動容器（例如雙欄模式的 `.search-advanced` 為 `overflow-y: auto`），
 *   即使目標目前位於捲動視窗外、且外層 `#trade`/`body` 為 `overflow: hidden`，
 *   只要該可捲動容器本身有可視尺寸，目標仍可經由 `scrollIntoView()` 捲進畫面，因此視為可見。
 */
function isVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  let top = rect.top;
  let bottom = rect.bottom;
  let left = rect.left;
  let right = rect.right;
  for (let node = el.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const overflowX = style.overflowX || style.overflow;
    const overflowY = style.overflowY || style.overflow;
    const clipX = clipsAxis(overflowX);
    const clipY = clipsAxis(overflowY);
    if (!clipX && !clipY) continue;
    const clip = node.getBoundingClientRect();

    if (clipY) {
      if (clip.bottom <= clip.top) return false;
      if (isScrollableOverflow(overflowY)) {
        if (bottom <= clip.top || top >= clip.bottom) {
          top = clip.top;
          bottom = clip.bottom;
        } else {
          top = Math.max(top, clip.top);
          bottom = Math.min(bottom, clip.bottom);
        }
      } else {
        top = Math.max(top, clip.top);
        bottom = Math.min(bottom, clip.bottom);
        if (bottom <= top) return false;
      }
    }

    if (clipX) {
      if (clip.right <= clip.left) return false;
      if (isScrollableOverflow(overflowX)) {
        if (right <= clip.left || left >= clip.right) {
          left = clip.left;
          right = clip.right;
        } else {
          left = Math.max(left, clip.left);
          right = Math.min(right, clip.right);
        }
      } else {
        left = Math.max(left, clip.left);
        right = Math.min(right, clip.right);
        if (right <= left) return false;
      }
    }
  }
  return true;
}

/** 依對照表找出第一個看得到的元素 */
export function findPageGuideElement(
  target: PageGuideTarget,
  root: ParentNode = document,
): Element | null {
  for (const selector of target.selectors) {
    const match = Array.from(root.querySelectorAll(selector)).find(isVisible);
    if (match) return match;
  }
  return null;
}
