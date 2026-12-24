import type { LiveSearchSourceItem } from '@/entrypoints/content/logic/live-search-sources';
import { t } from '@/utils/i18n';

/** 連線小燈：未監聽為空心，監聽中亮起，連線中與異常各有顏色 */
export type ConnectionLamp = 'off' | 'pending' | 'on' | 'error';

export function getConnectionLamp(item: LiveSearchSourceItem): ConnectionLamp {
  if (item.status === 'active') return 'on';
  if (item.status === 'error') return 'error';
  return item.pending || item.status === 'connecting' || item.status === 'reconnecting'
    ? 'pending'
    : 'off';
}

export function getConnectionStatusText(item: LiveSearchSourceItem): string {
  switch (item.status) {
    case 'connecting':
      return t('liveSearch.primary.statusConnecting');
    case 'active':
      return t('liveSearch.primary.statusActive');
    case 'reconnecting':
      return typeof item.reconnectInSeconds === 'number' && item.reconnectInSeconds > 0
        ? t('liveSearch.primary.reconnectingIn', { seconds: item.reconnectInSeconds })
        : t('liveSearch.primary.reconnecting');
    case 'error':
      return t('liveSearch.primary.statusError');
    default:
      return item.pending
        ? t('liveSearch.primary.pendingStart')
        : t('liveSearch.primary.statusIdle');
  }
}

/** 狀態與最近命中合成一行，例如「監聽中，2 分鐘前命中」 */
export function describeConnection(item: LiveSearchSourceItem, hitLabel: string): string {
  const status = getConnectionStatusText(item);
  const hit = hitLabel || (item.status === 'active' ? t('liveSearch.hit.none') : '');
  return hit ? t('liveSearch.hit.statusWithHit', { status, hit }) : status;
}
