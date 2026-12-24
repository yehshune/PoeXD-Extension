import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import { useHistoryCriteriaHints } from '@/components/sidebar/composables/useHistoryCriteriaHints';
import {
  getActiveDisplayLocale,
  resetI18nStateForTests,
  setActiveDisplayLocalePreference,
} from '@/utils/i18n';
import type { HistoryEntry } from '@/utils/search-records';

vi.mock('@/components/sidebar/history-presentation', () => ({
  deriveHistoryCriteriaHintsBatch: async (items: { url: string }[]) => {
    const locale = getActiveDisplayLocale();
    await Promise.resolve();
    return Object.fromEntries(items.map(({ url }) => [url, `${locale} hint`]));
  },
}));

describe('history hints and the display language', () => {
  afterEach(() => resetI18nStateForTests());

  it('rebuilds the hints when the language changes, also halfway through a batch', async () => {
    setActiveDisplayLocalePreference('zh-TW');
    const scope = effectScope();
    const entries = shallowRef<HistoryEntry[]>([]);
    const ids = shallowRef<ReadonlySet<string>>(new Set(['h1']));
    const hints = scope.run(() => {
      const created = useHistoryCriteriaHints({
        version: 'poe1',
        getHistoryName: () => 'Same name',
        isReady: () => true,
      });
      created.watchEntries(entries, ids);
      return created;
    })!;
    entries.value = [{ id: 'h1', url: 'u1' } as HistoryEntry];
    await nextTick();
    setActiveDisplayLocalePreference('en');
    await vi.waitFor(() => expect(hints.criteriaHintByUrl.u1).toBe('en hint'));

    setActiveDisplayLocalePreference('zh-CN');
    expect(hints.criteriaHintByUrl.u1).toBeUndefined();
    await vi.waitFor(() => expect(hints.criteriaHintByUrl.u1).toBe('zh-CN hint'));
    scope.stop();
  });
});
