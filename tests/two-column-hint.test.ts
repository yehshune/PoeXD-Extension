// @vitest-environment happy-dom
// @vitest-environment-options {"url": "https://www.pathofexile.com/trade2/search/poe2/Standard"}
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installTwoColumnHint,
  TWO_COLUMN_HINT_CLASS,
} from '@/entrypoints/content/logic/two-column-hint';
import { resetI18nStateForTests, setActiveDisplayLocalePreference } from '@/utils/i18n';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import { NO_ONBOARDING, type OnboardingState, type OnboardingStore } from '@/utils/onboarding';
import {
  createInMemoryPreferencesStorage,
  createPreferencesModule,
  type Preferences,
} from '@/utils/preferences';
import { setDocumentVisibility } from './helpers/document-visibility';

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
  resetI18nStateForTests();
  document.body.innerHTML = '';
  setDocumentVisibility('visible');
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const hint = () => document.querySelector<HTMLElement>(`.${TWO_COLUMN_HINT_CLASS}`);
const click = async (action: string) => {
  hint()!.querySelector<HTMLElement>(`[data-two-column-hint="${action}"]`)!.click();
  await flush();
  await flush();
};

const loadMore = () =>
  dispatchPoeEvent('poexd-fetch-response', '{"url":"/api/trade2/fetch/a","data":{}}' as never);
const search = async () => {
  dispatchPoeEvent(
    'poexd-search-result-summary',
    JSON.stringify({ searchId: 'a', total: 2, resultCount: 2, inexact: false }) as never,
  );
  loadMore();
  await flush();
};

const RESULTS = `<div class="results"><div class="row row-total"><h3>Showing 2 results</h3></div>
  <div class="resultset"><div class="row"></div></div></div>`;

