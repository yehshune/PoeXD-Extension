import {
  onScopeDispose,
  onWatcherCleanup,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue';
import type { LiveSearchHitTracker } from '@/entrypoints/content/logic/live-search-hit-tracker';
import { t } from '@/utils/i18n';
import { formatRateLimitAge } from '@/utils/rate-limit-format';

/** 剛命中的列維持亮起的時間 */
export const FRESH_HIT_MS = 6_000;
/** 「幾分鐘前命中」的更新頻率 */
const AGE_TICK_MS = 15_000;

/** 訂閱各連線的最近命中時間，並提供會隨時間更新的文字與「剛命中」狀態 */
export function useLiveSearchHits(tracker: MaybeRefOrGetter<LiveSearchHitTracker | null>) {
  const hits = shallowRef<ReadonlyMap<string, number>>(new Map());
  const nowMs = shallowRef(Date.now());
  let ageTimer: ReturnType<typeof setInterval> | null = null;
  let freshTimer: ReturnType<typeof setTimeout> | null = null;

  const tick = () => {
    nowMs.value = Date.now();
  };

  function stopTimers() {
    if (ageTimer !== null) clearInterval(ageTimer);
    if (freshTimer !== null) clearTimeout(freshTimer);
    ageTimer = null;
    freshTimer = null;
  }

  watch(
    () => toValue(tracker),
    (current) => {
      hits.value = new Map();
      stopTimers();
      if (!current) return;
      const unsubscribe = current.subscribe((next) => {
        hits.value = next;
        tick();
        if (next.size === 0) return;
        ageTimer ??= setInterval(tick, AGE_TICK_MS);
        if (freshTimer !== null) clearTimeout(freshTimer);
        freshTimer = setTimeout(tick, FRESH_HIT_MS);
      });
      onWatcherCleanup(unsubscribe);
    },
    { immediate: true },
  );

  onScopeDispose(stopTimers);

  function elapsedMs(key: string | null): number | null {
    const at = key ? hits.value.get(key) : undefined;
    return at === undefined ? null : Math.max(0, nowMs.value - at);
  }

  /** 沒有命中過時為空字串 */
  function hitLabel(key: string | null): string {
    const elapsed = elapsedMs(key);
    if (elapsed === null) return '';
    if (elapsed < 60_000) return t('liveSearch.hit.justNow');
    return t('liveSearch.hit.ago', { age: formatRateLimitAge(elapsed / 1000) });
  }

  function isFreshHit(key: string | null): boolean {
    const elapsed = elapsedMs(key);
    return elapsed !== null && elapsed < FRESH_HIT_MS;
  }

  return { hitLabel, isFreshHit };
}
