/**
 * 監看頁內功能依賴的官方位置是否還在：頁面載入後與每批結果送達後各檢查一次。
 * 官方重繪時位置會短暫消失，所以隔一段時間連續兩次都找不到才回報；之後找到了就自動解除。
 */
import {
  OFFICIAL_PAGE_ANCHORS,
  RESULT_ROW_SELECTOR,
  type OfficialPageAnchor,
} from '@/utils/official-page-anchors';
import { parsePoeFetchResultBatch, type listenPoeEvent } from '@/utils/event-contracts';
import { parseSearchResultSummary } from '@/utils/result-board/board-events';
import { splitPoe2LocalePrefix } from '@/utils/trade-route-boundary';
import type { PageFeatureHealth, PageFeatureId } from '@/utils/page-feature-health';
import type { Preferences } from '@/utils/preferences-contract';

const CONFIRM_DELAY_MS = 2000;

export interface OfficialAnchorMonitorOptions {
  health: PageFeatureHealth;
  readPreferences: () => Readonly<Preferences>;
  getHref: () => string;
  listen: typeof listenPoeEvent;
  doc?: Pick<Document, 'querySelector' | 'querySelectorAll'>;
}

/** 有搜尋表單與物品結果的頁面；即時搜尋、以物易物、歷史與設定頁的版面不同，不檢查 */
export function isSearchFormUrl(href: string): boolean {
  let pathname: string;
  try {
    pathname = new URL(href).pathname;
  } catch {
    return false;
  }
  const { tradePathname } = splitPoe2LocalePrefix(pathname);
  return (
    /^\/trade2?(?:\/?$|\/search(?:\/|$))/.test(tradePathname) && !/\/live\/?$/.test(tradePathname)
  );
}

interface MissingAnchor {
  readonly feature: PageFeatureId;
  readonly detail: string;
}

export function findMissingAnchors(
  doc: Pick<Document, 'querySelector' | 'querySelectorAll'>,
  preferences: Readonly<Preferences>,
  anchors: readonly OfficialPageAnchor[] = OFFICIAL_PAGE_ANCHORS,
): MissingAnchor[] {
  return anchors
    .filter(({ selector, when, minWhenCount = 1, preference }) => {
      if (preference && !preferences[preference]) return false;
      if (when && doc.querySelectorAll(when).length < minWhenCount) return false;
      return doc.querySelector(selector) === null;
    })
    .map(({ feature, selector }) => ({ feature, detail: selector }));
}

export function startOfficialAnchorMonitor(options: OfficialAnchorMonitorOptions): () => void {
  const doc = options.doc ?? document;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let currentSearchId: string | null = null;
  let hasFetchedResults = false;

  const findMissing = (): MissingAnchor[] => {
    if (!isSearchFormUrl(options.getHref())) return [];
    const missing = findMissingAnchors(doc, options.readPreferences());
    // 官方已收到結果卻沒有任何結果列：列結構改了
    const lostRows = hasFetchedResults && doc.querySelector(RESULT_ROW_SELECTOR) === null;
    return lostRows
      ? [...missing, { feature: 'result-rows', detail: RESULT_ROW_SELECTOR }]
      : missing;
  };

  const check = () => {
    const first = findMissing();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const seen = new Set(first.map((item) => item.feature));
      options.health.setMissing(findMissing().filter((item) => seen.has(item.feature)));
    }, CONFIRM_DELAY_MS);
  };

  const stops = [
    // 只有官方搜尋的結果才應該出現在結果列（釘選更新等請求不會）
    options.listen('poexd-search-result-summary', (detail) => {
      const summary = parseSearchResultSummary(detail);
      if (!summary) return;
      currentSearchId = summary.searchId;
      hasFetchedResults = false;
    }),
    options.listen('poexd-fetch-response', (detail) => {
      const batch = parsePoeFetchResultBatch(detail);
      if (!batch || batch.searchId !== currentSearchId) return;
      hasFetchedResults = batch.results.length > 0;
      check();
    }),
  ];
  check();

  return () => {
    stops.forEach((stop) => stop());
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