async function setup({
  onboarding = {},
  hasState = true,
  prefs = {},
  width = 1500,
  getContentWidth = () => width,
  html = RESULTS,
}: {
  onboarding?: Partial<OnboardingState>;
  hasState?: boolean;
  prefs?: Partial<Preferences>;
  width?: number;
  getContentWidth?: () => number;
  html?: string;
} = {}) {
  setActiveDisplayLocalePreference('zh-TW');
  document.body.innerHTML = html;
  let state: OnboardingState = {
    tourPending: false,
    expandHintPending: false,
    ...onboarding,
  };
  if (!hasState) state = NO_ONBOARDING;
  const listeners = new Set<(next: OnboardingState) => void>();
  const store: OnboardingStore = {
    read: async () => state,
    update: async (mutate) => {
      state = mutate(state);
      listeners.forEach((listener) => listener(state));
      return state;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const outcome = await createPreferencesModule('poe2', createInMemoryPreferencesStorage(prefs));
  if (!outcome.ok) throw new Error('preferences');
  const installed = installTwoColumnHint({
    preferences: outcome.value,
    store,
    getContentWidth,
  });
  // 偏好由 content runtime 推送
  const unsubscribe = outcome.value.subscribe(() => installed.refresh());
  stop = () => {
    unsubscribe();
    installed.dispose();
  };
  await flush();
  return { preferences: outcome.value, store, read: () => state };
}

describe('installTwoColumnHint', () => {
  it('有結果且視窗夠寬時提示，試用後可以還原', async () => {
    const { preferences, read } = await setup();
    expect(document.querySelector('.row-total')!.nextElementSibling).toBe(hint());

    await click('try');
    expect(preferences.read().enableTwoColumnLayout).toBe(true);
    expect(read().twoColumnHintDone).toBe(true);
    expect(hint()?.textContent).toContain('已改成雙欄');

    await click('restore');
    expect(preferences.read().enableTwoColumnLayout).toBe(false);
    expect(hint()).toBeNull();
  });

  it('可以一併收起頂部，還原時一起恢復', async () => {
    const { preferences } = await setup();
    await click('try');
    await click('hideHeader');
    expect(preferences.read().enableAutoHideOfficialHeader).toBe(true);
    expect(hint()?.textContent).toContain('滑鼠移到上方的 Logo');

    await click('restore');
    expect(preferences.read()).toMatchObject({
      enableTwoColumnLayout: false,
      enableAutoHideOfficialHeader: false,
    });
    expect(hint()).toBeNull();
  });

  it('原本就收起頂部時不再問，還原也不會動到', async () => {
    const { preferences } = await setup({ prefs: { enableAutoHideOfficialHeader: true } });
    await click('try');
    expect(hint()!.querySelector('[data-two-column-hint="hideHeader"]')).toBeNull();
    await click('restore');
    expect(preferences.read().enableAutoHideOfficialHeader).toBe(true);
  });

  it('保留或不用之後就不再出現', async () => {
    const { preferences } = await setup();
    await click('try');
    await click('keep');
    expect(hint()).toBeNull();
    expect(preferences.read().enableTwoColumnLayout).toBe(true);

    stop?.();
    const declined = await setup();
    const toasts: string[] = [];
    const stopToast = listenPoeEvent('poexd-toast', ({ message }) => toasts.push(message));
    await click('decline');
    stopToast();
    expect(hint()).toBeNull();
    expect(toasts).toEqual(['想用雙欄時，到系統設定的「頁面版面」打開。']);
    expect(declined.read().twoColumnHintDone).toBe(true);
    expect(declined.preferences.read().enableTwoColumnLayout).toBe(false);
  });

  it.each([
    ['還沒有引導狀態', { hasState: false }],
    ['已經回答過', { onboarding: { twoColumnHintDone: true } }],
    ['已經提示過三次搜尋', { onboarding: { twoColumnHintSearches: 3 } }],
    ['首次使用卡片還開著', { onboarding: { tourPending: true } }],
    ['已經是雙欄', { prefs: { enableTwoColumnLayout: true } }],
    ['視窗太窄', { width: 900 }],
    ['還沒有結果', { html: '<div class="results"></div>' }],
  ])('%s時不提示', async (_name, options) => {
    await setup(options);
    expect(hint()).toBeNull();
  });

  it('自己開過雙欄就算看過，關掉後不再提示', async () => {
    const { preferences, read } = await setup({ prefs: { enableTwoColumnLayout: true } });
    expect(read().twoColumnHintDone).toBe(true);
    await preferences.update({ enableTwoColumnLayout: false });
    await flush();
    expect(hint()).toBeNull();
  });

  it('官方清空結果時一起收起', async () => {
    await setup();
    dispatchPoeEvent('poexd-results-cleared');
    expect(hint()).toBeNull();
  });

  it('在其他分頁回答過就收起', async () => {
    const { store } = await setup();
    expect(hint()).not.toBeNull();
    await store.update((state) => ({ ...state, twoColumnHintDone: true }));
    expect(hint()).toBeNull();
  });

  it('側邊欄收合時不必等首次使用卡片，展開看到卡片時先收起', async () => {
    await setup({ onboarding: { tourPending: true } });
    dispatchPoeEvent('poexd-sidebar-collapsed-changed', true);
    expect(hint()).not.toBeNull();

    dispatchPoeEvent('poexd-sidebar-collapsed-changed', false);
    expect(hint()).toBeNull();
  });

  it('同一次搜尋只算一次，第三次仍沒回答，下次搜尋就不再出現', async () => {
    const { read } = await setup();
    dispatchPoeEvent('poexd-sidebar-collapsed-changed', true);
    await flush();
    expect(read().twoColumnHintSearches).toBe(1);

    await search();
    await search();
    expect(read().twoColumnHintSearches).toBe(3);
    expect(hint()).not.toBeNull();

    await search();
    expect(hint()).toBeNull();
    expect(read().twoColumnHintSearches).toBe(3);
  });

  it('試用後的「保留／還原」最多跟著三次搜尋出現，之後視為保留', async () => {
    const { preferences } = await setup();
    await click('try');
    for (const isShown of [true, true, false, false]) {
      await search();
      expect(hint() !== null).toBe(isShown);
    }
    expect(preferences.read().enableTwoColumnLayout).toBe(true);
  });

  it('同一次搜尋載入更多結果時不重算版面也不重建提示，官方重畫標題後補回', async () => {
    const getContentWidth = vi.fn(() => 1500);
    await setup({ getContentWidth });
    await search();
    const measured = getContentWidth.mock.calls.length;
    const button = hint()!.querySelector('button');
    loadMore();
    await flush();
    expect(getContentWidth).toHaveBeenCalledTimes(measured);
    expect(hint()!.querySelector('button')).toBe(button);

    hint()!.remove();
    loadMore();
    await flush();
    expect(hint()).not.toBeNull();
  });

  it('原本太窄，收合側邊欄或放大視窗後，載入更多結果就會提示', async () => {
    const getContentWidth = vi.fn(() => 900);
    await setup({ getContentWidth });
    await search();
    expect(hint()).toBeNull();

    getContentWidth.mockReturnValue(1500);
    loadMore();
    await flush();
    expect(hint()).not.toBeNull();
  });

  it('沒有結果或在背景分頁的搜尋不算看過「保留／還原」，收起頂部後重新計算', async () => {
    await setup();
    await click('try');
    const results = document.body.innerHTML;
    for (let i = 0; i < 4; i += 1) {
      document.body.innerHTML = '<div class="results"></div>';
      await search();
    }
    document.body.innerHTML = results;
    hint()!.remove();
    setDocumentVisibility('hidden');
    await search();
    await search();
    setDocumentVisibility('visible');
    expect(hint()).not.toBeNull();

    await click('hideHeader');
    for (const isShown of [true, true, false]) {
      await search();
      expect(hint() !== null).toBe(isShown);
    }
  });

  it('在背景分頁畫出來的提示，切到該分頁才計次', async () => {
    setDocumentVisibility('hidden');
    const { read } = await setup();
    expect(hint()).not.toBeNull();
    expect(read().twoColumnHintSearches).toBeUndefined();

    setDocumentVisibility('visible');
    setDocumentVisibility('hidden');
    setDocumentVisibility('visible');
    await flush();
    expect(read().twoColumnHintSearches).toBe(1);
  });
});
