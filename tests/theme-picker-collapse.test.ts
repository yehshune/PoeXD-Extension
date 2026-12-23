// @vitest-environment happy-dom
import { defineComponent, h, nextTick, shallowRef } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ThemeCustomColorsSettings from '@/components/sidebar/settings/ThemeCustomColorsSettings.vue';
import { provideSettingsSearch } from '@/components/sidebar/settings/settings-search';
import { cleanupTrackedVueResources, mountVue } from './helpers/vue-test';

function mountPicker() {
  const query = shallowRef('');
  const onUpdatePreferences = vi.fn();
  const Host = defineComponent({
    setup() {
      provideSettingsSearch(query);
      return () =>
        h(ThemeCustomColorsSettings, {
          theme: 'ledger',
          themeCustomOverrides: '{}',
          onUpdatePreferences,
        });
    },
  });
  const { container } = mountVue(Host);
  const find = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
  const toggle = find<HTMLButtonElement>('[data-test="theme-picker-toggle"]');
  const isShown = (element: HTMLElement) => element.style.display !== 'none';
  const cardsShown = () => isShown(find('[data-test="theme-preset-group"]'));
  const customShown = () => isShown(find('[data-settings-group="theme-custom-colors"]'));
  const search = async (text: string) => {
    query.value = text;
    await nextTick();
  };
  return { find, toggle, cardsShown, customShown, search, onUpdatePreferences };
}

describe('主題列收合', () => {
  afterEach(() => cleanupTrackedVueResources());

  it('平時只顯示目前主題，點開後卡片與自訂配色一起出現，選主題後不自動收起', async () => {
    const { find, toggle, cardsShown, customShown, onUpdatePreferences } = mountPicker();
    expect(toggle.textContent?.trim()).toBe('預設');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect([cardsShown(), customShown()]).toEqual([false, false]);

    toggle.click();
    await nextTick();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect([cardsShown(), customShown()]).toEqual([true, true]);

    find<HTMLButtonElement>('[data-custom-preset="caffeine"]').click();
    await nextTick();
    expect(onUpdatePreferences).toHaveBeenCalledWith({ theme: 'caffeine' });
    expect(cardsShown()).toBe(true);
  });

  it('搜尋主題或主題名稱時自動展開，仍可手動收起，清除搜尋後回到原本狀態', async () => {
    const { toggle, cardsShown, customShown, search } = mountPicker();
    await search('主題');
    expect([cardsShown(), customShown()]).toEqual([true, true]);

    toggle.click();
    await nextTick();
    expect([cardsShown(), customShown()]).toEqual([false, false]);

    await search('暖米紙色');
    expect([cardsShown(), customShown()]).toEqual([true, false]);

    await search('');
    expect([cardsShown(), customShown()]).toEqual([false, false]);
  });

  it('只搜到配色項目時單獨顯示自訂配色', async () => {
    const { cardsShown, customShown, search } = mountPicker();
    await search('主色');
    expect([cardsShown(), customShown()]).toEqual([false, true]);
  });
});
