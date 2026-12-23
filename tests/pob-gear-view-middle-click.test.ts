// @vitest-environment happy-dom
/** 裝備欄的中鍵：格子本身等同選取，格子裡的完成勾選與插槽寶石不會誤開裝備的搜尋 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import PobGearView from '@/components/sidebar/pob-build/PobGearView.vue';
import type { ShoppingRow } from '@/components/sidebar/pob-build/pob-build-view';

const row = {
  key: 'gloves',
  kind: 'equipment',
  label: '手套',
  englishName: 'Gloves',
  slot: 'Gloves',
  rarity: 'RARE',
  mods: [],
  searchBase: { type: 'gloves' },
  query: { type: 'gloves' },
  done: false,
  filters: [],
  pseudo: false,
  searchCustomized: false,
  searchOverride: false,
  sockets: 'S',
  socketContents: [{ key: 'rune', label: '符文' }],
} as unknown as ShoppingRow;

describe('PobGearView：中鍵', () => {
  let app: App | undefined;
  const container = document.createElement('div');

  afterEach(() => app?.unmount());

  it('只有點在格子上才算選取裝備', async () => {
    const onSelect = vi.fn();
    app = createApp({ render: () => h(PobGearView, { rows: [row], onSelect }) });
    app.mount(container);
    await nextTick();
    const press = (selector: string, button = 1) =>
      container
        .querySelector(selector)!
        .dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button }));

    press('[data-pob-build-gear-done]');
    press('[data-socket-filled]');
    press('[data-pob-build-gear-tile="gloves"]', 2);
    expect(onSelect).not.toHaveBeenCalled();

    press('[data-pob-build-gear-tile="gloves"]');
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(row, expect.any(MouseEvent));
  });
});
