// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import SalesTable, { type SalesTableRow } from '@/components/market-analytics/SalesTable.vue';
import SaleItemCard from '@/components/market-analytics/SaleItemCard.vue';
import { resetI18nStateForTests } from '@/utils/i18n';
import { UNTRANSLATED_SALE_TEXT } from '@/utils/market-analytics/sale-text-localizer';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';

const record = (itemId: string, typeLine: string): SaleRecord => ({
  gameVersion: 'poe1',
  realm: 'international',
  league: 'Keepers',
  account: 'Exile#1234',
  itemId,
  soldAt: Date.parse('2026-12-01T12:00:00Z'),
  capturedAt: Date.parse('2026-12-01T12:00:00Z'),
  item: {
    name: '',
    typeLine,
    rarity: 'Rare',
    icon: `https://web.poecdn.com/gen/image/${itemId}.png`,
    explicitMods: ['+30 to Strength'],
  },
  price: { amount: 2, currency: 'divine' },
});

const row = (itemId: string, typeLine: string): SalesTableRow => ({
  record: record(itemId, typeLine),
  value: 2,
  rateSource: 'sale-time',
  name: typeLine,
  mods: [
    {
      key: 'explicit:strength',
      domain: 'explicit',
      label: '# to Strength',
      text: '+30 to Strength',
    },
  ],
});

let app: App | undefined;
const pickMod = vi.fn();
beforeEach(() => resetI18nStateForTests('en'));
afterEach(() => {
  vi.useRealTimers();
  app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
  pickMod.mockReset();
});

async function mountTable() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  app = createApp({
    render: () =>
      h(SalesTable, {
        rows: [row('a', 'Gold Ring'), row('b', 'Ruby Ring')],
        query: '',
        currency: null,
        currencies: ['divine'],
        highlighted: null,
        dayFilter: null,
        localizer: UNTRANSLATED_SALE_TEXT,
        showValue: true,
        onPickMod: pickMod,
      }),
  });
  app.mount(container);
  await nextTick();
  return container;
}

const popover = () => document.querySelector<HTMLElement>('[data-ma-item-popover]');
const saleRow = (id: string) => document.querySelector<HTMLElement>(`[data-ma-sale="${id}"]`)!;
const saleName = (id: string) => saleRow(id).querySelector<HTMLElement>('[data-ma-sale-name]')!;
/** 滑過物品名稱：等預覽延遲過去才出現物品卡 */
async function hoverName(id: string) {
  saleName(id).dispatchEvent(new MouseEvent('mouseenter'));
  await vi.advanceTimersByTimeAsync(300);
  await nextTick();
}

