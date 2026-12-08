// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { createApp, h, nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FilterShortcutSettings from '@/components/sidebar/settings/FilterShortcutSettings.vue';
import { createUiRuntimeTokenValues, LAYOUT_TOKENS } from '@/lib/tokens';
import type { FilterShortcutDefinition } from '@/utils/filter-shortcuts';

let container: HTMLDivElement | null = null;
let unmountApp: (() => void) | null = null;

afterEach(() => {
  unmountApp?.();
  unmountApp = null;
  container?.remove();
  container = null;
  document.body.innerHTML = '';
});

function mountSettings(props: {
  gameVersion: 'poe1' | 'poe2';
  shortcuts: FilterShortcutDefinition[];
  onUpdate?: (next: FilterShortcutDefinition[]) => void;
  onRestoreDefaults?: () => void;
}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  const app = createApp({
    render: () => h(FilterShortcutSettings, props),
  });
  app.mount(container);
  unmountApp = () => app.unmount();
  return container;
}

describe('FilterShortcutSettings component wiring', () => {
  it('renders summaries, deletes items, and triggers restore defaults without arrow reorder buttons', async () => {
    const onUpdate = vi.fn();
    const onRestoreDefaults = vi.fn();
    const shortcuts: FilterShortcutDefinition[] = [
      {
        group: 'type_filters',
        field: 'ilvl',
        defaultMin: 80,
        values: { from: 75, to: 82, step: 1 },
      },
      { group: 'misc_filters', field: 'corrupted' },
    ];

    const root = mountSettings({
      gameVersion: 'poe2',
      shortcuts,
      onUpdate,
      onRestoreDefaults,
    });

    expect(root.querySelectorAll('[data-shortcut-row]')).toHaveLength(2);
    expect(root.querySelector('[data-testid="shortcut-move-down-0"]')).toBeNull();

    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-delete-0"]')!.click();
    expect(onUpdate).toHaveBeenCalledWith([{ group: 'misc_filters', field: 'corrupted' }]);

    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-restore-btn"]')!.click();
    expect(onRestoreDefaults).toHaveBeenCalledTimes(1);
    await nextTick();
  });

  it('switches to editor view with one-click default min/max inputs (no native spinners) and validates ranges', async () => {
    const onUpdate = vi.fn();
    const root = mountSettings({
      gameVersion: 'poe2',
      shortcuts: [
        {
          group: 'type_filters',
          field: 'ilvl',
          defaultMin: 80,
          values: { from: 75, to: 82, step: 1 },
        },
      ],
      onUpdate,
    });

    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-edit-0"]')!.click();
    await nextTick();

    expect(root.querySelector('[data-testid="shortcut-editor-back"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="shortcut-values-preview"]')).not.toBeNull();

    const defaultMinInput = root.querySelector<HTMLInputElement>(
      '[data-testid="shortcut-default-min"]',
    )!;
    const defaultMaxInput = root.querySelector<HTMLInputElement>(
      '[data-testid="shortcut-default-max"]',
    )!;
    expect(defaultMinInput.value).toBe('80');
    expect(defaultMinInput.type).toBe('text');
    expect(defaultMinInput.getAttribute('inputmode')).toBe('decimal');

    // Inverted default preset (min > max) triggers validation error
    defaultMaxInput.value = '70';
    defaultMaxInput.dispatchEvent(new Event('input'));
    await nextTick();
    expect(root.querySelector('[data-testid="shortcut-validation-error"]')).not.toBeNull();

    // Clear defaultMax, then test >60 values range validation
    defaultMaxInput.value = '';
    defaultMaxInput.dispatchEvent(new Event('input'));
    const toInput = root.querySelector<HTMLInputElement>('[data-testid="shortcut-range-to"]')!;
    toInput.value = '200';
    toInput.dispatchEvent(new Event('input'));
    await nextTick();

    expect(root.querySelector('[data-testid="shortcut-validation-error"]')).not.toBeNull();
    const saveBtn = root.querySelector<HTMLButtonElement>('[data-testid="shortcut-save-btn"]')!;
    expect(saveBtn.disabled).toBe(true);
    saveBtn.click();
    expect(onUpdate).not.toHaveBeenCalled();

    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-editor-back"]')!.click();
    await nextTick();
    expect(root.querySelectorAll('[data-shortcut-row]')).toHaveLength(1);
  });

  it('enforces UI foundation contracts: shared dnd-kit drag, base primitives, inline keys, ScrollArea, and scale-aware tokens', () => {
    const overlayFiles = [
      'components/filter-shortcuts/FilterShortcutPopover.vue',
      'components/filter-shortcuts/FilterShortcutConfigurator.vue',
      'components/sidebar/settings/FilterShortcutSettings.vue',
      'components/sidebar/settings/FilterShortcutEditor.vue',
      'components/sidebar/settings/FilterShortcutFieldPicker.vue',
      'components/sidebar/settings/FilterShortcutIconPicker.vue',
      'components/sidebar/settings/FilterShortcutOptionList.vue',
    ];

    for (const file of overlayFiles) {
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

    expect(
      readFileSync('components/sidebar/settings/FilterShortcutSettings.vue', 'utf8'),
    ).toContain('useSortableTrashList');
    expect(
      readFileSync('components/sidebar/settings/FilterShortcutOptionList.vue', 'utf8'),
    ).toContain('useSortableTrashList');

    const barSource = readFileSync('components/filter-shortcuts/FilterShortcutRow.vue', 'utf8');
    expect(barSource).toContain('border-radius: 0');
    expect(barSource).toContain('margin: 0;');
    expect(barSource).not.toContain('border-radius: 999px');
    expect(barSource).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(barSource).not.toContain('rgba(');

    const scale100 = createUiRuntimeTokenValues({ scale: 1.0, density: 1.0 });
    const scale120 = createUiRuntimeTokenValues({ scale: 1.2, density: 1.0 });
    const compact = createUiRuntimeTokenValues({ scale: 1.0, density: 0.8 });

    expect(scale100[LAYOUT_TOKENS.temporarySearchDialogWidthVar]).toBe('420px');
    expect(scale120[LAYOUT_TOKENS.temporarySearchDialogWidthVar]).toBe('504px');
    expect(compact[LAYOUT_TOKENS.temporarySearchDialogWidthVar]).toBe('420px');
  });
});
