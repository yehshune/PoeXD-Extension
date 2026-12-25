import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  NO_ONBOARDING,
  ONBOARDING_STORAGE_KEY,
  createInstallOnboardingState,
  createOnboardingStore,
  createUpdateOnboardingState,
  dismissUpdate,
  finishWelcome,
  markExpandHintSeen,
  markMarketAnswered,
  countTwoColumnHintSearch,
  markTwoColumnHintDone,
  shouldOfferTwoColumn,
  parseOnboardingState,
  shouldOfferMarketTranslation,
  type OnboardingStorageArea,
} from '@/utils/onboarding';

function createArea(initial: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = structuredClone(initial);
  const listeners = new Set<(changes: Record<string, unknown>) => void>();
  const area: OnboardingStorageArea & { values: Record<string, unknown> } = {
    values,
    async get(keys) {
      return Object.fromEntries(keys.filter((k) => k in values).map((k) => [k, values[k]]));
    },
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(values, structuredClone(items));
      listeners.forEach((listener) => listener(items));
    }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return area;
}

describe('createInstallOnboardingState', () => {
  it('creates the welcome card and expand hint only for a fresh install', () => {
    expect(createInstallOnboardingState('install', '1.5.0')).toEqual({
      tourPending: true,
      expandHintPending: true,
      lastSeenVersion: '1.5.0',
    });
  });

  it.each(['update', 'chrome_update', 'shared_module_update'])(
    'returns null for %s so existing users never see onboarding',
    (reason) => {
      expect(createInstallOnboardingState(reason, '1.5.0')).toBeNull();
    },
  );
});

