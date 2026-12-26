// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { useLiveSearchHits } from '@/components/sidebar/live-search/useLiveSearchHits';
import {
  createLiveSearchHitTracker,
  FRESH_HIT_MS,
  type LiveSearchHitTracker,
} from '@/entrypoints/content/logic/live-search-hit-tracker';
import {
  createLiveSearchResultDisplay,
  RESULT_FRESH_ATTR,
} from '@/entrypoints/content/logic/live-search-result-display';
import { resetI18nStateForTests } from '@/utils/i18n';
import { flushPromises, runInScope } from './helpers/vue-test';

const NOW = new Date('2026-12-24T19:00:00Z').getTime();

beforeEach(() => {
  resetI18nStateForTests('zh-TW');
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('createLiveSearchHitTracker', () => {
  it('訂閱時先送出目前紀錄，之後每次命中送出新的 Map', () => {
    const tracker = createLiveSearchHitTracker();
    tracker.record('a', 100);
    const before = tracker.read();
    const listener = vi.fn();
    const unsubscribe = tracker.subscribe(listener);
    expect(listener).toHaveBeenLastCalledWith(new Map([['a', 100]]));

    tracker.record('a', 200);
    expect(listener).toHaveBeenLastCalledWith(new Map([['a', 200]]));
    expect(before.get('a')).toBe(100);

    unsubscribe();
    tracker.record('b', 300);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('單一監聽者拋錯不影響其他監聽者', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tracker = createLiveSearchHitTracker();
    let armed = false;
    tracker.subscribe(() => {
      if (armed) throw new Error('boom');
    });
    const healthy = vi.fn();
    tracker.subscribe(healthy);
    armed = true;
    tracker.record('a', 1);
    expect(healthy).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('useLiveSearchHits', () => {
  it('命中後由「剛剛」轉為「幾分鐘前」，亮起狀態到期後熄滅', () => {
    const tracker = createLiveSearchHitTracker();
    const { result: hits } = runInScope(() => useLiveSearchHits(tracker));
    expect(hits.hitLabel('a')).toBe('');
    expect(hits.hitLabel(null)).toBe('');

    tracker.record('a');
    expect(hits.hitLabel('a')).toBe('剛剛命中');
    expect(hits.isFreshHit('a')).toBe(true);
    expect(hits.isFreshHit('b')).toBe(false);

    vi.advanceTimersByTime(FRESH_HIT_MS);
    expect(hits.isFreshHit('a')).toBe(false);
    expect(hits.hitLabel('a')).toBe('剛剛命中');

    vi.advanceTimersByTime(2 * 60_000);
    expect(hits.hitLabel('a')).toMatch(/^2 ?分鐘?前命中$/);
  });

  it('其他連線後來的命中不會延長先前的亮起時間', () => {
    const tracker = createLiveSearchHitTracker();
    const { result: hits } = runInScope(() => useLiveSearchHits(tracker));
    tracker.record('a');
    vi.advanceTimersByTime(5_000);
    tracker.record('b');
    vi.advanceTimersByTime(FRESH_HIT_MS - 5_000);
    expect(hits.isFreshHit('a')).toBe(false);
    expect(hits.isFreshHit('b')).toBe(true);
    vi.advanceTimersByTime(5_000);
    expect(hits.isFreshHit('b')).toBe(false);
  });

  it('更換 tracker 時清掉舊紀錄並取消訂閱，scope 結束後不留計時器', async () => {
    const first = createLiveSearchHitTracker();
    first.record('a');
    const source = shallowRef<LiveSearchHitTracker | null>(first);
    const { result: hits, stop } = runInScope(() => useLiveSearchHits(source));
    expect(hits.isFreshHit('a')).toBe(true);

    source.value = createLiveSearchHitTracker();
    await flushPromises();
    expect(hits.hitLabel('a')).toBe('');
    first.record('a');
    expect(hits.hitLabel('a')).toBe('');

    source.value.record('b');
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('新結果的金線', () => {
  function renderRow(id: string): Element {
    document.body.innerHTML = `<div id="trade"><div class="results"><div class="resultset"><div class="row" data-id="${id}"><div class="left"></div></div></div></div></div>`;
    return document.querySelector('.row')!;
  }

  it('送達時標示，到期後移除', () => {
    const row = renderRow('item-1');
    const display = createLiveSearchResultDisplay();
    display.record('item-1', 'owner', 100);
    expect(row.hasAttribute(RESULT_FRESH_ATTR)).toBe(true);

    vi.advanceTimersByTime(FRESH_HIT_MS);
    expect(row.hasAttribute(RESULT_FRESH_ATTR)).toBe(false);
    display.dispose();
  });

  it('多筆結果共用一個計時器，各自到期熄滅；同一筆再次命中會重新計時', () => {
    document.body.innerHTML = `<div class="results"><div class="resultset">${['a', 'b', 'c']
      .map((id) => `<div class="row" data-id="${id}"></div>`)
      .join('')}</div></div>`;
    const fresh = () =>
      [...document.querySelectorAll<HTMLElement>(`[${RESULT_FRESH_ATTR}]`)].map(
        (row) => row.dataset.id,
      );
    const display = createLiveSearchResultDisplay();
    display.record('a', 'owner', 100);
    display.record('b', 'owner', 100);
    vi.advanceTimersByTime(2_000);
    display.record('c', 'owner', 100);
    display.record('a', 'owner', 100, 'again#a');
    expect(vi.getTimerCount()).toBe(1);
    expect(fresh()).toEqual(['a', 'b', 'c']);

    vi.advanceTimersByTime(FRESH_HIT_MS - 2_000);
    expect(fresh()).toEqual(['a', 'c']);
    vi.advanceTimersByTime(2_000);
    expect(fresh()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    display.dispose();
  });

  it('清空結果時立即移除標示與計時器', () => {
    const row = renderRow('item-1');
    const display = createLiveSearchResultDisplay();
    display.record('item-1', 'owner', 100);
    display.clear();
    expect(row.hasAttribute(RESULT_FRESH_ATTR)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    display.dispose();
  });
});
