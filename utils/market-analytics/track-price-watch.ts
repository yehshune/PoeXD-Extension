/**
 * 「加入價格追蹤」入口（書籤選單與官方市集搜尋列共用）：解析搜尋網址、確認預設設定後交給 Background 建立。
 *
 * 會用到 i18n，刻意不從 `./index` 匯出，避免 Background 的執行期載入 i18n。
 */
import { dispatchPoeEvent, type PoeEventMap } from '../event-contracts';
import { t } from '../i18n';
import { callMarketAnalytics } from './client';
import { isMarketAnalyticsModuleEnabled } from './module-switch';
import {
  DEFAULT_PRICE_WATCH_FETCH_COUNT,
  DEFAULT_PRICE_WATCH_INTERVAL,
  normalizePriceWatchLabel,
  type CreatePriceWatchInput,
  type PriceWatch,
} from './price-watch';
import { priceWatchTargetFromUrl } from './price-watch-url';
import type { PoeVersion } from '../trade-context';

const TRACK_TOAST_DURATION_MS = 3000;

export interface TrackPriceWatchPorts {
  isModuleEnabled(version: PoeVersion): Promise<boolean>;
  confirm(message: string, title: string): Promise<boolean>;
  create(input: CreatePriceWatchInput): Promise<PriceWatch>;
  toast(message: string, tone: PoeEventMap['poexd-toast']['tone']): void;
}

type DialogWindow = { poexdConfirm?: (message: string, title?: string) => Promise<boolean> };

export const showPriceWatchToast: TrackPriceWatchPorts['toast'] = (message, tone) =>
  dispatchPoeEvent('poexd-toast', { message, tone, durationMs: TRACK_TOAST_DURATION_MS });

const defaultPorts: TrackPriceWatchPorts = {
  isModuleEnabled: (version) => isMarketAnalyticsModuleEnabled(version),
  // 側邊欄還沒掛上確認對話框時直接建立：使用者已經主動按了「加入價格追蹤」
  confirm: async (message, title) =>
    (await (window as DialogWindow).poexdConfirm?.(message, title)) ?? true,
  create: (input) => callMarketAnalytics('createPriceWatch', input),
  toast: showPriceWatchToast,
};

/**
 * 以版本預設值（只看即時購買、依通貨分開查價、10 筆、60 分鐘）建立價格追蹤。
 * 回傳建立好的追蹤；網址無效、模組關閉、使用者取消或建立失敗時回傳 undefined（皆已提示）。
 */
export async function trackPriceWatch(
  url: string,
  name: string | undefined,
  ports?: Partial<TrackPriceWatchPorts>,
): Promise<PriceWatch | undefined> {
  const resolved: TrackPriceWatchPorts = { ...defaultPorts, ...ports };
  const target = priceWatchTargetFromUrl(url);
  if (!target) {
    resolved.toast(t('marketAnalytics.priceWatch.invalidUrl'), 'error');
    return undefined;
  }
  if (!(await resolved.isModuleEnabled(target.gameVersion))) {
    resolved.toast(t('marketAnalytics.priceWatch.track.moduleOff'), 'error');
    return undefined;
  }
  const label =
    normalizePriceWatchLabel(name) ??
    t('marketAnalytics.priceWatch.untitled', { league: target.league });
  const confirmed = await resolved.confirm(
    t('marketAnalytics.priceWatch.track.confirm', {
      label,
      league: target.league,
      count: DEFAULT_PRICE_WATCH_FETCH_COUNT,
      minutes: DEFAULT_PRICE_WATCH_INTERVAL,
    }),
    t('marketAnalytics.priceWatch.track.title'),
  );
  if (!confirmed) return undefined;
  try {
    const watch = await resolved.create({ target, label });
    resolved.toast(t('marketAnalytics.priceWatch.track.added', { label: watch.label }), 'success');
    return watch;
  } catch (error) {
    resolved.toast(
      t('marketAnalytics.priceWatch.error', {
        message: error instanceof Error ? error.message : String(error),
      }),
      'error',
    );
    return undefined;
  }
}
