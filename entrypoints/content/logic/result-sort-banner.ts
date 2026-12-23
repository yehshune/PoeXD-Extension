/**
 * 「擴充排序中」狀態提示橫條（`.poexd-sort-banner`）DOM 建構與同步。
 *
 * 與「看板篩選中」（`.poexd-board-sync-banner`）共用結果標題下方的狀態列（`result-status-bar.ts`）。
 */
import { createSvgIcon, setTextIfChanged, type SvgIconSpec } from '@/utils/safe-dom';
import { attachStatusSegment, detachStatusSegment } from './result-status-bar';
import { SORT_BANNER_CLASS } from './result-sort-styles';

const CLEAR_ICON_SVG: SvgIconSpec = {
  attrs: {
    width: '11',
    height: '11',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  },
  paths: ['M18 6 6 18', 'm6 6 12 12'],
};

export const BANNER_SORT_SVG: SvgIconSpec = {
  attrs: {
    width: '14',
    height: '14',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.75',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  },
  paths: ['m3 16 4 4 4-4', 'M7 20V4', 'm21 8-4-4-4 4', 'M17 4v16'],
};

export interface SortBannerSpec {
  titleText: string;
  scopeText: string;
  resetLabel: string;
  /** 與篩選狀態併列時使用的短標籤 */
  clearLabel: string;
  onReset: () => void;
}

const bannerResetHandlers = new WeakMap<HTMLElement, () => void>();

/** 掛載或更新「擴充排序中」提示 */
export function upsertSortBanner(doc: Document, spec: SortBannerSpec): HTMLElement | null {
  let banner = doc.querySelector<HTMLElement>(`.${SORT_BANNER_CLASS}`);
  if (!banner) {
    banner = doc.createElement('div');
    banner.className = SORT_BANNER_CLASS;

    const summary = doc.createElement('div');
    summary.className = 'poexd-sort-banner-summary';

    const icon = createSvgIcon(BANNER_SORT_SVG, doc);
    icon.classList.add('poexd-sort-banner-icon');

    const title = doc.createElement('span');
    title.className = 'poexd-sort-banner-title';

    const sep = doc.createElement('span');
    sep.className = 'poexd-sort-banner-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '·';

    const scope = doc.createElement('span');
    scope.className = 'poexd-sort-banner-scope';

    summary.append(icon, title, sep, scope);

    const actions = doc.createElement('div');
    actions.className = 'poexd-sort-banner-actions';

    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'poexd-sort-banner-reset';
    resetBtn.setAttribute('data-poexd-sort-reset', '');
    const resetText = doc.createElement('span');
    resetText.className = 'poexd-sort-banner-reset-full';
    const clearText = doc.createElement('span');
    clearText.className = 'poexd-sort-banner-reset-short';
    const clearLabel = doc.createElement('span');
    clearText.append(createSvgIcon(CLEAR_ICON_SVG, doc), clearLabel);
    resetBtn.append(resetText, clearText);
    resetBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      bannerResetHandlers.get(banner!)?.();
    });
    actions.append(resetBtn);

    banner.append(summary, actions);
    if (!attachStatusSegment(doc, banner, 'sort')) return null;
  }

  bannerResetHandlers.set(banner, spec.onReset);
  const setBannerPart = (sel: string, text: string) => {
    const el = banner!.querySelector(sel);
    if (el) setTextIfChanged(el, text);
  };
  setBannerPart('.poexd-sort-banner-title', spec.titleText);
  setBannerPart('.poexd-sort-banner-scope', spec.scopeText);
  setBannerPart('.poexd-sort-banner-reset-full', spec.resetLabel);
  setBannerPart('.poexd-sort-banner-reset-short > span', spec.clearLabel);
  return banner;
}

/** 「恢復官方結果」：重設看板篩選，並連作用中的擴充排序一起還原 */
export function restoreOfficialResults(doc: Document, resetFilter: () => void): void {
  resetFilter();
  const banner = doc.querySelector<HTMLElement>(`.${SORT_BANNER_CLASS}`);
  if (banner) bannerResetHandlers.get(banner)?.();
}

export function removeSortBanner(doc: Document): void {
  doc.querySelectorAll<HTMLElement>(`.${SORT_BANNER_CLASS}`).forEach((el) => {
    bannerResetHandlers.delete(el);
    detachStatusSegment(el);
  });
}