describe('createUpdateOnboardingState', () => {
  it('creates pending update notice without expand hint dot when version changes', () => {
    expect(
      createUpdateOnboardingState({
        reason: 'update',
        version: '1.6.1',
        previousVersion: '1.6.0',
      }),
    ).toEqual({
      tourPending: false,
      expandHintPending: false,
      updatePending: true,
      lastSeenVersion: '1.6.1',
      highlightsSinceVersion: '1.6.0',
    });
  });

  it('remembers the version the user upgraded from for release highlights', () => {
    expect(
      createUpdateOnboardingState({
        reason: 'update',
        version: '1.13.0',
        previousVersion: '1.11.0',
        current: { tourPending: false, expandHintPending: false, lastSeenVersion: '1.11.0' },
      }),
    ).toMatchObject({ updatePending: true, highlightsSinceVersion: '1.11.0' });
  });

  it('records the two-column choice even when the version did not change', () => {
    const reload = { reason: 'update', version: '2.0.0', previousVersion: '2.0.0' };
    const current = { tourPending: false, expandHintPending: false, lastSeenVersion: '2.0.0' };
    expect(createUpdateOnboardingState({ ...reload, current, twoColumnChosen: true })).toEqual({
      ...current,
      twoColumnHintDone: true,
    });
    expect(createUpdateOnboardingState({ ...reload, current })).toBeNull();
    expect(
      createUpdateOnboardingState({
        ...reload,
        current: { ...current, twoColumnHintDone: true },
        twoColumnChosen: true,
      }),
    ).toBeNull();
    // 還沒有狀態的舊使用者本來就不提示，不建立新的記錄
    expect(createUpdateOnboardingState({ ...reload, twoColumnChosen: true })).toBeNull();
  });

  it('keeps the oldest unseen version when the previous notice was not dismissed', () => {
    const pending = {
      tourPending: false,
      expandHintPending: false,
      updatePending: true,
      lastSeenVersion: '1.12.0',
      highlightsSinceVersion: '1.11.0',
    };
    expect(
      createUpdateOnboardingState({
        reason: 'update',
        version: '1.13.0',
        previousVersion: '1.12.0',
        current: pending,
      }),
    ).toMatchObject({ highlightsSinceVersion: '1.11.0', lastSeenVersion: '1.13.0' });

    // 舊版狀態沒有起始版本又尚未關閉：不知道從哪版開始，交由顯示端列出所有系列
    const legacy = createUpdateOnboardingState({
      reason: 'update',
      version: '1.13.0',
      previousVersion: '1.12.0',
      current: {
        tourPending: false,
        expandHintPending: false,
        updatePending: true,
        lastSeenVersion: '1.12.0',
      },
    });
    expect(legacy?.updatePending).toBe(true);
    expect(legacy).not.toHaveProperty('highlightsSinceVersion');
  });

  it('does not list shared highlights again after the notice was dismissed on one game', () => {
    expect(
      createUpdateOnboardingState({
        reason: 'update',
        version: '2.1.0',
        previousVersion: '2.0.0',
        current: {
          tourPending: false,
          expandHintPending: false,
          updatePending: true,
          updateDismissedOn: 'poe1',
          lastSeenVersion: '2.0.0',
          highlightsSinceVersion: '1.17.1',
        },
      }),
    ).toEqual({
      tourPending: false,
      expandHintPending: false,
      updatePending: true,
      lastSeenVersion: '2.1.0',
      highlightsSinceVersion: '2.0.0',
    });
  });

  it('keeps the notice for the other game only when it still has unseen game-specific highlights', () => {
    const updated = createUpdateOnboardingState({
      reason: 'update',
      version: '1.18.0',
      previousVersion: '1.17.1',
    })!;
    const onPoe1 = dismissUpdate(updated, { dismissedOn: 'poe1', otherVersionPending: true });
    expect(onPoe1).toMatchObject({ updatePending: true, updateDismissedOn: 'poe1' });
    expect(parseOnboardingState({ ...onPoe1 }).updateDismissedOn).toBe('poe1');
    // 同一版本重複關閉（例如多個分頁同時關閉）維持原狀，不誤清另一版本的提示
    expect(dismissUpdate(onPoe1, { dismissedOn: 'poe1', otherVersionPending: true })).toBe(onPoe1);
    // 第二次關閉（另一版本）整個結束
    expect(dismissUpdate(onPoe1, { dismissedOn: 'poe2', otherVersionPending: true })).toEqual({
      tourPending: false,
      expandHintPending: false,
      lastSeenVersion: '1.18.0',
    });
    expect(
      dismissUpdate(updated, { dismissedOn: 'poe2', otherVersionPending: false }),
    ).not.toHaveProperty('updatePending');
    // 無效值或提示已關閉時不保留
    expect(parseOnboardingState({ ...updated, updateDismissedOn: 'poe3' })).not.toHaveProperty(
      'updateDismissedOn',
    );
    expect(
      parseOnboardingState({ ...updated, updatePending: false, updateDismissedOn: 'poe1' }),
    ).not.toHaveProperty('updateDismissedOn');
  });

  it('clears the highlight range when the update notice is dismissed', () => {
    const updated = createUpdateOnboardingState({
      reason: 'update',
      version: '1.13.0',
      previousVersion: '1.11.0',
    })!;
    expect(dismissUpdate(updated)).not.toHaveProperty('highlightsSinceVersion');
    expect(
      parseOnboardingState({ ...updated, highlightsSinceVersion: '1.11.0' }).highlightsSinceVersion,
    ).toBe('1.11.0');
  });

  it('returns null for non-update reasons or same-version dev reloads', () => {
    expect(
      createUpdateOnboardingState({
        reason: 'install',
        version: '1.6.1',
        previousVersion: '1.6.0',
      }),
    ).toBeNull();
    expect(
      createUpdateOnboardingState({ reason: 'update', version: '1.6.1', previousVersion: '1.6.1' }),
    ).toBeNull();
    expect(
      createUpdateOnboardingState({
        reason: 'update',
        version: '1.6.1',
        current: { tourPending: false, expandHintPending: false, lastSeenVersion: '1.6.1' },
      }),
    ).toBeNull();
  });

  it('keeps tourPending without stacking updatePending if user has not dismissed first-install tour', () => {
    expect(
      createUpdateOnboardingState({
        reason: 'update',
        version: '1.6.1',
        previousVersion: '1.6.0',
        current: { tourPending: true, expandHintPending: true, lastSeenVersion: '1.6.0' },
      }),
    ).toEqual({
      tourPending: true,
      expandHintPending: false,
      lastSeenVersion: '1.6.1',
    });
  });
});

