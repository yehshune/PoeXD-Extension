// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, shallowRef } from 'vue';
import SeasonalHeaderEffect from '@/components/sidebar/seasonal/SeasonalHeaderEffect.vue';
import {
  findActiveSeasonalEvent,
  findSeasonalGreeting,
  isSeasonalEventNear,
  msUntilNextLocalDay,
  SEASONAL_EVENTS,
  type SeasonalEvent,
} from '@/utils/seasonal-events';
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

describe('換日計時', () => {
  const event: SeasonalEvent = {
    id: 'x',
    effect: 'snow',
    firstDay: '2030-01-10',
    lastDay: '2030-01-12',
  };

  it('算到當地隔天 00:00 後 1 秒', () => {
    expect(msUntilNextLocalDay(new Date(2030, 0, 1, 23, 59, 0))).toBe(61_000);
  });

  it('只有今天或明天有節日時才需要跨午夜重新要求', () => {
    expect(isSeasonalEventNear(new Date(2030, 0, 8), [event])).toBe(false);
    expect(isSeasonalEventNear(new Date(2030, 0, 9), [event])).toBe(true);
    expect(isSeasonalEventNear(new Date(2030, 0, 12), [event])).toBe(true);
    expect(isSeasonalEventNear(new Date(2030, 0, 13), [event])).toBe(false);
  });
});

