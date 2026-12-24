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

describe('詞綴選擇器：官方沒選類別時沿用上次的選擇', () => {
  let app: App | undefined;
  let stored: Preferences;
  let official: string | null;
  let stopListening: () => void;
  const update = vi.fn(async (changes: Partial<Preferences>) => {
    stored = { ...stored, ...changes };
    return { ok: true as const, changed: true };
  });

  const query = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
  const typeLabel = () => query('[data-filter-action="open-type-dialog"]')?.textContent?.trim();
  const prompt = () => query('[data-slot="affix-type-required"]');

  const mount = async () => {
    const host = document.createElement('div');
    document.body.append(host);
    app = createApp(() =>
      h(ConfigProvider, { scrollBody: false }, () => [h(FilterPane, { isOpen: true })]),
    );
    app.mount(host);
    await flushPromises();
  };

  const pick = async (title: string) => {
    const option = await vi.waitFor(() => {
      const button = query(`button[title="${title}"]`);
      expect(button).not.toBeNull();
      return button!;
    });
    option.click();
    await flushPromises();
  };

  beforeEach(() => {
    mockModsData({
      life: [{ id: 'stat_1', level: '1', types: ['body-armour', 'helmet', 'boots'] }],
    });
    stored = { ...DEFAULT_PREFERENCES };
    official = null;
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
    stopListening = listenPoeEvent('poexd-request-official-category', () =>
      dispatchPoeEvent('poexd-equipment-type-changed', { type: official }),
    );
  });

  afterEach(() => {
    stopListening();
    app?.unmount();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('從沒選過時先請使用者選類別，選完記住', async () => {
    await mount();
    expect(typeLabel()).toBe('選擇物品類別');
    expect(prompt()).not.toBeNull();

    await vi.waitFor(() => expect(document.activeElement).toBe(query('[data-filter-search]')));
    query('[data-slot="affix-type-required"] button')!.click();
    await pick('鞋子');
    expect(typeLabel()).toBe('鞋子');
    expect(prompt()).toBeNull();
    expect(update).toHaveBeenCalledWith({ affixPickerType: 'boots' });
  });

  it('沿用上次的類別；官方有選時以官方為準，且不改寫記住的類別', async () => {
    stored = { ...stored, affixPickerType: 'boots' };
    await mount();
    expect(typeLabel()).toBe('鞋子');

    dispatchPoeEvent('poexd-equipment-type-changed', { type: 'helmet' });
    await nextTick();
    expect(typeLabel()).toBe('頭盔');
    expect(update).not.toHaveBeenCalled();
  });

  it('官方一開始就有選類別時，不會被上次的選擇蓋掉', async () => {
    stored = { ...stored, affixPickerType: 'boots' };
    official = 'helmet';
    await mount();
    expect(typeLabel()).toBe('頭盔');
  });

  it('官方改回「任何」時停在目前類別，之後再選同一類仍會跟著切換', async () => {
    official = 'helmet';
    await mount();
    dispatchPoeEvent('poexd-equipment-type-changed', { type: null });
    await nextTick();
    expect(typeLabel()).toBe('頭盔');

    // 面板開啟後會把焦點移到搜尋框，等它完成再開選單
    await vi.waitFor(() => expect(document.activeElement).toBe(query('[data-filter-search]')));
    query('[data-filter-action="open-type-dialog"]')!.click();
    await pick('鞋子');
    dispatchPoeEvent('poexd-equipment-type-changed', { type: 'helmet' });
    await nextTick();
    expect(typeLabel()).toBe('頭盔');
  });

  it('記住的類別已不存在時，當成沒選過', async () => {
    stored = { ...stored, affixPickerType: 'removed-type' };
    await mount();
    expect(prompt()).not.toBeNull();
  });
});
