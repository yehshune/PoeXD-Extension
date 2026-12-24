// @vitest-environment happy-dom
import { createApp, h, nextTick, reactive } from 'vue';
import { ConfigProvider } from 'reka-ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FilterShortcutRow from '@/components/filter-shortcuts/FilterShortcutRow.vue';
import type { FilterShortcutViewEntry } from '@/entrypoints/content/logic/filter-shortcut-controller';
import type { FilterShortcutNumericValue } from '@/utils/filter-shortcuts';

const sampleEntries: FilterShortcutViewEntry[] = [
  {
    key: 'misc_filters.ilvl',
    definition: { group: 'misc_filters', field: 'ilvl', defaultMin: 80 },
    kind: 'numeric',
    fieldLabel: 'Item Level',
    iconUrl: null,
    status: 'on',
    hasRememberedValue: true,
    chipText: 'iLv',
    valueText: '80+',
    conditionText: 'Item Level 80+',
    unavailableReason: null,
    options: [
      { value: 75, label: '75' },
      { value: 80, label: '80' },
    ],
    activeNumeric: { min: 80 },
    activeOption: null,
  },
  {
    key: 'misc_filters.corrupted',
    definition: { group: 'misc_filters', field: 'corrupted' },
    kind: 'boolean',
    fieldLabel: 'Corrupted',
    iconUrl: 'https://web.poecdn.com/image/Art/2DItems/Currency/CurrencyVaal.png',
    status: 'off',
    hasRememberedValue: true,
    chipText: 'Corrupted',
    valueText: null,
    conditionText: 'Corrupted',
    unavailableReason: null,
    options: [
      { value: 'true', label: 'Yes' },
      { value: 'false', label: 'No' },
    ],
    activeNumeric: null,
    activeOption: 'true',
  },
  {
    key: 'socket_filters.links',
    definition: { group: 'socket_filters', field: 'links', defaultMin: 6 },
    kind: 'numeric',
    fieldLabel: 'Links',
    iconUrl: null,
    status: 'disabled',
    hasRememberedValue: false,
    chipText: 'Links',
    valueText: null,
    conditionText: 'Links',
    unavailableReason: 'Links (unavailable)',
    options: [],
    activeNumeric: null,
    activeOption: null,
  },
];

let container: HTMLDivElement | null = null;
let unmountApp: (() => void) | null = null;

afterEach(() => {
  vi.useRealTimers();
  unmountApp?.();
  unmountApp = null;
  container?.remove();
  container = null;
});

function mountRow(props: {
  entries: FilterShortcutViewEntry[];
  hasAnyOn: boolean;
  openPopoverKey?: string | null;
  iconOnly?: boolean;
  onToggle?: (key: string) => void;
  onOpenPopover?: (key: string) => void;
  onClosePopover?: () => void;
  onSetNumeric?: (key: string, value: FilterShortcutNumericValue | null) => void;
  onPickOption?: (key: string, value: string) => void;
  onClearOne?: (key: string) => void;
  onClearAll?: () => void;
  onStartEditing?: () => void;
}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  const mountEl = document.createElement('div');
  const portalEl = document.createElement('div');
  container.appendChild(mountEl);
  container.appendChild(portalEl);
  const app = createApp({
    render: () =>
      h(ConfigProvider, { teleportTo: portalEl, scrollBody: false }, () =>
        h(FilterShortcutRow, props),
      ),
  });
  app.mount(mountEl);
  unmountApp = () => app.unmount();
  return container;
}