describe('parseOnboardingState', () => {
  it('treats a missing or malformed record as no onboarding', () => {
    expect(parseOnboardingState(undefined)).toBe(NO_ONBOARDING);
    expect(parseOnboardingState({ tourPending: 'yes' })).toBe(NO_ONBOARDING);
    expect(parseOnboardingState([])).toBe(NO_ONBOARDING);
  });

  it('keeps valid flags and an optional version', () => {
    expect(
      parseOnboardingState({
        tourPending: false,
        expandHintPending: true,
        lastSeenVersion: '1',
      }),
    ).toEqual({ tourPending: false, expandHintPending: true, lastSeenVersion: '1' });
    expect(
      parseOnboardingState({
        tourPending: false,
        expandHintPending: false,
        updatePending: true,
        lastSeenVersion: '1.6.1',
      }),
    ).toEqual({
      tourPending: false,
      expandHintPending: false,
      updatePending: true,
      lastSeenVersion: '1.6.1',
    });
  });

  it('reads the legacy welcomePending flag as tourPending', () => {
    expect(parseOnboardingState({ welcomePending: true, expandHintPending: false })).toEqual({
      tourPending: true,
      expandHintPending: false,
    });
    expect(
      parseOnboardingState({ tourPending: false, welcomePending: true, expandHintPending: false }),
    ).toEqual({ tourPending: false, expandHintPending: false });
  });
});

describe('state transitions', () => {
  it('returns new objects without mutating the input', () => {
    const initial = createInstallOnboardingState('install', '1.5.0')!;
    const dismissed = finishWelcome(initial);
    const seen = markExpandHintSeen(initial);
    expect(initial.tourPending).toBe(true);
    expect(initial.expandHintPending).toBe(true);
    expect(dismissed).toMatchObject({ tourPending: false, expandHintPending: true });
    expect(seen).toMatchObject({ tourPending: true, expandHintPending: false });

    const updated = createUpdateOnboardingState({
      reason: 'update',
      version: '1.6.1',
      previousVersion: '1.6.0',
    })!;
    expect(updated.updatePending).toBe(true);
    expect(dismissUpdate(updated)).toEqual({
      tourPending: false,
      expandHintPending: false,
      lastSeenVersion: '1.6.1',
    });
  });
});

describe('shouldOfferMarketTranslation', () => {
  it('offers on the international English site with a Chinese display locale', () => {
    expect(
      shouldOfferMarketTranslation({ hostname: 'www.pathofexile.com', displayLocale: 'zh-TW' }),
    ).toBe(true);
    expect(
      shouldOfferMarketTranslation({
        hostname: 'www.pathofexile.com',
        displayLocale: 'auto',
        browserLocale: 'zh-CN',
      }),
    ).toBe(true);
  });

  it('does not offer on localized or regional sites, or for non-Chinese locales', () => {
    expect(
      shouldOfferMarketTranslation({ hostname: 'pathofexile.tw', displayLocale: 'zh-TW' }),
    ).toBe(false);
    expect(
      shouldOfferMarketTranslation({ hostname: 'jp.pathofexile.com', displayLocale: 'zh-TW' }),
    ).toBe(false);
    expect(
      shouldOfferMarketTranslation({ hostname: 'www.pathofexile.com', displayLocale: 'en' }),
    ).toBe(false);
  });
});

