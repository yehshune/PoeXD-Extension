// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import PobEntryPreviewPopover from '@/components/sidebar/pob-build/PobEntryPreviewPopover.vue';
import type { ShoppingRow } from '@/components/sidebar/pob-build/pob-build-view';
import type { EntrySearchSelection } from '@/utils/pob-entry-search';
import { flushPromises, selectRekaOption } from './helpers/vue-test';

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
});

type Update = (draft: EntrySearchSelection) => EntrySearchSelection;

async function mount(patch: Partial<ShoppingRow>) {
  const updates: Update[] = [];
  const row = {
    key: 'k',
    kind: 'gem',
    label: '火球',
    englishName: 'Fireball',
    query: { type: 'Fireball' },
    filters: [],
    countableFilterCount: 0,
    searchOverride: false,
    ...patch,
  } as unknown as ShoppingRow;
  const anchor = document.createElement('button');
  const host = document.createElement('div');
  document.body.append(anchor, host);
  app = createApp({
    render: () =>
      h(PobEntryPreviewPopover, {
        open: true,
        pinned: true,
        reference: anchor,
        buildId: 'b',
        effectiveRow: row,
        version: 'poe2',
        onUpdateDraft: (update: Update) => updates.push(update),
      }),
  });
  app.mount(host);
  await flushPromises();
  return updates;
}

describe('PoB 面板的價格', () => {
  it('寶石也能設定最高價與通貨，保留其他調整；清空即移除', async () => {
    const updates = await mount({ price: { max: 5 } });
    const input = document.querySelector<HTMLInputElement>('[data-price-bound="max"]')!;
    expect(input.value).toBe('5');
    await selectRekaOption(
      document.querySelector<HTMLElement>('[data-test="preview-price-currency"]')!,
      'divine',
    );
    expect(updates.at(-1)!({ gemLevel: 20 })).toEqual({
      gemLevel: 20,
      price: { max: 5, currency: 'divine' },
    });
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    expect(updates.at(-1)!({ gemLevel: 20, price: { max: 5 } })).toEqual({ gemLevel: 20 });
  });

  it('使用存回的市集搜尋時不顯示價格', async () => {
    await mount({ searchOverride: true });
    expect(document.querySelector('[data-pob-build-price]')).toBeNull();
  });
});
