// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { createApp, h, nextTick, shallowRef } from 'vue';
import { ConfigProvider } from 'reka-ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FilterShortcutEditBar from '@/components/filter-shortcuts/FilterShortcutEditBar.vue';
import { getDefaultFilterShortcuts, type FilterShortcutDefinition } from '@/utils/filter-shortcuts';

const ILVL: FilterShortcutDefinition = {
  group: 'type_filters',
  field: 'ilvl',
  defaultMin: 80,
  values: { from: 75, to: 82, step: 1 },
};
const CORRUPTED: FilterShortcutDefinition = { group: 'misc_filters', field: 'corrupted' };

let cleanup: (() => void) | null = null;

afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.innerHTML = '';
});

const flush = async () => {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

async function mountEditBar(initial: FilterShortcutDefinition[] = [ILVL, CORRUPTED]) {
  const shortcuts = shallowRef<readonly FilterShortcutDefinition[]>(initial);
  const onDone = vi.fn();
  const onUpdateSticky = vi.fn();
  const iconOnly = shallowRef(false);
  const mountEl = document.createElement('div');
  const portalEl = document.createElement('div');
  document.body.append(mountEl, portalEl);
  const app = createApp({
    render: () =>
      h(ConfigProvider, { teleportTo: portalEl, scrollBody: false }, () =>
        h(FilterShortcutEditBar, {
          gameVersion: 'poe2',
          shortcuts: shortcuts.value,
          barPosition: 'bottom',
          barSticky: true,
          onUpdate: (next: FilterShortcutDefinition[]) => {
            shortcuts.value = next;
          },
          onUpdateSticky,
          iconOnly: iconOnly.value,
          onUpdateIconOnly: (next: boolean) => {
            iconOnly.value = next;
          },
          onDone,
        }),
      ),
  });
  app.mount(mountEl);
  cleanup = () => app.unmount();
  await flush();
  return { shortcuts, onDone, onUpdateSticky };
}

const byTestId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.querySelector<T>(`[data-testid="${id}"]`);
const chip = (key: string, part: 'body' | 'remove') =>
  document.querySelector<HTMLElement>(`[data-shortcut-row="${key}"] [data-fs-part="${part}"]`)!;
const typeInto = async (id: string, value: string) => {
  const input = byTestId<HTMLInputElement>(id)!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
  await nextTick();
};

describe('FilterShortcutEditBar', () => {
  it('keeps a just-added common field in place so a double click adds only one', async () => {
    const { shortcuts } = await mountEditBar([ILVL]);
    byTestId('shortcut-add-btn')!.click();
    await flush();
    const commonButtons = () => [
      ...document.querySelectorAll<HTMLButtonElement>('[data-field-group="common"] button'),
    ];
    const before = commonButtons().map((button) => button.dataset.testid);
    commonButtons()[0].click();
    await flush();
    expect(commonButtons().map((button) => button.dataset.testid)).toEqual(before);
    expect(commonButtons()[0].disabled).toBe(true);
    commonButtons()[0].click();
    await flush();
    expect(shortcuts.value).toHaveLength(2);
  });

  it('removes a shortcut from its button and restores it with undo', async () => {
    const { shortcuts } = await mountEditBar();
    expect(byTestId('shortcut-undo')).toBeNull();

    chip('type_filters.ilvl', 'remove').click();
    await flush();
    expect(shortcuts.value).toEqual([CORRUPTED]);
    expect(document.activeElement).toBe(byTestId('shortcut-done'));

    byTestId('shortcut-undo')!.click();
    await flush();
    expect(shortcuts.value).toEqual([ILVL, CORRUPTED]);
    expect(byTestId('shortcut-undo')).toBeNull();
    expect(document.activeElement).toBe(byTestId('shortcut-done'));
  });

  it('edits a numeric shortcut in its panel and rejects invalid input without saving it', async () => {
    const { shortcuts } = await mountEditBar();
    chip('type_filters.ilvl', 'body').click();
    await flush();
    expect(byTestId<HTMLInputElement>('shortcut-default-min')!.value).toBe('80');
    expect(document.activeElement).toBe(byTestId('shortcut-default-min'));
    expect(byTestId<HTMLInputElement>('shortcut-values-text')!.value).toBe('75-82');

    await typeInto('shortcut-values-text', '1-100');
    expect(byTestId('shortcut-validation-error')).not.toBeNull();
    expect(shortcuts.value[0]).toEqual(ILVL);

    await typeInto('shortcut-values-text', '1, 5, 10');
    expect(byTestId('shortcut-validation-error')).toBeNull();
    expect(shortcuts.value[0]).toMatchObject({ field: 'ilvl', values: [1, 5, 10] });
  });

  it('sets what a click applies for a yes/no shortcut', async () => {
    const { shortcuts } = await mountEditBar();
    chip('misc_filters.corrupted', 'body').click();
    await flush();
    byTestId('shortcut-boolean-default-no')!.click();
    await flush();
    expect(shortcuts.value[1]).toEqual({ ...CORRUPTED, defaultOption: 'false' });
  });

  it('adds several fields without closing the panel and disables added ones', async () => {
    const { shortcuts } = await mountEditBar();
    byTestId('shortcut-add-btn')!.click();
    await flush();
    const first = document.querySelector('[data-field-group]') as HTMLElement;
    expect(first.dataset.fieldGroup).toBe('common');

    byTestId('shortcut-browse-field-rarity')!.click();
    await flush();
    byTestId('shortcut-browse-field-quality')!.click();
    await flush();
    expect(shortcuts.value.map((item) => item.field)).toEqual([
      'ilvl',
      'corrupted',
      'rarity',
      'quality',
    ]);
    expect(byTestId<HTMLButtonElement>('shortcut-browse-field-rarity')!.disabled).toBe(true);
  });

  it('reorders with Alt and arrow keys and keeps focus on the moved button', async () => {
    const { shortcuts } = await mountEditBar();
    const body = chip('type_filters.ilvl', 'body');
    body.focus();
    body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }),
    );
    await flush();
    expect(shortcuts.value).toEqual([CORRUPTED, ILVL]);
    expect(document.activeElement).toBe(chip('type_filters.ilvl', 'body'));
  });

  it('resets to defaults with undo, and changes the sticky preference from the more menu', async () => {
    const { shortcuts, onUpdateSticky } = await mountEditBar();
    byTestId('shortcut-more')!.click();
    await flush();
    const toggle = byTestId('filter-shortcut-sticky-toggle')!;
    expect(toggle.getAttribute('data-state')).toBe('checked');
    toggle.click();
    expect(onUpdateSticky).toHaveBeenCalledWith(false);

    byTestId('shortcut-restore-btn')!.click();
    await flush();
    expect(shortcuts.value).toEqual(getDefaultFilterShortcuts('poe2'));
    byTestId('shortcut-undo')!.click();
    await flush();
    expect(shortcuts.value).toEqual([ILVL, CORRUPTED]);
  });

  it('previews icons-only right away and explains that the button text is hidden', async () => {
    await mountEditBar();
    expect(chip('misc_filters.corrupted', 'body').textContent?.trim()).not.toBe('');
    byTestId('shortcut-more')!.click();
    await flush();
    byTestId('filter-shortcut-icon-only-toggle')!.click();
    await flush();
    expect(chip('misc_filters.corrupted', 'body').textContent?.trim()).toBe('');
    expect(chip('type_filters.ilvl', 'body').textContent?.trim()).toBe('80+');

    chip('misc_filters.corrupted', 'body').click();
    await flush();
    expect(byTestId('shortcut-short-name-hidden')).not.toBeNull();
    expect(byTestId('shortcut-icon-trigger')!.textContent?.trim()).not.toBe('');
  });

  it('finishes with Done or Escape', async () => {
    const { onDone } = await mountEditBar();
    expect(document.activeElement).toBe(byTestId('shortcut-done'));
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(onDone).toHaveBeenCalledTimes(1);
    byTestId('shortcut-done')!.click();
    expect(onDone).toHaveBeenCalledTimes(2);
  });
});

