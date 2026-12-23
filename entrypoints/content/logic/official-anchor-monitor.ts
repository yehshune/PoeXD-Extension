/**
 * 監看頁內功能依賴的官方位置是否還在：頁面載入後（由呼叫端觸發）與每批結果送達後各檢查一次。
 * 官方重繪時位置會短暫消失，所以隔一段時間連續兩次都找不到才回報；回報後持續複查，找到了就解除。
 * 官方真的改版時位置不會回來，複查間隔逐次加倍到上限，不在背景一直查。
 */
import {
  OFFICIAL_PAGE_ANCHORS,
  RESULT_ROW_SELECTOR,
  type OfficialPageAnchor,
} from '@/utils/official-page-anchors';
import { parsePoeFetchResultBatch, type listenPoeEvent } from '@/utils/event-contracts';
import { parseSearchResultSummary } from '@/utils/result-board/board-events';
import { findWorkingFeatures } from '@/utils/page-feature-status';
import { resolveTradePageKind } from '@/utils/trade-page-kind';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';
import type { PageFeatureHealth, PageFeatureId } from '@/utils/page-feature-health';
import type { Preferences } from '@/utils/preferences-contract';

const CONFIRM_DELAY_MS = 2000;
/** 已回報缺少位置時，第一次複查的間隔（頁面載入特別慢，或官方換到別的頁面）；之後逐次加倍 */
const RECHECK_DELAY_MS = 5000;
const MAX_RECHECK_DELAY_MS = 60_000;

export interface OfficialAnchorMonitorOptions {
  health: PageFeatureHealth;
  readPreferences: () => Readonly<Preferences>;
  getHref: () => string;
  listen: typeof listenPoeEvent;
  doc?: Pick<Document, 'querySelector' | 'querySelectorAll'>;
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

export interface OfficialAnchorMonitor {
  check(): void;
  stop(): void;
}

export function startOfficialAnchorMonitor(
  options: OfficialAnchorMonitorOptions,
): OfficialAnchorMonitor {
  const doc = options.doc ?? document;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let currentSearchId: string | null = null;
  let hasFetchedResults = false;

  const findMissing = (): MissingAnchor[] => {
    // 即時搜尋、以物易物、歷史與設定頁的版面不同，不檢查
    if (resolveTradePageKind(options.getHref()) !== 'search') return [];
    const missing = findMissingAnchors(doc, options.readPreferences());
    // 官方已收到結果卻沒有任何結果列：列結構改了。使用者按「清除」時官方會清空整個結果區，不算
    const isCleared = doc.querySelector(TRADE_RESULTS_SELECTOR)?.childElementCount === 0;
    const lostRows =
      hasFetchedResults && !isCleared && doc.querySelector(RESULT_ROW_SELECTOR) === null;
    return lostRows
      ? [...missing, { feature: 'result-rows', detail: RESULT_ROW_SELECTOR }]
      : missing;
  };

  const confirmLater = (previous: readonly MissingAnchor[], delayMs: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const seen = new Set(previous.map((item) => item.feature));
      const missing = findMissing();
      const confirmed = missing.filter((item) => seen.has(item.feature));
      // 複查時才消失的位置也要隔一段時間再確認一次，不必等下一批結果
      const appeared = missing.filter((item) => !seen.has(item.feature));
      options.health.setMissing(confirmed);
      // 結果列之後可能被官方換掉，趁還在頁面上時記下哪些功能確實生效
      options.health.reportWorking(
        resolveTradePageKind(options.getHref()),
        findWorkingFeatures(doc),
      );
      timer = null;
      if (appeared.length > 0) return confirmLater(missing, CONFIRM_DELAY_MS);
      if (confirmed.length === 0) return;
      const nextDelay =
        delayMs < RECHECK_DELAY_MS ? RECHECK_DELAY_MS : Math.min(delayMs * 2, MAX_RECHECK_DELAY_MS);
      confirmLater(confirmed, nextDelay);
    }, delayMs);
  };
  const check = () => confirmLater(findMissing(), CONFIRM_DELAY_MS);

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

  return {
    check,
    stop() {
      stops.forEach((stop) => stop());
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
