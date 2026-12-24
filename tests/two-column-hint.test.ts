// @vitest-environment happy-dom
// @vitest-environment-options {"url": "https://www.pathofexile.com/trade2/search/poe2/Standard"}
import { afterEach, describe, expect, it } from 'vitest';
import {
  installTwoColumnHint,
  TWO_COLUMN_HINT_CLASS,
} from '@/entrypoints/content/logic/two-column-hint';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { resetI18nStateForTests, setActiveDisplayLocalePreference } from '@/utils/i18n';
import type { OnboardingState, OnboardingStore } from '@/utils/onboarding';
import {
  createInMemoryPreferencesStorage,
  createPreferencesModule,
  type Preferences,
} from '@/utils/preferences';

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
  resetI18nStateForTests();
  document.body.innerHTML = '';
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const hint = () => document.querySelector<HTMLElement>(`.${TWO_COLUMN_HINT_CLASS}`);
const click = async (action: string) => {
  hint()!.querySelector<HTMLElement>(`[data-two-column-hint="${action}"]`)!.click();
  await flush();
  await flush();
};

const RESULTS = `<div class="results"><div class="row row-total"><h3>Showing 2 results</h3></div>
  <div class="resultset"><div class="row"></div></div></div>`;

async function setup({
  onboarding = {},
  prefs = {},
  width = 1500,
  html = RESULTS,
}: {
  onboarding?: Partial<OnboardingState>;
  prefs?: Partial<Preferences>;
  width?: number;
  html?: string;
} = {}) {
  setActiveDisplayLocalePreference('zh-TW');
  document.body.innerHTML = html;
  let state: OnboardingState = {
    tourPending: false,
    expandHintPending: false,
    twoColumnHintPending: true,
    ...onboarding,
  };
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
  stop = installTwoColumnHint({
    preferences: outcome.value,
    store,
    getContentWidth: () => width,
  });
  await flush();
  return { preferences: outcome.value, store, read: () => state };
}

describe('installTwoColumnHint', () => {
  it('有結果且視窗夠寬時提示，試用後可以還原', async () => {
    const { preferences, read } = await setup();
    expect(document.querySelector('.row-total')!.nextElementSibling).toBe(hint());

    await click('try');
    expect(preferences.read().enableTwoColumnLayout).toBe(true);
    expect(read().twoColumnHintPending).toBeUndefined();
    expect(hint()?.textContent).toContain('已改成雙欄');

    await click('restore');
    expect(preferences.read().enableTwoColumnLayout).toBe(false);
    expect(hint()).toBeNull();
  });

  it('保留或不用之後就不再出現', async () => {
    const { preferences } = await setup();
    await click('try');
    await click('keep');
    expect(hint()).toBeNull();
    expect(preferences.read().enableTwoColumnLayout).toBe(true);

    stop?.();
    const declined = await setup();
    await click('decline');
    expect(hint()).toBeNull();
    expect(declined.read().twoColumnHintPending).toBeUndefined();
    expect(declined.preferences.read().enableTwoColumnLayout).toBe(false);
  });

  it.each([
    ['既有使用者', { onboarding: { twoColumnHintPending: undefined } }],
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
    expect(read().twoColumnHintPending).toBeUndefined();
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
    await store.update((state) => ({ ...state, twoColumnHintPending: undefined }));
    expect(hint()).toBeNull();
  });
});
