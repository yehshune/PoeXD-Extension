// @vitest-environment happy-dom
import { ConfigProvider } from 'reka-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import FilterPane from '@/components/sidebar/FilterPane.vue';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import { DEFAULT_PREFERENCES, getPreferences, type Preferences } from '@/utils/preferences';
import { mockModsData } from './helpers/mock-mods-data';
import { flushPromises } from './helpers/vue-test';

vi.mock('@/utils/preferences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/preferences')>()),
  getPreferences: vi.fn(),
}));

describe('詞綴選擇器：選類別時同時套用到官方道具過濾', () => {
  let app: App | undefined;
  let host: HTMLElement;
  let stored: Preferences;
  let synced: string[];
  let stopListening: () => void;
  const update = vi.fn(async (changes: Partial<Preferences>) => {
    stored = { ...stored, ...changes };
    return { ok: true as const, changed: true };
  });

  const query = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
  const checkbox = () => query('[data-filter-action="toggle-sync-official-category"]');
  const syncIcon = () => query('[data-filter-action="sync-official-category"]');

  const mount = async () => {
    host = document.createElement('div');
    document.body.append(host);
    app = createApp(() =>
      h(ConfigProvider, { scrollBody: false }, () => [h(FilterPane, { isOpen: true })]),
    );
    app.mount(host);
    await flushPromises();
    dispatchPoeEvent('poexd-equipment-type-changed', { type: 'helmet' });
    await vi.waitFor(() =>
      expect(query('[data-filter-action="open-type-dialog"]')?.textContent?.trim()).toBe('頭盔'),
    );
  };

  const openMenu = async () => {
    query('[data-filter-action="open-type-dialog"]')!.click();
    await vi.waitFor(() => expect(checkbox()).not.toBeNull());
  };

  const pick = async (title: string) => {
    const option = await vi.waitFor(() => {
      const button = query(`button[title="${title}"]`);
      expect(button).not.toBeNull();
      return button!;
    });
    option.click();
    await vi.waitFor(() => expect(checkbox()).toBeNull());
  };

  beforeEach(() => {
    mockModsData({
      life: [{ id: 'stat_1', level: '1', types: ['body-armour', 'helmet', 'boots'] }],
    });
    stored = { ...DEFAULT_PREFERENCES };
    synced = [];
    update.mockClear();
    vi.mocked(getPreferences).mockImplementation(async () => ({
      ok: true,
      value: {
        read: () => stored,
        update,
        subscribe: (listener) => {
          listener(stored);
          return () => {};
        },
      },
    }));
    stopListening = listenPoeEvent('poexd-set-official-category', ({ option }) => {
      synced.push(option);
    });
  });

  afterEach(() => {
    stopListening();
    app?.unmount();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('預設不動官方表單，只在類別不同時提供單次同步圖示', async () => {
    await mount();
    expect(syncIcon()).toBeNull();

    await openMenu();
    expect(checkbox()?.getAttribute('data-state')).toBe('unchecked');
    await pick('胸甲');
    expect(synced).toEqual([]);

    expect(syncIcon()?.getAttribute('aria-label')).toContain('胸甲');
    syncIcon()!.click();
    await nextTick();
    expect(synced).toEqual(['armour.chest']);
    expect(syncIcon()).toBeNull();
  });

  it('勾選後記住，選類別即套用；重新開啟仍維持勾選', async () => {
    await mount();
    await openMenu();
    checkbox()!.click();
    await flushPromises();
    expect(update).toHaveBeenCalledWith({ syncOfficialCategoryOnSelect: true });
    expect(synced).toEqual([]);

    await pick('胸甲');
    expect(synced).toEqual(['armour.chest']);
    expect(syncIcon()).toBeNull();

    app!.unmount();
    host.remove();
    await mount();
    await openMenu();
    expect(checkbox()?.getAttribute('data-state')).toBe('checked');
  });

  it('偏好載入前勾選、補寫期間又取消時，以最後一次操作為準', async () => {
    let listener: (snapshot: Preferences) => void = () => {};
    let finishLoading: (outcome: Awaited<ReturnType<typeof getPreferences>>) => void = () => {};
    let finishFirstSave: () => void = () => {};
    vi.mocked(getPreferences).mockImplementation(
      () => new Promise((resolve) => (finishLoading = resolve)),
    );
    update.mockImplementationOnce(async (changes) => {
      await new Promise<void>((resolve) => (finishFirstSave = resolve));
      stored = { ...stored, ...changes };
      return { ok: true as const, changed: true };
    });
    await mount();
    await openMenu();
    checkbox()!.click();
    finishLoading({
      ok: true,
      value: {
        read: () => stored,
        update,
        subscribe: (next) => {
          listener = next;
          return () => {};
        },
      },
    });
    await flushPromises();
    checkbox()!.click();
    await flushPromises();
    expect(update).toHaveBeenLastCalledWith({ syncOfficialCategoryOnSelect: false });

    listener({ ...DEFAULT_PREFERENCES, syncOfficialCategoryOnSelect: false });
    finishFirstSave();
    await flushPromises();
    expect(checkbox()?.getAttribute('data-state')).toBe('unchecked');
  });
});
