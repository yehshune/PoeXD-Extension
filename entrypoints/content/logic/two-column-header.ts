/**
 * 自動隱藏官方頁首：滑到 Logo 上才顯示帳號列與語言選單，離開後收回。
 * 單欄與雙欄版面都可以使用，由 `two-column-layout` 決定何時掛載。
 */
import * as pageDom from '@/utils/trade-page-dom';
import {
  TWO_COLUMN_HEADER_BACKDROP_CLASS,
  TWO_COLUMN_HEADER_OPEN_ATTR,
  TWO_COLUMN_HIDE_HEADER_ATTR,
} from '@/utils/two-column-dom-contract';

const OFFICIAL_HEADER_TRIGGER_SELECTOR = `.wrapper > .logo, ${pageDom.NEXT_FRAME_NAV_SELECTOR} > .poe2-nav__logo-container`;
const OFFICIAL_HEADER_OVERLAY_SELECTOR = `.wrapper > :is(#statusBar, .linkBack, .language-select), ${pageDom.NEXT_FRAME_ACCOUNT_BAR_SELECTOR}`;
const HEADER_OPEN_DELAY_MS = 120;
const HEADER_CLOSE_DELAY_MS = 240;

/** 設定或移除 `<html>` 上的狀態屬性；同值不重寫，避免喚醒觀察者 */
export function setRootAttr(doc: Document, name: string, value: string | null): void {
  const root = doc.documentElement;
  if (value === null) {
    if (root.hasAttribute(name)) root.removeAttribute(name);
    return;
  }
  if (root.getAttribute(name) !== value) root.setAttribute(name, value);
}

export function createHeaderAutoHide(doc: Document): { mount(): void; clear(): void } {
  let headerBackdropEl: HTMLDivElement | null = null;
  let headerOpenTimer: ReturnType<typeof setTimeout> | null = null;
  let headerCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let headerHoverCleanups: (() => void)[] = [];
  const attachedHeaderEls = new Set<HTMLElement>();

  const clearHeaderTimers = () => {
    if (headerOpenTimer !== null) {
      clearTimeout(headerOpenTimer);
      headerOpenTimer = null;
    }
    if (headerCloseTimer !== null) {
      clearTimeout(headerCloseTimer);
      headerCloseTimer = null;
    }
  };

  const isHeaderRevealed = () =>
    doc.documentElement.getAttribute(TWO_COLUMN_HEADER_OPEN_ATTR) === 'true';

  const setHeaderRevealed = (open: boolean) => {
    setRootAttr(doc, TWO_COLUMN_HEADER_OPEN_ATTR, open ? 'true' : null);
  };

  const scheduleHeaderOpen = (immediate = false) => {
    clearHeaderTimers();
    if (immediate) {
      setHeaderRevealed(true);
      return;
    }
    headerOpenTimer = setTimeout(() => {
      headerOpenTimer = null;
      setHeaderRevealed(true);
    }, HEADER_OPEN_DELAY_MS);
  };

  const scheduleHeaderClose = () => {
    clearHeaderTimers();
    headerCloseTimer = setTimeout(() => {
      headerCloseTimer = null;
      setHeaderRevealed(false);
    }, HEADER_CLOSE_DELAY_MS);
  };

  const onOverlayEnter = () => {
    clearHeaderTimers();
    setHeaderRevealed(true);
  };
  const onOverlayLeave = () => scheduleHeaderClose();
  const onLogoEnter = () => {
    if (isHeaderRevealed()) {
      onOverlayEnter();
    } else {
      scheduleHeaderOpen(false);
    }
  };

  const detachHeaderControls = () => {
    clearHeaderTimers();
    setHeaderRevealed(false);
    headerHoverCleanups.forEach((fn) => fn());
    headerHoverCleanups = [];
    attachedHeaderEls.clear();
    headerBackdropEl?.remove();
    headerBackdropEl = null;
  };

  const mount = () => {
    const headerHost = doc.querySelector<HTMLElement>(pageDom.HEADER_HOST_SELECTOR);
    if (!headerHost) {
      detachHeaderControls();
      return;
    }

    setRootAttr(doc, TWO_COLUMN_HIDE_HEADER_ATTR, 'true');

    if (!headerBackdropEl || headerBackdropEl.parentElement !== headerHost) {
      detachHeaderControls();
      const backdrop = doc.createElement('div');
      backdrop.className = TWO_COLUMN_HEADER_BACKDROP_CLASS;
      backdrop.addEventListener('pointerenter', onOverlayEnter);
      backdrop.addEventListener('pointerleave', onOverlayLeave);
      headerHoverCleanups.push(
        () => backdrop.removeEventListener('pointerenter', onOverlayEnter),
        () => backdrop.removeEventListener('pointerleave', onOverlayLeave),
      );
      headerHost.prepend(backdrop);
      headerBackdropEl = backdrop;
    }

    const logoEl = doc.querySelector<HTMLElement>(OFFICIAL_HEADER_TRIGGER_SELECTOR);
    if (logoEl && !attachedHeaderEls.has(logoEl)) {
      logoEl.addEventListener('pointerenter', onLogoEnter);
      logoEl.addEventListener('pointerleave', onOverlayLeave);
      attachedHeaderEls.add(logoEl);
      headerHoverCleanups.push(() => {
        logoEl.removeEventListener('pointerenter', onLogoEnter);
        logoEl.removeEventListener('pointerleave', onOverlayLeave);
      });
    }

    doc.querySelectorAll<HTMLElement>(OFFICIAL_HEADER_OVERLAY_SELECTOR).forEach((el) => {
      if (attachedHeaderEls.has(el)) return;
      el.addEventListener('pointerenter', onOverlayEnter);
      el.addEventListener('pointerleave', onOverlayLeave);
      attachedHeaderEls.add(el);
      headerHoverCleanups.push(() => {
        el.removeEventListener('pointerenter', onOverlayEnter);
        el.removeEventListener('pointerleave', onOverlayLeave);
      });
    });
  };

  return {
    mount,
    clear() {
      setRootAttr(doc, TWO_COLUMN_HIDE_HEADER_ATTR, null);
      detachHeaderControls();
    },
  };
}
