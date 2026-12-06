/** 書籤樹拖曳用的 DOM 幾何量測：縮排寬度、資料夾卡片間距與穿透 shadow DOM 的命中測試。 */

function readCssVarNumber(el: HTMLElement, varName: string): number {
  let current: Element | null = el;
  while (current) {
    const style = window.getComputedStyle(current);
    const raw = style.getPropertyValue(varName);
    if (raw) {
      const val = parseFloat(raw);
      if (Number.isFinite(val) && val > 0) return val;
    }
    if (current instanceof HTMLElement && current.style) {
      const inlineRaw = current.style.getPropertyValue(varName);
      if (inlineRaw) {
        const val = parseFloat(inlineRaw);
        if (Number.isFinite(val) && val > 0) return val;
      }
    }
    if (current.parentElement) {
      current = current.parentElement;
    } else {
      const rootNode = current.getRootNode?.();
      if (rootNode && rootNode !== current && 'host' in rootNode) {
        current = (rootNode as ShadowRoot).host as Element;
      } else {
        break;
      }
    }
  }

  const docEl = el.ownerDocument?.documentElement;
  if (docEl) {
    const raw = window.getComputedStyle(docEl).getPropertyValue(varName);
    if (raw) {
      const val = parseFloat(raw);
      if (Number.isFinite(val) && val > 0) return val;
    }
    if (docEl.style) {
      const inlineRaw = docEl.style.getPropertyValue(varName);
      if (inlineRaw) {
        const val = parseFloat(inlineRaw);
        if (Number.isFinite(val) && val > 0) return val;
      }
    }
  }

  return 0;
}

/**
 * 依據當前 rendered DOM 與 CSS 變數動態測量樹狀每層縮排寬度 (Scale x Density)
 */
export function resolveTreeIndentationWidth(container: HTMLElement | null): number {
  if (!container || typeof window === 'undefined') {
    return 20;
  }

  // 1. 若 DOM 中已存在實際渲染的扁平兄弟資料夾，優先測量真實 left 差
  const containers = Array.from(
    container.querySelectorAll<HTMLElement>('.group-container[data-depth]'),
  );
  const rootContainer = containers.find((c) => c.getAttribute('data-depth') === '0');
  const childContainerFlat = containers.find((c) => {
    const d = parseInt(c.getAttribute('data-depth') ?? '0', 10);
    return d > 0;
  });
  if (rootContainer && childContainerFlat) {
    const depth = parseInt(childContainerFlat.getAttribute('data-depth') ?? '1', 10);
    const diff =
      (childContainerFlat.getBoundingClientRect().left -
        rootContainer.getBoundingClientRect().left) /
      (depth || 1);
    if (diff > 0) return Math.round(diff);
  }

  // 2. 從目前 runtime scale/density token 取得完整 nesting step (--pxd-space-lg + --pxd-space-md)
  const tokenLg = readCssVarNumber(container, '--pxd-space-lg');
  const tokenMd = readCssVarNumber(container, '--pxd-space-md');

  if (tokenLg > 0 && tokenMd > 0) {
    return Math.round(tokenLg + tokenMd);
  }

  const lgStep = tokenLg > 0 ? tokenLg : 12;
  const mdStep = tokenMd > 0 ? tokenMd : 8;

  const total = lgStep + mdStep;
  if (total > 0) {
    return Math.round(total);
  }

  return 20;
}

/**
 * 依據相鄰 rendered DOM 卡片或 runtime CSS 變數動態測量資料夾卡片之間的 gap (支援 UI Scale x Density)
 */
export function resolveFolderRowGap(
  container: HTMLElement | null,
  slotEl: HTMLElement,
  position: 'before' | 'after',
): number {
  if (typeof window !== 'undefined' && slotEl) {
    if (position === 'before') {
      const prevEl = slotEl.previousElementSibling as HTMLElement | null;
      if (prevEl && prevEl.classList.contains('group-container')) {
        const prevRect = prevEl.getBoundingClientRect();
        const currRect = slotEl.getBoundingClientRect();
        const measured = currRect.top - prevRect.bottom;
        if (measured > 0) return measured;
      }
    } else {
      const nextEl = slotEl.nextElementSibling as HTMLElement | null;
      if (nextEl && nextEl.classList.contains('group-container')) {
        const nextRect = nextEl.getBoundingClientRect();
        const currRect = slotEl.getBoundingClientRect();
        const measured = nextRect.top - currRect.bottom;
        if (measured > 0) return measured;
      }
    }
  }

  // Fallback to runtime CSS variables
  if (container) {
    const tokenBookmarkGap = readCssVarNumber(container, '--pxd-bookmark-tree-gap');
    if (tokenBookmarkGap > 0) return tokenBookmarkGap;
    const tokenGap = readCssVarNumber(container, '--pxd-row-gap');
    if (tokenGap > 0) return tokenGap;
    const tokenMd = readCssVarNumber(container, '--pxd-space-md');
    if (tokenMd > 0) return tokenMd;
  }
  return 8;
}

export function resolveHitTestElement(
  container: ParentNode | null | undefined,
  clientX: number,
  clientY: number,
  customElementFromPoint?: (x: number, y: number) => Element | null,
): Element | null {
  if (customElementFromPoint) {
    return customElementFromPoint(clientX, clientY);
  }

  // 1. Resolve via container's root node (ShadowRoot in sidebar, Document otherwise)
  if (
    container &&
    'getRootNode' in container &&
    typeof (container as any).getRootNode === 'function'
  ) {
    const root = (container as any).getRootNode();
    if (root && typeof root.elementFromPoint === 'function') {
      const el = root.elementFromPoint(clientX, clientY);
      if (el) return el;
    }
  }

  // 2. Fall back to document.elementFromPoint with open shadow root penetration
  if (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
    let el = document.elementFromPoint(clientX, clientY);
    while (
      el &&
      (el as HTMLElement).shadowRoot &&
      typeof (el as HTMLElement).shadowRoot?.elementFromPoint === 'function'
    ) {
      const inner = (el as HTMLElement).shadowRoot!.elementFromPoint(clientX, clientY);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  return null;
}