describe('FilterShortcutRow component wiring', () => {
  it('shows the applied condition on each button, delays hover popover (cancelled on click/leave), and wires toggle/clear/edit actions', async () => {
    vi.useFakeTimers();
    const onToggle = vi.fn();
    const onOpenPopover = vi.fn();
    const onClearAll = vi.fn();
    const onStartEditing = vi.fn();

    const root = mountRow({
      entries: sampleEntries,
      hasAnyOn: true,
      onToggle,
      onOpenPopover,
      onClearAll,
      onStartEditing,
    });

    const items = root.querySelectorAll<HTMLElement>('[data-shortcut-key]');
    expect(items).toHaveLength(3);
    expect(items[0].dataset.status).toBe('on');
    expect(items[0].querySelector('.pxd-fs-label')?.textContent).toBe('iLv');
    expect(items[0].querySelector('.pxd-fs-value')?.textContent).toBe('80+');
    expect(items[1].textContent?.trim()).toBe('Corrupted');
    expect(items[1].dataset.status).toBe('off');
    expect(items[1].dataset.remembered).toBe('true');
    expect(items[2].dataset.status).toBe('disabled');

    // Quick hover + click cancels the delayed popover open so rapid toggling does not flicker
    items[0].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    expect(onOpenPopover).not.toHaveBeenCalled();
    items[0].querySelector<HTMLButtonElement>('[data-fs-part="body"]')!.click();
    expect(onToggle).toHaveBeenCalledWith('misc_filters.ilvl');
    vi.advanceTimersByTime(300);
    expect(onOpenPopover).not.toHaveBeenCalled();

    // Hovering and leaving before the delay cancels opening
    items[1].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    vi.advanceTimersByTime(100);
    items[1].dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
    vi.advanceTimersByTime(200);
    expect(onOpenPopover).not.toHaveBeenCalled();

    // Dwelling past the hover delay opens the popover
    items[0].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    vi.advanceTimersByTime(180);
    expect(onOpenPopover).toHaveBeenCalledWith('misc_filters.ilvl');

    // Disabled item does not trigger hover popover
    items[2].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    vi.advanceTimersByTime(300);
    expect(onOpenPopover).toHaveBeenCalledTimes(1);

    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-clear-all"]')!.click();
    expect(onClearAll).toHaveBeenCalledTimes(1);

    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-start-editing"]')!.click();
    expect(onStartEditing).toHaveBeenCalledTimes(1);
    await nextTick();
  });

  it('switches immediately without delay when hovering an adjacent shortcut while a popover is already open', () => {
    vi.useFakeTimers();
    const onOpenPopover = vi.fn();
    const root = mountRow({
      entries: sampleEntries,
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.ilvl',
      onOpenPopover,
    });
    const items = root.querySelectorAll<HTMLElement>('[data-shortcut-key]');
    items[1].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    expect(onOpenPopover).toHaveBeenCalledWith('misc_filters.corrupted');
  });

  it('wires unified min/max numeric popover inputs (without native spinners), quick-pick grid, and single clear', async () => {
    const onSetNumeric = vi.fn();
    const onClearOne = vi.fn();

    const root = mountRow({
      entries: sampleEntries,
      hasAnyOn: false,
      openPopoverKey: 'misc_filters.ilvl',
      onSetNumeric,
      onClearOne,
    });

    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
    expect(
      root.querySelector<HTMLButtonElement>('[data-testid="shortcut-clear-all"]')!.disabled,
    ).toBe(true);

    // Clicking quick number 75 while target defaults to 'min' sets { min: 75 }
    root.querySelector<HTMLButtonElement>('[data-shortcut-option="75"]')!.click();
    expect(onSetNumeric).toHaveBeenCalledWith('misc_filters.ilvl', { min: 75 });

    // Direct min/max form submission without native type=number spinners
    const minInput = root.querySelector<HTMLInputElement>('[data-testid="shortcut-manual-min"]')!;
    const maxInput = root.querySelector<HTMLInputElement>('[data-testid="shortcut-manual-max"]')!;
    expect(minInput.type).toBe('text');
    expect(minInput.getAttribute('inputmode')).toBe('decimal');
    expect(maxInput.type).toBe('text');
    expect(maxInput.getAttribute('inputmode')).toBe('decimal');

    minInput.value = '78';
    minInput.dispatchEvent(new Event('input'));
    maxInput.value = '84';
    maxInput.dispatchEvent(new Event('input'));
    await nextTick();
    expect(onSetNumeric).toHaveBeenLastCalledWith('misc_filters.ilvl', { min: 78, max: 84 });

    // 「剛好」同時寫入最小與最大
    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-target-exact"]')!.click();
    expect(onSetNumeric).toHaveBeenLastCalledWith('misc_filters.ilvl', { min: 78, max: 78 });
    root.querySelector<HTMLButtonElement>('[data-shortcut-option="80"]')!.click();
    expect(onSetNumeric).toHaveBeenLastCalledWith('misc_filters.ilvl', { min: 80, max: 80 });

    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-popover-clear"]')!.click();
    expect(onClearOne).toHaveBeenCalledWith('misc_filters.ilvl');
  });

  it('shows only the icon and number in icons-only mode, with the condition in the menu title', async () => {
    const icon = 'https://web.poecdn.com/image/x.png';
    const [ilvl, corrupted, links] = sampleEntries;
    const root = mountRow({
      entries: [
        { ...ilvl, iconUrl: icon },
        { ...corrupted, conditionText: 'Not Corrupted' },
        links,
      ],
      hasAnyOn: true,
      iconOnly: true,
      openPopoverKey: 'misc_filters.corrupted',
    });
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const buttons = [...root.querySelectorAll('[data-fs-part="body"]')];
    expect(buttons.map((el) => el.textContent?.trim())).toEqual(['80+', '', 'Links']);
    expect(buttons[1].getAttribute('aria-label')).toBe('Not Corrupted');
    // 關閉中：標題要說明這是點擊後才會套用的條件
    const title = root.querySelector('[data-testid="filter-shortcut-popover"] header')?.textContent;
    expect(title).toContain('Not Corrupted');
    expect(title).not.toBe('Not Corrupted');
  });

  it('offers Any, Yes and No in one row for a boolean filter', async () => {
    const onPickOption = vi.fn();
    const onClearOne = vi.fn();
    const root = mountRow({
      entries: sampleEntries,
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.corrupted',
      onPickOption,
      onClearOne,
    });
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    root.querySelector<HTMLButtonElement>('[data-shortcut-option="false"]')!.click();
    expect(onPickOption).toHaveBeenCalledWith('misc_filters.corrupted', 'false');
    root.querySelector<HTMLButtonElement>('[data-testid="shortcut-option-any"]')!.click();
    expect(onClearOne).toHaveBeenCalledWith('misc_filters.corrupted');
  });

  it('opens the popover from the keyboard, moves focus into it, and returns focus on Escape', async () => {
    const onOpenPopover = vi.fn();
    const onClosePopover = vi.fn();

    const root = mountRow({
      entries: sampleEntries,
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.ilvl',
      onOpenPopover,
      onClosePopover,
    });
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();

    const body = root.querySelector<HTMLButtonElement>(
      '[data-shortcut-key="misc_filters.ilvl"] [data-fs-part="body"]',
    )!;
    body.focus();
    body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(onOpenPopover).toHaveBeenCalledWith('misc_filters.ilvl');
    await new Promise((resolve) => setTimeout(resolve, 0));

    const popover = root.querySelector('[data-testid="filter-shortcut-popover"]')!;
    expect(popover.contains(document.activeElement)).toBe(true);

    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await nextTick();
    expect(onClosePopover).toHaveBeenCalled();
    expect(document.activeElement).toBe(body);
  });

  it('keeps the menu open while typing even when the pointer crosses the buttons', async () => {
    const onOpenPopover = vi.fn();
    const onClosePopover = vi.fn();
    const root = mountRow({
      entries: sampleEntries,
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.ilvl',
      onOpenPopover,
      onClosePopover,
    });
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const input = root.querySelector<HTMLInputElement>('[data-testid="shortcut-manual-min"]')!;
    input.focus();
    vi.useFakeTimers();
    const items = root.querySelectorAll<HTMLElement>('[data-shortcut-key]');
    for (const item of [items[0], items[1]]) {
      item.dispatchEvent(new MouseEvent('mouseenter'));
      vi.advanceTimersByTime(50);
      item.dispatchEvent(new MouseEvent('mouseleave'));
    }
    vi.advanceTimersByTime(500);
    expect(onClosePopover).not.toHaveBeenCalled();
    expect(onOpenPopover).not.toHaveBeenCalled();
  });

  it('warns while min exceeds max, then shows the applied values again after closing', async () => {
    const onSetNumeric = vi.fn();
    const [ilvl, ...others] = sampleEntries;
    const props = reactive({
      entries: [{ ...ilvl, activeNumeric: { min: 10, max: 20 } }, ...others],
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.ilvl' as string | null,
      onSetNumeric,
    });
    const root = mountRow(props);
    const flush = async () => {
      await nextTick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const field = (bound: 'min' | 'max') =>
      root.querySelector<HTMLInputElement>(`[data-testid="shortcut-manual-${bound}"]`)!;
    const warning = () => root.querySelector('[data-testid="shortcut-manual-error"]');
    await flush();
    expect(warning()).toBeNull();

    field('min').focus();
    field('min').value = '100';
    field('min').dispatchEvent(new Event('input'));
    await flush();
    expect(warning()).not.toBeNull();
    expect(onSetNumeric).not.toHaveBeenCalled();

    props.openPopoverKey = null;
    await flush();
    props.openPopoverKey = 'misc_filters.ilvl';
    await flush();
    expect(field('min').value).toBe('10');
    expect(field('max').value).toBe('20');
    expect(warning()).toBeNull();
  });

  it('puts the applied range back when typing passes through a reversed range', async () => {
    const [ilvl, ...others] = sampleEntries;
    const applied = { min: 50, max: 100 };
    const props = reactive({
      entries: [{ ...ilvl, activeNumeric: applied as FilterShortcutNumericValue }, ...others],
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.ilvl' as string | null,
      onSetNumeric: vi.fn((_key: string, value: FilterShortcutNumericValue | null) => {
        props.entries = [{ ...ilvl, activeNumeric: value }, ...others];
      }),
    });
    const root = mountRow(props);
    const type = async (bound: 'min' | 'max', texts: string[]) => {
      const input = root.querySelector<HTMLInputElement>(
        `[data-testid="shortcut-manual-${bound}"]`,
      )!;
      input.focus();
      for (const text of texts) {
        input.value = text;
        input.dispatchEvent(new Event('input'));
        await nextTick();
      }
      input.blur();
    };
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    await type('min', ['1', '15', '150']);
    expect(props.entries[0].activeNumeric).toEqual(applied);
    await type('max', ['', '4', '45']);
    expect(props.entries[0].activeNumeric).toEqual(applied);
    await type('max', ['2', '20', '200']);
    expect(props.entries[0].activeNumeric).toEqual({ min: 150, max: 200 });
  });

  it('keeps the edit just made to the other bound when a later one is taken back', async () => {
    const [ilvl, ...others] = sampleEntries;
    const onSetNumeric = vi.fn();
    const root = mountRow({
      entries: [{ ...ilvl, activeNumeric: { min: 50, max: 100 } }, ...others],
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.ilvl',
      onSetNumeric,
    });
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const type = async (bound: 'min' | 'max', text: string) => {
      const input = root.querySelector<HTMLInputElement>(
        `[data-testid="shortcut-manual-${bound}"]`,
      )!;
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await nextTick();
    };
    // 官方欄位還沒回讀最小值 80，就接著改最大值
    await type('min', '80');
    await type('max', '90');
    await type('max', '9');
    expect(onSetNumeric).toHaveBeenLastCalledWith('misc_filters.ilvl', { min: 80, max: 100 });
  });

  it('waits before switching menus when the pointer crosses a button on another line', async () => {
    const onOpenPopover = vi.fn();
    const onClosePopover = vi.fn();
    const root = mountRow({
      entries: sampleEntries,
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.corrupted',
      onOpenPopover,
      onClosePopover,
    });
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.useFakeTimers();
    const [firstLine, secondLine] = root.querySelectorAll<HTMLElement>('[data-shortcut-key]');
    vi.spyOn(firstLine, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 80, 28));
    vi.spyOn(secondLine, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 32, 80, 28));

    // 路過後進到選單：維持原選單
    secondLine.dispatchEvent(new MouseEvent('mouseleave'));
    firstLine.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(60);
    firstLine.dispatchEvent(new MouseEvent('mouseleave'));
    root
      .querySelector('[data-testid="filter-shortcut-popover"]')!
      .dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(500);
    expect(onOpenPopover).not.toHaveBeenCalled();
    expect(onClosePopover).not.toHaveBeenCalled();

    // 停留才切換
    firstLine.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(200);
    expect(onOpenPopover).toHaveBeenCalledExactlyOnceWith('misc_filters.ilvl');

    // 路過後離開整列：收合原選單
    firstLine.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(200);
    expect(onClosePopover).toHaveBeenCalledOnce();
  });

  it('returns focus to the button after picking an option', async () => {
    const root = mountRow({
      entries: sampleEntries,
      hasAnyOn: true,
      openPopoverKey: 'misc_filters.corrupted',
    });
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const body = root.querySelector('[data-shortcut-key="misc_filters.corrupted"] button');
    for (const selector of [
      '[data-shortcut-option="false"]',
      '[data-testid="shortcut-option-any"]',
    ]) {
      const option = root.querySelector<HTMLButtonElement>(selector)!;
      option.focus();
      option.click();
      expect(document.activeElement).toBe(body);
    }
  });

  it('does not open a disabled shortcut from the keyboard', () => {
    const onOpenPopover = vi.fn();
    const root = mountRow({ entries: sampleEntries, hasAnyOn: false, onOpenPopover });
    const disabledBody = root.querySelector<HTMLButtonElement>(
      '[data-shortcut-key="socket_filters.links"] [data-fs-part="body"]',
    )!;
    disabledBody.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(onOpenPopover).not.toHaveBeenCalled();
  });
});
