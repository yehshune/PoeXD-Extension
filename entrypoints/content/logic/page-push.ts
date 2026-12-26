/**
 * 推頁（Page Push，見 GLOSSARY.md）：官方頁面要為側邊欄或停靠的詞綴選擇器讓開多少。
 * 只量測與計算；寫進頁面樣式由 `sidebar-layout.ts` 負責。
 */
import type { TradePageRole } from '@/utils/live-search-contract';
import type { TwoColumnMaxWidth } from '@/utils/preferences-contract';
import type { SidebarOccupancy } from '@/utils/sidebar-occupancy';
import { TRADE_ROOT_SELECTOR, queryPageFrame } from '@/utils/trade-page-dom';
import {
  TWO_COLUMN_DEFAULT_FILTER_WIDTH,
  resolveTwoColumnGeometry,
  resolveTwoColumnMaxWidthPx,
} from '@/utils/two-column-layout';

export interface PagePushRequest {
  occupancy: SidebarOccupancy | null;
  /** 推滿整個佔位寬度，不利用頁面留白 */
  fill: boolean;
  pageRole: TradePageRole;
  twoColumn: { enabled: boolean; maxWidth: TwoColumnMaxWidth };
}

export interface PagePush {
  /** 量測目前頁面，回傳要推開的寬度（px）；沒有佔位或浮在頁面上時為 0 */
  measure(request: PagePushRequest): number;
  /** 停止等待官方內容 */
  stop(): void;
}

export interface PagePushOptions {
  /** 先前量不到官方內容寬度而推滿，現在量得到了；省略時不等待 */
  onContentReady?: () => void;
}

/** 進入部分推動區間時，側邊欄與置中主內容區之間預留的呼吸間距（px） */
const PUSH_GAP_PX = 12;

interface PushInput {
  sidebarWidth: number;
  /** 頁面容器（.content / #app）未被推開時的可用寬度（px） */
  frameWidth: number | null;
  /** 官方置中主內容區的自然最大寬度（px）；滿寬或無法量測時為 null */
  naturalContentWidth: number | null;
}

/**
 * 依官方頁面置中內容區的左右留白計算實際需要推開頁面容器的寬度（px）：
 * - 單側自然留白 = freeSpace / 2（freeSpace = max(0, frameWidth - naturalContentWidth)）
 * - W + gap <= 單側留白：不推官方頁面（0）
 * - 單側留白 < W + gap 且 2(W + gap) - freeSpace < W：推 2(W + gap) - freeSpace，保留呼吸間距並優先吃對側留白
 * - 其餘（留白耗盡或無法得知內容上限／滿寬）：推滿 W（絕不超過 W，不額外壓縮窄螢幕內容）
 */
function computePush({ sidebarWidth, frameWidth, naturalContentWidth }: PushInput): number {
  const width = Math.max(0, sidebarWidth);
  if (
    width === 0 ||
    frameWidth === null ||
    naturalContentWidth === null ||
    !Number.isFinite(frameWidth) ||
    !Number.isFinite(naturalContentWidth) ||
    frameWidth <= 0 ||
    naturalContentWidth <= 0
  ) {
    return width;
  }
  const freeSpace = Math.max(0, frameWidth - naturalContentWidth);
  const rawPush = 2 * (width + PUSH_GAP_PX) - freeSpace;
  return Math.min(width, Math.max(0, Math.ceil(rawPush)));
}

