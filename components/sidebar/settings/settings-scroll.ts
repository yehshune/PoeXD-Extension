export function findSettingsScrollParent(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
    node = node.parentElement;
  }
  return null;
}

/** 找出畫面上看得到的設定列（依 SettingsRow 的 controlId）；找不到或被隱藏時回傳 null */
export function findVisibleSettingsRow(
  root: HTMLElement | null,
  rowId: string,
): HTMLElement | null {
  const el =
    root?.querySelector<HTMLElement>(`[data-settings-row-id="${CSS.escape(rowId)}"]`) ?? null;
  return el && el.offsetParent !== null ? el : null;
}

/** 把設定列捲到捲動區中央 */
export function scrollToSettingsRow(row: HTMLElement): void {
  const scrollParent = findSettingsScrollParent(row);
  if (!scrollParent) return;
  const rowRect = row.getBoundingClientRect();
  const offset = rowRect.top - scrollParent.getBoundingClientRect().top;
  const centerShift = Math.max(0, (scrollParent.clientHeight - rowRect.height) / 2);
  scrollParent.scrollTop = Math.max(0, scrollParent.scrollTop + offset - centerShift);
}
