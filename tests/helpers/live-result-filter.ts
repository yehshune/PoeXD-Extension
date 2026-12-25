import { RESULT_DISPLAY_STYLE_ID } from '@/entrypoints/content/logic/live-search-result-display';

/** 主控台「依連線篩選」目前隱藏的元素選擇器；沒有篩選時為 null */
export function readHiddenSelector(): string | null {
  const css = document.getElementById(RESULT_DISPLAY_STYLE_ID)?.textContent ?? '';
  const rule = css.split('\n').at(-1)!;
  return rule.endsWith('{display:none !important;}')
    ? rule.replace(/\{display:none !important;\}$/, '')
    : null;
}

export function isHiddenByFilter(element: Element): boolean {
  const selector = readHiddenSelector();
  return selector !== null && element.matches(selector);
}
