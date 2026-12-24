import { toLocalDay, type SeasonalEvent } from './seasonal-events';

const LAST_PLAYBACK_KEY = 'seasonalEffectLastPlayback';

/** 同一個節日同一天視為同一場 */
export function toDailyPlaybackId(event: SeasonalEvent, now: Date): string {
  return `${event.id}:${toLocalDay(now)}`;
}

/**
 * 取得今天的播放權：同一個節日特效在所有分頁合計一天只播一次。
 * 讀寫失敗時回傳 false，寧可不播也不要每個分頁都播。
 */
export async function claimDailySeasonalPlayback(
  event: SeasonalEvent,
  now: Date,
): Promise<boolean> {
  const playback = toDailyPlaybackId(event, now);
  try {
    const stored = await chrome.storage.local.get(LAST_PLAYBACK_KEY);
    if (stored[LAST_PLAYBACK_KEY] === playback) return false;
    await chrome.storage.local.set({ [LAST_PLAYBACK_KEY]: playback });
    return true;
  } catch {
    return false;
  }
}
