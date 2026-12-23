/**
 * 官方篩選欄位名稱：視窗窄或側邊欄推開頁面時，名稱欄會被擠到只剩一兩個字。
 * - 收窄屬性過濾區的左右內距與最小／最大輸入框，把寬度讓給名稱（不改兩欄排列與高度）。
 * - 仍然放不下的名稱，滑鼠移上去時以 `title` 顯示全名；放得下就不加。
 */
export const FILTER_TITLES_STYLE_ID = 'poexd-filter-titles-style';

/** 這個寬度以上官方版面放得下所有名稱，維持原樣 */
const COMPACT_MAX_VIEWPORT = 1750;
const PANE = '.search-advanced-pane.blue';
const TITLE_SELECTOR = '.search-advanced-pane .filter-title';
const OWN_TITLE_ATTR = 'data-poexd-full-title';

const CSS = `
  @media (max-width: ${COMPACT_MAX_VIEWPORT}px) {
    ${PANE} .filter-group-body {
      padding-left: 8px !important;
      padding-right: 8px !important;
    }
    ${PANE} .filter-property .filter-title {
      padding-left: 8px !important;
      padding-right: 4px !important;
    }
    ${PANE} .filter-property .form-control.minmax {
      width: 50px !important;
      min-width: 50px !important;
      padding-left: 2px !important;
      padding-right: 2px !important;
    }
  }
`;

function syncFullTitle(titleEl: HTMLElement): void {
  // 官方自己有提示時不覆蓋
  if (titleEl.hasAttribute('title') && !titleEl.hasAttribute(OWN_TITLE_ATTR)) return;
  if (titleEl.scrollWidth > titleEl.clientWidth) {
    titleEl.title = (titleEl.textContent ?? '').replace(/\s+/g, ' ').trim();
    titleEl.setAttribute(OWN_TITLE_ATTR, '');
  } else if (titleEl.hasAttribute(OWN_TITLE_ATTR)) {
    titleEl.removeAttribute('title');
    titleEl.removeAttribute(OWN_TITLE_ATTR);
  }
}

/** 掛上樣式與滑鼠提示；回傳的函式會還原官方頁面 */
export function installFilterTitles(doc: Document = document): () => void {
  const styleEl = doc.createElement('style');
  styleEl.id = FILTER_TITLES_STYLE_ID;
  styleEl.textContent = CSS;
  (doc.head ?? doc.documentElement).append(styleEl);

  const handlePointerOver = (event: Event) => {
    const target = event.target;
    const titleEl = target instanceof Element ? target.closest<HTMLElement>(TITLE_SELECTOR) : null;
    if (titleEl) syncFullTitle(titleEl);
  };
  doc.addEventListener('pointerover', handlePointerOver, { passive: true });

  return () => {
    doc.removeEventListener('pointerover', handlePointerOver);
    styleEl.remove();
    doc.querySelectorAll(`[${OWN_TITLE_ATTR}]`).forEach((titleEl) => {
      titleEl.removeAttribute('title');
      titleEl.removeAttribute(OWN_TITLE_ATTR);
    });
  };
}
