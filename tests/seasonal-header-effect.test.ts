// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, shallowRef } from 'vue';
import SeasonalHeaderEffect from '@/components/sidebar/seasonal/SeasonalHeaderEffect.vue';
import { findActiveSeasonalEvent, type SeasonalEvent } from '@/utils/seasonal-events';
import { trackMountedApp } from './helpers/vue-test';

const DURING = new Date(2026, 11, 25, 12);
const AFTER = new Date(2027, 0, 4, 0, 0, 1);

describe('findActiveSeasonalEvent', () => {
  it('雪景涵蓋聖誕到 2027/1/3 當天結束，1/4 起不再顯示', () => {
    expect(findActiveSeasonalEvent(DURING)?.effect).toBe('snow');
    expect(findActiveSeasonalEvent(new Date(2027, 0, 1))?.effect).toBe('snow');
    expect(findActiveSeasonalEvent(new Date(2027, 0, 3, 23, 59, 59))?.effect).toBe('snow');
    expect(findActiveSeasonalEvent(new Date(2027, 0, 4))).toBeNull();
  });

  it('年份寫死，舊版擴充隔年聖誕不會再下雪', () => {
    expect(findActiveSeasonalEvent(new Date(2027, 11, 25))).toBeNull();
  });

  it('依日期從清單挑出對應節日，起訖日都包含在內', () => {
    const events: SeasonalEvent[] = [
      { id: 'a', effect: 'snow', firstDay: '2030-01-05', lastDay: '2030-01-06' },
      { id: 'b', effect: 'snow', firstDay: '2030-02-01', lastDay: '2030-02-01' },
    ];
    expect(findActiveSeasonalEvent(new Date(2030, 0, 4, 23, 59), events)).toBeNull();
    expect(findActiveSeasonalEvent(new Date(2030, 0, 5), events)?.id).toBe('a');
    expect(findActiveSeasonalEvent(new Date(2030, 1, 1, 23, 59), events)?.id).toBe('b');
  });
});

describe('SeasonalHeaderEffect', () => {
  const visible = shallowRef(false);
  let container: HTMLElement;
  let reducedMotion = false;
  let pageVisibility: DocumentVisibilityState = 'visible';
  let stored: Record<string, unknown> = {};

  const effect = () => container.querySelector<HTMLElement>('[data-seasonal-effect="snow"]');
  const flakeCount = () => container.querySelectorAll('[data-snowflake]').length;

  const hasSnowBank = () => container.querySelector('[data-snow-bank]') !== null;

  // 播放權是非同步讀寫擴充儲存，等它完成並重新渲染
  const settleUpdates = async () => {
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
  };
  const setPageVisibility = async (state: DocumentVisibilityState) => {
    pageVisibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
    await settleUpdates();
  };

  const mount = async () => {
    container = document.createElement('div');
    document.body.append(container);
    const app = createApp(
      defineComponent(() => () => h(SeasonalHeaderEffect, { visible: visible.value })),
    );
    trackMountedApp(app, container);
    app.mount(container);
    await settleUpdates();
  };
  const setVisible = async (value: boolean) => {
    visible.value = value;
    await settleUpdates();
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: DURING });
    visible.value = false;
    reducedMotion = false;
    pageVisibility = 'visible';
    stored = {};
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (key: string) => ({ [key]: stored[key] }),
          set: async (values: Record<string, unknown>) => {
            stored = { ...stored, ...values };
          },
        },
      },
    });
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => pageVisibility);
    vi.spyOn(window, 'matchMedia').mockImplementation(
      () => ({ matches: reducedMotion }) as MediaQueryList,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('第一次展開側邊欄才下雪，播完只留圖示積雪，再次展開不重播', async () => {
    await mount();
    expect(flakeCount()).toBe(0);

    await setVisible(true);
    expect(flakeCount()).toBeGreaterThan(0);
    expect(hasSnowBank()).toBe(true);

    vi.advanceTimersByTime(11_000);
    await nextTick();
    expect(flakeCount()).toBe(0);
    expect(hasSnowBank()).toBe(false);
    expect(effect()).not.toBeNull();

    await setVisible(false);
    await setVisible(true);
    expect(flakeCount()).toBe(0);
  });

  it('所有分頁合計一天只下一場，隔天才會再下', async () => {
    visible.value = true;
    await mount();
    expect(flakeCount()).toBeGreaterThan(0);

    await mount();
    expect(effect()).not.toBeNull();
    expect(flakeCount()).toBe(0);

    vi.setSystemTime(new Date(2026, 11, 26, 9));
    await mount();
    expect(flakeCount()).toBeGreaterThan(0);
  });

  it('一直開著的分頁，隔天切回來會再下一場', async () => {
    visible.value = true;
    await mount();
    await vi.advanceTimersByTimeAsync(11_000);
    await setPageVisibility('hidden');
    await setPageVisibility('visible');
    expect(flakeCount()).toBe(0);

    await setPageVisibility('hidden');
    vi.setSystemTime(new Date(2026, 11, 26, 9));
    await setPageVisibility('visible');
    expect(flakeCount()).toBeGreaterThan(0);
  });

  it('在背景開啟的分頁不會用掉當天的場次，切過去看時才下雪', async () => {
    pageVisibility = 'hidden';
    visible.value = true;
    await mount();
    expect(flakeCount()).toBe(0);
    expect(stored).toEqual({});

    await setPageVisibility('visible');
    expect(flakeCount()).toBeGreaterThan(0);
  });

  it('讀不到擴充儲存時不下雪，只顯示圖示積雪', async () => {
    vi.stubGlobal('chrome', undefined);
    visible.value = true;
    await mount();
    expect(effect()).not.toBeNull();
    expect(flakeCount()).toBe(0);
  });

  it('下雪途中收合就直接結束', async () => {
    await mount();
    await setVisible(true);
    await setVisible(false);
    expect(flakeCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('系統要求減少動態效果時只顯示圖示積雪', async () => {
    reducedMotion = true;
    await mount();
    await setVisible(true);
    expect(effect()).not.toBeNull();
    expect(flakeCount()).toBe(0);
  });

  it('頁面開到過期後，切回分頁就移除', async () => {
    await mount();
    await setVisible(true);
    expect(effect()).not.toBeNull();

    vi.setSystemTime(AFTER);
    await setPageVisibility('visible');
    expect(effect()).toBeNull();
  });

  it('不接收滑鼠操作，也不會被輔助技術讀出', async () => {
    await mount();
    expect(effect()?.getAttribute('aria-hidden')).toBe('true');
    expect(effect()?.classList.contains('pointer-events-none')).toBe(true);
  });
});
