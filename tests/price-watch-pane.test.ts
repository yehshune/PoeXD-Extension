// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import PriceWatchPane from '@/components/market-analytics/price-watch/PriceWatchPane.vue';
import { createFakePriceWatchHost } from '@/components/market-analytics/price-watch-workspace/fake-host';
import { resetI18nStateForTests } from '@/utils/i18n';
import { mountVue } from './helpers/vue-test';

const SEARCH_ID = 'H4sIAAAAAAAAA6tWKkotLs0pUbJSSs7PS8lMSS1SqgUAy2s5TBgAAAA';
const POE1_URL = `https://www.pathofexile.com/trade/search/Mercenaries/${SEARCH_ID}`;

beforeEach(() => {
  resetI18nStateForTests('en');
});

async function mountPane(
  prepare?: (fake: ReturnType<typeof createFakePriceWatchHost>) => Promise<void>,
) {
  const fake = createFakePriceWatchHost();
  await prepare?.(fake);
  const view = mountVue(PriceWatchPane, { props: { host: fake.host } });
  await vi.waitFor(() =>
    expect(view.container.querySelector('[data-ma-pw-empty], [data-ma-pw-detail]')).not.toBeNull(),
  );
  return { ...fake, root: view.container };
}

const type = async (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event('input'));
  await nextTick();
};

const target = () => ({
  gameVersion: 'poe1' as const,
  realm: 'international' as const,
  league: 'Mercenaries',
  searchId: SEARCH_ID,
});

describe('PriceWatchPane', () => {
  it('offers saved bookmarks in the add form only when there are some', async () => {
    const empty = await mountPane();
    empty.root.querySelector<HTMLButtonElement>('[data-ma-pw-add]')!.click();
    await vi.waitFor(() =>
      expect(empty.root.querySelector('[data-ma-pw-add-form]')).not.toBeNull(),
    );
    expect(empty.root.querySelector('[data-ma-pw-add-bookmark]')).toBeNull();

    const withBookmarks = await mountPane(async ({ state }) => {
      state.bookmarks = [{ id: 'bm-1', gameVersion: 'poe1', name: 'Ring', url: POE1_URL }];
    });
    withBookmarks.root.querySelector<HTMLButtonElement>('[data-ma-pw-add]')!.click();
    await vi.waitFor(() =>
      expect(withBookmarks.root.querySelector('[data-ma-pw-add-bookmark]')).not.toBeNull(),
    );
  });

  it('adds a watch from a pasted Trade URL and shows it selected', async () => {
    const { root } = await mountPane();
    root.querySelector<HTMLButtonElement>('[data-ma-pw-add]')!.click();
    await nextTick();

    const submit = root.querySelector<HTMLButtonElement>('[data-ma-pw-add-submit]')!;
    await type(root.querySelector('[data-ma-pw-add-url]')!, 'https://example.com/nope');
    expect(root.querySelector('[data-ma-pw-add-invalid]')).not.toBeNull();
    expect(submit.disabled).toBe(true);

    await type(root.querySelector('[data-ma-pw-add-url]')!, POE1_URL);
    await type(root.querySelector('[data-ma-pw-add-label]')!, 'Ring');
    expect(root.querySelector('[data-ma-pw-add-target]')?.textContent).toContain('Mercenaries');
    submit.click();

    await vi.waitFor(() => expect(root.querySelector('[data-ma-pw-detail]')).not.toBeNull());
    expect(root.querySelector('[data-ma-pw-add-form]')).toBeNull();
    expect(root.querySelector('[data-ma-pw-list]')?.textContent).toContain('Ring');
    expect(root.querySelectorAll('[data-ma-pw-chart-empty]')).toHaveLength(2);
  });

  it('warns when the estimated round is longer than an interval', async () => {
    const { root } = await mountPane(async (fake) => {
      for (let index = 0; index < 24; index += 1) {
        await fake.host.createWatch({
          target: target(),
          label: `Watch ${index}`,
          config: { intervalMinutes: 30 },
        });
      }
    });
    expect(root.querySelector('[data-ma-pw-cycle]')?.textContent).toContain('24 active');
    expect(root.querySelector('[data-ma-pw-stretched]')?.textContent).toContain('31 min');
  });

  it('pauses, opens the Trade search and warns about price fixers when instant buyout is off', async () => {
    const { root, effects } = await mountPane(async (fake) => {
      await fake.host.createWatch({ target: target(), label: 'Ring' });
    });
    expect(root.querySelector('[data-ma-pw-fixer-warning]')).toBeNull();

    root.querySelector<HTMLButtonElement>('[data-ma-pw-pause]')!.click();
    await vi.waitFor(() =>
      expect(root.querySelector('[data-ma-pw-pause]')?.textContent).toContain('Resume'),
    );

    root.querySelector<HTMLButtonElement>('[data-ma-pw-open-trade]')!.click();
    expect(effects.opened).toEqual([POE1_URL]);

    root.querySelector<HTMLButtonElement>('[data-ma-pw-instant]')!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-ma-pw-fixer-warning]')).not.toBeNull());
  });

  it('asks for a second click before deleting', async () => {
    const { root, store } = await mountPane(async (fake) => {
      await fake.host.createWatch({ target: target(), label: 'Ring' });
    });
    const remove = root.querySelector<HTMLButtonElement>('[data-ma-pw-delete]')!;
    remove.click();
    await nextTick();
    expect(await store.listWatches()).toHaveLength(1);
    remove.click();
    await vi.waitFor(() => expect(root.querySelector('[data-ma-pw-empty]')).not.toBeNull());
    expect(await store.listWatches()).toEqual([]);
  });
});