describe('filter shortcut UI foundation contracts', () => {
  it('keeps panels on shared primitives and tokens, and the bar square-cornered', () => {
    const files = [
      'components/filter-shortcuts/FilterShortcutPopover.vue',
      'components/filter-shortcuts/FilterShortcutEditBar.vue',
      'components/filter-shortcuts/filter-shortcut-bar.css',
      'components/sidebar/settings/FilterShortcutEditor.vue',
      'components/sidebar/settings/FilterShortcutFieldBrowser.vue',
      'components/sidebar/settings/FilterShortcutIconPicker.vue',
      'components/sidebar/settings/FilterShortcutOptionList.vue',
    ];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source, `${file} must use ScrollArea instead of raw pxd-scrollbar`).not.toContain(
        'pxd-scrollbar',
      );
      expect(source, `${file} must not hardcode hex colors`).not.toMatch(/#[0-9a-fA-F]{3,8}/);
      expect(source, `${file} must not hardcode rgba colors`).not.toContain('rgba(');
      expect(source, `${file} must not use native type="number" spinners`).not.toContain(
        'type="number"',
      );
    }
    const barSource = readFileSync('components/filter-shortcuts/filter-shortcut-bar.css', 'utf8');
    expect(barSource).toContain('border-radius: 0');
    expect(barSource).toContain('margin: 0;');
  });
});