describe('Sales table item card', () => {
  it('shows each sale with its item art and a rarity-coloured name', async () => {
    await mountTable();
    expect(saleRow('a').querySelector<HTMLImageElement>('[data-ma-sale-icon] img')?.src).toBe(
      'https://web.poecdn.com/gen/image/a.png',
    );
    expect(
      saleRow('a').querySelector<HTMLElement>('[data-ma-sale-name]')?.getAttribute('style'),
    ).toContain('var(--pxd-rarity-rare)');
  });
  it('previews the item card after hovering the name briefly and hides it on leave', async () => {
    vi.useFakeTimers();
    await mountTable();
    saleName('a').dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    // 掃過表格時不立刻跳出物品卡
    expect(popover()).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    await nextTick();
    expect(popover()?.textContent).toContain('Gold Ring');
    expect(popover()?.dataset.pinned).toBeUndefined();
    expect(popover()?.querySelector('[data-ma-item-ornament="right"]')).not.toBeNull();

    saleName('a').dispatchEvent(new MouseEvent('mouseleave'));
    await nextTick();
    expect(popover()).toBeNull();
  });

  it('previews the item card when a row gets keyboard focus', async () => {
    vi.useFakeTimers();
    await mountTable();
    saleRow('a').dispatchEvent(new FocusEvent('focus'));
    await vi.advanceTimersByTimeAsync(300);
    await nextTick();
    expect(popover()?.textContent).toContain('Gold Ring');
    saleRow('a').dispatchEvent(new FocusEvent('blur'));
    await nextTick();
    expect(popover()).toBeNull();
  });

  it('does not preview when the pointer only crosses the row', async () => {
    vi.useFakeTimers();
    await mountTable();
    saleRow('a').dispatchEvent(new MouseEvent('mouseenter'));
    saleName('a').dispatchEvent(new MouseEvent('mouseenter'));
    saleName('a').dispatchEvent(new MouseEvent('mouseleave'));
    await vi.advanceTimersByTimeAsync(300);
    await nextTick();
    expect(popover()).toBeNull();
  });

  it('pins the card on click, previews other rows on hover, and unpins with Escape', async () => {
    vi.useFakeTimers();
    await mountTable();
    saleRow('a').click();
    await nextTick();
    expect(popover()?.dataset.pinned).toBe('true');
    expect(popover()?.querySelector('[data-ma-item-ornament="right"]')).toBeNull();

    // 滑過固定的那一列仍是固定狀態
    await hoverName('a');
    expect(popover()?.dataset.pinned).toBe('true');
    saleName('a').dispatchEvent(new MouseEvent('mouseleave'));

    await hoverName('b');
    expect(popover()?.textContent).toContain('Ruby Ring');
    saleName('b').dispatchEvent(new MouseEvent('mouseleave'));
    await nextTick();
    expect(popover()?.textContent).toContain('Gold Ring');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(popover()).toBeNull();
  });

  it('hides the converted value column when nothing can be converted', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    app = createApp({
      render: () =>
        h(SalesTable, {
          rows: [{ ...row('a', 'Gold Ring'), value: undefined }],
          query: '',
          currency: null,
          currencies: ['divine'],
          highlighted: null,
          dayFilter: null,
          localizer: UNTRANSLATED_SALE_TEXT,
          showValue: false,
        }),
    });
    app.mount(container);
    await nextTick();
    expect(container.textContent).not.toContain('Value');
    // 只有一種通貨時不顯示通貨篩選
    expect(container.querySelector('[data-ma-table-currency]')).toBeNull();
  });

  it('picks a mod for comparison without pinning the card', async () => {
    await mountTable();
    saleRow('a').querySelector<HTMLButtonElement>('[data-ma-pick-mod]')!.click();
    await nextTick();

    expect(pickMod).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: 'a' }),
      'explicit:strength',
    );
    expect(popover()).toBeNull();
  });

  it('formats value-first requirements with augmented styling and omits icon separator when body is empty', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const base = record('c', 'Orb');
    app = createApp({
      render: () => [
        h(SaleItemCard, {
          record: {
            ...base,
            item: {
              typeLine: 'Vaal Regalia',
              frameType: 2,
              icon: 'https://web.poecdn.com/gen/image/body.png',
              requirements: [
                { name: 'Level', values: [['68', 0]], displayMode: 0 },
                { name: 'Int', values: [['155', 1]], displayMode: 1 },
              ],
            },
          },
          localizer: UNTRANSLATED_SALE_TEXT,
        }),
        h(SaleItemCard, {
          record: {
            ...base,
            item: {
              typeLine: 'Divine Orb',
              frameType: 5,
              icon: 'https://web.poecdn.com/gen/image/divine.png',
            },
          },
          localizer: UNTRANSLATED_SALE_TEXT,
        }),
      ],
    });
    app.mount(container);
    await nextTick();

    const [armourCard, orbCard] = container.querySelectorAll<HTMLElement>('[data-ma-item-card]');
    const req = armourCard.querySelector<HTMLElement>('[data-ma-item-requirements]')!;
    expect(req.textContent?.replace(/\s+/g, ' ').trim()).toBe('Requires Level 68, 155 Int');
    expect(req.querySelector('.text-\\[var\\(--pxd-rarity-magic\\)\\]')?.textContent).toBe('155');
    expect(armourCard.querySelector('[data-ma-item-icon-separator]')).not.toBeNull();
    expect(orbCard.querySelector('[data-ma-item-icon-separator]')).toBeNull();
  });
});