describe('findSeasonalGreeting', () => {
  const winter: SeasonalEvent = {
    id: 'winter-test',
    effect: 'snow',
    firstDay: '2026-12-20',
    lastDay: '2027-01-03',
    greeting: { day: '2027-01-01', message: 'sidebar.seasonal.newYearGreeting' },
  };

  it('設定的祝賀日都落在該節日的起訖日內，否則永遠不會顯示', () => {
    for (const event of SEASONAL_EVENTS) {
      if (!event.greeting) continue;
      expect(event.greeting.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(event.firstDay <= event.greeting.day && event.greeting.day <= event.lastDay).toBe(
        true,
      );
    }
  });

  it('元旦當天才有新年祝賀，前後一天都沒有', () => {
    expect(findSeasonalGreeting(winter, new Date(2027, 0, 1, 0, 0))).toBe(
      'sidebar.seasonal.newYearGreeting',
    );
    expect(findSeasonalGreeting(winter, new Date(2027, 0, 1, 23, 59, 59))).toBe(
      'sidebar.seasonal.newYearGreeting',
    );
    expect(findSeasonalGreeting(winter, new Date(2026, 11, 31, 23, 59, 59))).toBeNull();
    expect(findSeasonalGreeting(winter, new Date(2027, 0, 2))).toBeNull();
  });

  it('沒有設定祝賀的節日不顯示文字', () => {
    const event: SeasonalEvent = {
      id: 'x',
      effect: 'snow',
      firstDay: '2030-01-01',
      lastDay: '2030-01-01',
    };
    expect(findSeasonalGreeting(event, new Date(2030, 0, 1))).toBeNull();
  });
});

type MotionListener = (event: { matches: boolean }) => void;

describe('SeasonalHeaderEffect', () => {
  const visible = shallowRef(false);
  let container: HTMLElement;
  let reducedMotion = false;
  const motionListeners = new Set<MotionListener>();
  let pageVisibility: DocumentVisibilityState = 'visible';
  let stored: Record<string, unknown> = {};

  const effect = () => container.querySelector<HTMLElement>('[data-seasonal-effect="snow"]');
  const flakeCount = () => container.querySelectorAll('[data-snowflake]').length;

  const hasSnowBank = () => container.querySelector('[data-snow-bank]') !== null;
  const replayButton = () => container.querySelector<HTMLButtonElement>('[data-seasonal-replay]');
  const greeting = () => container.querySelector<HTMLElement>('[data-seasonal-greeting]');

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
      // 比照標題列：特效、祝賀與標題同在一層
      defineComponent(
        () => () =>
          h('div', [
            h(SeasonalHeaderEffect, { visible: visible.value, besidePin: true }),
            h('span', { 'data-sidebar-header-title': '' }),
          ]),
      ),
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
      () =>
        ({
          get matches() {
            return reducedMotion;
          },
          addEventListener: (_type: string, listener: MotionListener) =>
            motionListeners.add(listener),
          removeEventListener: (_type: string, listener: MotionListener) =>
            motionListeners.delete(listener),
        }) as unknown as MediaQueryList,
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

  it('點圖示可以再下一次雪，不佔用當天自動播放的場次', async () => {
    visible.value = true;
    await mount();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(flakeCount()).toBe(0);
    const claimed = { ...stored };

    for (let round = 0; round < 2; round += 1) {
      replayButton()!.click();
      await settleUpdates();
      expect(flakeCount()).toBeGreaterThan(0);
      await vi.advanceTimersByTimeAsync(11_000);
      expect(flakeCount()).toBe(0);
    }
    expect(stored).toEqual(claimed);
    expect(replayButton()!.title).toBe('再下一次雪');
  });

  it('沒有節日時圖示不能點', async () => {
    vi.setSystemTime(AFTER);
    visible.value = true;
    await mount();
    expect(replayButton()).toBeNull();
  });

  it('系統要求減少動態效果時只顯示圖示積雪', async () => {
    reducedMotion = true;
    await mount();
    await setVisible(true);
    expect(effect()).not.toBeNull();
    expect(flakeCount()).toBe(0);
    expect(replayButton()).toBeNull();
  });

  it('頁面開著時才開啟減少動態效果，圖示隨即不能點', async () => {
    visible.value = true;
    await mount();
    expect(replayButton()).not.toBeNull();
    await vi.waitFor(() => expect(flakeCount()).toBeGreaterThan(0));

    reducedMotion = true;
    motionListeners.forEach((listener) => listener({ matches: true }));
    await nextTick();
    expect(replayButton()).toBeNull();
    // 正在下的雪也要停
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
  describe('元旦祝賀', () => {
    const NEW_YEAR = new Date(2027, 0, 1, 10);
    /** 標題的右緣（px）；祝賀量到的左緣，標題字級時是 300，退回小字時是 330 */
    let titleEnd = 100;
    beforeEach(() => {
      titleEnd = 100;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        if (!this.hasAttribute('data-seasonal-greeting')) return { left: 0 } as DOMRect;
        return { left: this.style.fontSize.includes('caption') ? 330 : 300 } as DOMRect;
      });
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.hasAttribute('data-sidebar-header-title') ? titleEnd : 0;
      });
    });

    const isGreetingShown = () => {
      const element = greeting();
      return !!element && !element.classList.contains('invisible');
    };

    it('元旦下雪時一起顯示「新年快樂」，雪停後一起消失', async () => {
      vi.setSystemTime(NEW_YEAR);
      visible.value = true;
      await mount();
      expect(flakeCount()).toBeGreaterThan(0);
      expect(isGreetingShown()).toBe(true);
      expect(greeting()?.textContent?.trim()).toBe('新年快樂');
      expect(greeting()?.classList.contains('pointer-events-none')).toBe(true);

      await vi.advanceTimersByTimeAsync(12_000);
      await nextTick();
      expect(flakeCount()).toBe(0);
      expect(greeting()).toBeNull();
    });

    it('同一天其他分頁或再次展開都不會再出現', async () => {
      vi.setSystemTime(NEW_YEAR);
      visible.value = true;
      await mount();
      await vi.advanceTimersByTimeAsync(12_000);

      await setVisible(false);
      await setVisible(true);
      expect(greeting()).toBeNull();

      await mount();
      expect(greeting()).toBeNull();
    });

    it('元旦點圖示重播時，祝賀也再出現一次', async () => {
      vi.setSystemTime(NEW_YEAR);
      visible.value = true;
      await mount();
      await vi.advanceTimersByTimeAsync(12_000);
      expect(greeting()).toBeNull();

      replayButton()!.click();
      await settleUpdates();
      expect(isGreetingShown()).toBe(true);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(greeting()).toBeNull();
    });

    it('分頁開在前景跨過午夜進入元旦時，換日後播放並顯示祝賀', async () => {
      vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 50));
      stored = { seasonalEffectLastPlayback: 'winter-2026:2026-12-31' };
      visible.value = true;
      await mount();
      expect(flakeCount()).toBe(0);

      await vi.advanceTimersByTimeAsync(15_000);
      await nextTick();
      expect(flakeCount()).toBeGreaterThan(0);
      expect(isGreetingShown()).toBe(true);
    });

    it('12/31 與 1/2 照常下雪，但沒有祝賀', async () => {
      for (const day of [new Date(2026, 11, 31, 10), new Date(2027, 0, 2, 10)]) {
        vi.setSystemTime(day);
        visible.value = true;
        await mount();
        expect(flakeCount()).toBeGreaterThan(0);
        expect(greeting()).toBeNull();
      }
    });

    it('標題較長、放不下大字時改用小字', async () => {
      vi.setSystemTime(NEW_YEAR);
      titleEnd = 320;
      visible.value = true;
      await mount();
      expect(isGreetingShown()).toBe(true);
      expect(greeting()?.style.fontSize).toContain('caption');
    });

    it('側邊欄太窄、會碰到標題時不顯示', async () => {
      vi.setSystemTime(NEW_YEAR);
      titleEnd = 340;
      visible.value = true;
      await mount();
      expect(flakeCount()).toBeGreaterThan(0);
      expect(greeting()).not.toBeNull();
      expect(isGreetingShown()).toBe(false);
    });

    it('系統要求減少動態效果時沒有雪，也沒有祝賀', async () => {
      vi.setSystemTime(NEW_YEAR);
      reducedMotion = true;
      visible.value = true;
      await mount();
      expect(greeting()).toBeNull();
    });
  });
});