function parsePixelLength(raw: string): number | null {
  if (!raw || raw === 'none' || !raw.endsWith('px')) return null;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function readPageFrameWidth(): number | null {
  const parent = queryPageFrame()?.parentElement;
  if (parent && parent.clientWidth > 0) {
    const style = getComputedStyle(parent);
    const padLeft = Number.parseFloat(style.paddingLeft) || 0;
    const padRight = Number.parseFloat(style.paddingRight) || 0;
    const inner = parent.clientWidth - padLeft - padRight;
    if (inner > 0) return inner;
  }
  const docWidth = document.documentElement?.clientWidth ?? 0;
  return docWidth > 0 ? docWidth : null;
}

interface NaturalContentContext {
  pageRole: TradePageRole;
  twoColumnEnabled: boolean;
  twoColumnMaxWidth: TwoColumnMaxWidth;
  frameWidth: number | null;
  sidebarWidth: number;
}

/** 官方版面（未套用雙欄）置中主內容區的最大寬度；量不到（市集根節點還沒渲染或滿寬）時為 null */
function readOfficialContentWidth(): number | null {
  const tradeRoot = document.querySelector<HTMLElement>(TRADE_ROOT_SELECTOR);
  if (!tradeRoot) return null;
  const rootMaxWidth = parsePixelLength(getComputedStyle(tradeRoot).maxWidth);
  if (rootMaxWidth !== null) return rootMaxWidth;

  // 新版頁框（pathofexile2.com）可能把 max-width 設在 main.trade__main 底下的 .top / .results
  const sections = Array.from(tradeRoot.children).filter(
    (child): child is HTMLElement =>
      (child.classList.contains('top') || child.classList.contains('results')) &&
      getComputedStyle(child).display !== 'none',
  );
  if (sections.length === 0) return null;
  let maxSectionWidth = 0;
  for (const section of sections) {
    const cap = parsePixelLength(getComputedStyle(section).maxWidth);
    if (cap === null) return null;
    if (cap > maxSectionWidth) maxSectionWidth = cap;
  }
  return maxSectionWidth > 0 ? maxSectionWidth : null;
}

interface NaturalContentWidth {
  width: number | null;
  /** 用的是官方版面的量測結果（而非雙欄上限） */
  official: boolean;
}

/**
 * 決定推頁時要用的主內容自然寬度。雙欄是否啟用由雙欄控制器依「推開後」的頁面寬度決定，
 * 這裡不能讀它寫回的 `TWO_COLUMN_ATTR`，否則推頁量 → 雙欄開關 → 推頁量會來回切換。
 * 改用與控制器相同的幾何規則預測推開後雙欄是否成立：
 * - 以雙欄上限推開後仍夠寬 → 用雙欄上限
 * - 以官方寬度推開後會夠寬、以雙欄上限推開後卻不夠 → 仍用雙欄上限：推得較多，雙欄關閉，官方版面不被側欄蓋住
 * - 其餘 → 用官方版面的寬度
 */
function resolveNaturalContentWidth({
  pageRole,
  twoColumnEnabled,
  twoColumnMaxWidth,
  frameWidth,
  sidebarWidth,
}: NaturalContentContext): NaturalContentWidth {
  if (!twoColumnEnabled || frameWidth === null) {
    return { width: readOfficialContentWidth(), official: true };
  }

  const twoColumnWidth = resolveTwoColumnMaxWidthPx(twoColumnMaxWidth);
  const pathname = window.location.pathname;
  const twoColumnActiveAfter = (naturalContentWidth: number | null) =>
    resolveTwoColumnGeometry({
      enabled: true,
      pageRole,
      pathname,
      contentWidth: frameWidth - computePush({ sidebarWidth, frameWidth, naturalContentWidth }),
      preferredFilterWidth: TWO_COLUMN_DEFAULT_FILTER_WIDTH,
      maxWidth: twoColumnMaxWidth,
      filtersCollapsed: false,
    }).active;

  // 雙欄成立時不必量官方寬度：拖曳寬度每個畫格都會走到這裡，省下 getComputedStyle
  if (twoColumnActiveAfter(twoColumnWidth)) return { width: twoColumnWidth, official: false };
  const officialWidth = readOfficialContentWidth();
  if (twoColumnActiveAfter(officialWidth)) return { width: twoColumnWidth, official: false };
  return { width: officialWidth, official: true };
}

/** 等官方市集內容渲染出來的上限；超過就當作這頁量不到內容寬度，停止監看 */
const OFFICIAL_CONTENT_WATCH_MS = 10_000;

/**
 * 側邊欄常比官方市集內容早掛載，那時量不到內容寬度只能推滿；監看頁面直到量得到為止再重算一次推頁，
 * 免得官方內容出現後頁面一直被多推。每個畫格最多量一次，量到、超過上限或停止時解除監看。
 */
function createOfficialContentWatch(onChange: () => void) {
  let observer: MutationObserver | null = null;
  let rafId: number | null = null;
  let startedAt = 0;
  /** 這頁已等滿上限仍量不到（滿寬版面），之後的重算不再重新監看 */
  let gaveUp = false;
  const stop = () => {
    observer?.disconnect();
    observer = null;
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    rafId = null;
  };
  const start = () => {
    if (gaveUp || observer || typeof MutationObserver === 'undefined' || !document.body) return;
    startedAt = Date.now();
    observer = new MutationObserver(() => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        // 先量再看上限：背景分頁不跑畫格，切回來時內容多半已出現
        if (readOfficialContentWidth() !== null) {
          stop();
          onChange();
        } else if (Date.now() - startedAt > OFFICIAL_CONTENT_WATCH_MS) {
          gaveUp = true;
          stop();
        }
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
  };
  return { start, stop };
}

export function createPagePush({ onContentReady }: PagePushOptions = {}): PagePush {
  const contentWatch = onContentReady ? createOfficialContentWatch(onContentReady) : null;
  const stop = () => contentWatch?.stop();
  return {
    measure({ occupancy, fill, pageRole, twoColumn }) {
      if (occupancy?.mode !== 'push' || fill) {
        stop();
        return occupancy?.mode === 'push' ? occupancy.width : 0;
      }
      const frameWidth = readPageFrameWidth();
      const natural = resolveNaturalContentWidth({
        pageRole,
        twoColumnEnabled: twoColumn.enabled,
        twoColumnMaxWidth: twoColumn.maxWidth,
        frameWidth,
        sidebarWidth: occupancy.width,
      });
      if (natural.official && natural.width === null) contentWatch?.start();
      else stop();
      return computePush({
        sidebarWidth: occupancy.width,
        frameWidth,
        naturalContentWidth: natural.width,
      });
    },
    stop,
  };
}
