import { t } from '@/utils/i18n';
import {
  showPriceWatchToast,
  trackPriceWatch,
  type TrackPriceWatchPorts,
} from '@/utils/market-analytics/track-price-watch';
import { loadTradeDictionaries } from '@/utils/trade-stat-dictionary';
import { decodeTradeSearchUrl, extractQueryMetadata } from '@/utils/trade-url-codec';
import { syncSearchFormToUrl } from './criteria-overlay-manager';
import {
  injectSearchControlButton,
  readCurrentSearch,
  type CurrentSearchReadPorts,
} from './send-to-console';

const TRACK_PRICE_BUTTON_CLASS = 'poexd-track-price-btn';

export type TrackCurrentSearchPorts = CurrentSearchReadPorts & Partial<TrackPriceWatchPorts>;

const defaultReadPorts: CurrentSearchReadPorts = {
  syncSearchFormToUrl,
  decodeTradeSearchUrl,
  loadTradeDictionaries,
  extractQueryMetadata,
};

/** 把目前的官方市集搜尋加入價格追蹤；名稱沿用從條件推出的建議名稱 */
export async function trackCurrentSearchPrice(
  ports?: Partial<TrackCurrentSearchPorts>,
): Promise<void> {
  const current = await readCurrentSearch({ ...defaultReadPorts, ...ports });
  if (!current.ok) {
    (ports?.toast ?? showPriceWatchToast)(current.message, 'error');
    return;
  }
  await trackPriceWatch(current.url, current.name || undefined, ports);
}

export function cleanTrackPriceButtons(): void {
  document.querySelectorAll<HTMLElement>(`.${TRACK_PRICE_BUTTON_CLASS}`).forEach((btn) => {
    btn.remove();
  });
}

export function updateTrackPriceButtonsLocale(): void {
  document.querySelectorAll<HTMLElement>(`.${TRACK_PRICE_BUTTON_CLASS}`).forEach((btn) => {
    btn.title = t('marketAnalytics.priceWatch.track.buttonTitle');
    btn.textContent = t('marketAnalytics.priceWatch.track.action');
  });
}

export function injectTrackPriceButton(ports?: Partial<TrackCurrentSearchPorts>): void {
  // 線上搜尋主控台頁沒有一般的搜尋表單可凍結
  if (document.body?.getAttribute('data-poexd-page-role') === 'live-search-primary') {
    cleanTrackPriceButtons();
    return;
  }
  injectSearchControlButton({
    className: TRACK_PRICE_BUTTON_CLASS,
    dataAttribute: 'data-poexd-track-price',
    title: t('marketAnalytics.priceWatch.track.buttonTitle'),
    label: t('marketAnalytics.priceWatch.track.action'),
    onClick: () => trackCurrentSearchPrice(ports),
  });
}
