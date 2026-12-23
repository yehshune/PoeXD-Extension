// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import ThemePresetCard from '@/components/sidebar/settings/ThemePresetCard.vue';
import { THEME_PRESETS } from '@/lib/theme/theme-contract';
import { cleanupTrackedVueResources, mountVue } from './helpers/vue-test';

describe('ThemePresetCard', () => {
  afterEach(() => cleanupTrackedVueResources());

  it('previews the card theme with its own color scheme, independent of the active theme', () => {
    const { container } = mountVue(ThemePresetCard, {
      props: {
        themeId: 'warm-parchment',
        label: '暖米紙色',
        values: THEME_PRESETS['warm-parchment'],
        selected: false,
      },
    });
    const preview = container.querySelector<HTMLElement>('[data-poexd-theme="warm-parchment"]')!;
    expect(preview.getAttribute('data-poexd-color-scheme')).toBe('light');
    expect(preview.style.getPropertyValue('--primary')).toBe(
      THEME_PRESETS['warm-parchment'].primary,
    );
    expect(container.querySelector('button')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('feeds the saved colors into the custom theme preview and emits select on click', () => {
    const onSelect = vi.fn();
    const { container } = mountVue(ThemePresetCard, {
      props: {
        themeId: 'custom',
        label: '自訂',
        values: { ...THEME_PRESETS.ledger, primary: '#ff8800' },
        selected: true,
        onSelect,
      },
    });
    const preview = container.querySelector<HTMLElement>('[data-poexd-theme="custom"]')!;
    expect(preview.getAttribute('data-poexd-color-scheme')).toBe('dark');
    expect(preview.style.getPropertyValue('--primary')).toBe('#ff8800');

    const card = container.querySelector<HTMLButtonElement>('button')!;
    expect(card.getAttribute('aria-pressed')).toBe('true');
    card.click();
    expect(onSelect).toHaveBeenCalledOnce();
  });
});