describe('createOnboardingStore', () => {
  it('persists transitions for fresh-install users', async () => {
    const area = createArea({
      [ONBOARDING_STORAGE_KEY]: createInstallOnboardingState('install', '1.5.0'),
    });
    const store = createOnboardingStore(area);
    await store.update(finishWelcome);
    expect(area.values[ONBOARDING_STORAGE_KEY]).toMatchObject({
      tourPending: false,
      expandHintPending: true,
      lastSeenVersion: '1.5.0',
    });
  });

  it('never creates a record for users without onboarding state', async () => {
    const area = createArea();
    const store = createOnboardingStore(area);
    await expect(store.update(finishWelcome)).resolves.toBe(NO_ONBOARDING);
    await store.update(markExpandHintSeen);
    expect(area.set).not.toHaveBeenCalled();
  });

  it('skips writes when nothing changes', async () => {
    const area = createArea({
      [ONBOARDING_STORAGE_KEY]: { tourPending: false, expandHintPending: false },
    });
    await createOnboardingStore(area).update(finishWelcome);
    expect(area.set).not.toHaveBeenCalled();
  });

  it('notifies subscribers only for the onboarding key', async () => {
    const area = createArea();
    const store = createOnboardingStore(area);
    const listener = vi.fn();
    store.subscribe(listener);
    await area.set({ unrelated: 1 });
    expect(listener).not.toHaveBeenCalled();
    await area.set({
      [ONBOARDING_STORAGE_KEY]: { tourPending: true, expandHintPending: false },
    });
    expect(listener).toHaveBeenCalledWith({ tourPending: true, expandHintPending: false });
  });
});

describe('background install hook', () => {
  it('registers onInstalled synchronously and writes the install state', () => {
    const source = readFileSync('entrypoints/background/index.ts', 'utf8');
    expect(source).toMatch(/browser\.runtime\.onInstalled\.addListener/);
    expect(source).toMatch(/createInstallOnboardingState\(reason/);
  });
});

describe('首次使用進度', () => {
  const pending = {
    tourPending: true,
    expandHintPending: false,
    marketAnswered: true,
    twoColumnHintSearches: 2,
    lastSeenVersion: '1.5.0',
  };

  it('更新擴充時保留卡片與雙欄提示的進度', () => {
    const update = { reason: 'update', version: '1.6.0', previousVersion: '1.5.0' };
    expect(createUpdateOnboardingState({ ...update, current: pending })).toMatchObject({
      tourPending: true,
      marketAnswered: true,
      twoColumnHintSearches: 2,
    });
    expect(
      createUpdateOnboardingState({ ...update, current: finishWelcome(pending) }),
    ).toMatchObject({ tourPending: false, twoColumnHintSearches: 2, updatePending: true });
  });

  it('回答與看過提示都會寫回儲存', async () => {
    const { marketAnswered: _, ...fresh } = pending;
    const area = createArea({ [ONBOARDING_STORAGE_KEY]: fresh });
    const store = createOnboardingStore(area);
    await store.update(markMarketAnswered);
    expect(await store.read()).toMatchObject({ marketAnswered: true });
    await store.update(countTwoColumnHintSearch);
    expect(await store.read()).toMatchObject({ twoColumnHintSearches: 3 });
    await store.update(markTwoColumnHintDone);
    expect(await store.read()).toMatchObject({ twoColumnHintDone: true });
  });

  it('更新上來的舊使用者也會看到雙欄提示，自己開關過雙欄的除外', () => {
    const update = { reason: 'update', version: '1.19.0', previousVersion: '1.18.1' };
    expect(shouldOfferTwoColumn(NO_ONBOARDING)).toBe(false);
    expect(shouldOfferTwoColumn(createUpdateOnboardingState(update)!)).toBe(true);
    expect(
      shouldOfferTwoColumn(createUpdateOnboardingState({ ...update, twoColumnChosen: true })!),
    ).toBe(false);
  });
});
