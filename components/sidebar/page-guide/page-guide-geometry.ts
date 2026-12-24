export interface GuideRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface GuideSize {
  width: number;
  height: number;
}

const VIEWPORT_MARGIN = 8;
/** 名稱標籤與外框的間距 */
const LABEL_GAP = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** 外框比目標元素向外多留一點空間，避免貼住文字。 */
export function padGuideRect(rect: GuideRect, padding: number): GuideRect {
  return {
    top: rect.top - padding,
    left: rect.left - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  };
}

/** 將外框裁切回視窗範圍內，避免靠邊元件（例如貼齊左緣的收合把手）的外框被切掉。 */
export function clampGuideRectToViewport(rect: GuideRect, viewport: GuideSize): GuideRect {
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(viewport.width, rect.left + rect.width);
  const bottom = Math.min(viewport.height, rect.top + rect.height);
  return {
    top,
    left,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/** 名稱標籤擺在外框下方，放不下就上方；外框比視窗還高時貼著視窗底部。左右一律不超出視窗。 */
export function placeGuideLabel(
  target: GuideRect,
  label: GuideSize,
  viewport: GuideSize,
): Pick<GuideRect, 'top' | 'left'> {
  const maxLeft = viewport.width - label.width - VIEWPORT_MARGIN;
  const maxTop = viewport.height - label.height - VIEWPORT_MARGIN;
  const below = target.top + target.height + LABEL_GAP;
  const above = target.top - LABEL_GAP - label.height;
  return {
    top: below > maxTop && above >= VIEWPORT_MARGIN ? above : clamp(below, VIEWPORT_MARGIN, maxTop),
    left: clamp(target.left + target.width / 2 - label.width / 2, VIEWPORT_MARGIN, maxLeft),
  };
}
