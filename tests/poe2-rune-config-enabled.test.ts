import { effectScope } from 'vue';
import { describe, expect, it, vi } from 'vitest';

type PrefListener = (snapshot: { enableItemNormalizer: boolean }) => void;
const prefListeners = new Set<PrefListener>();

vi.mock('@/utils/preferences', () => ({
  getPreferences: vi.fn(async () => ({
    ok: true,
    value: {
      subscribe: (listener: PrefListener) => {
        prefListeners.add(listener);
        listener({ enableItemNormalizer: true });
        return () => prefListeners.delete(listener);
      },
    },
  })),
}));
vi.mock('@/utils/poe2-normalizer/preset-storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/poe2-normalizer/preset-storage')>()),
  createChromeRuneSelectionStorage: () => ({ load: async () => null }),
  subscribePoe2RuneConfigChanges: () => () => {},
}));
vi.mock('@/utils/poe2-normalizer/socketables', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/poe2-normalizer/socketables')>()),
  loadPoE2Socketables: async () => undefined,
}));
vi.mock('@/utils/tw-currency-exchange', () => ({ loadCurrencyExchangeIdMap: async () => ({}) }));

import { usePoe2RuneConfig } from '@/components/sidebar/composables/usePoe2RuneConfig';

describe('usePoe2RuneConfig 跟隨「符文覆寫」模組開關', () => {
  it('enableItemNormalizer 關閉時 enabled 變為 false，結束作用域後取消訂閱', async () => {
    const scope = effectScope();
    const config = scope.run(() => usePoe2RuneConfig('poe2'))!;
    await vi.waitFor(() => expect(prefListeners.size).toBe(1));
    expect(config.enabled.value).toBe(true);

    for (const listener of prefListeners) listener({ enableItemNormalizer: false });
    expect(config.enabled.value).toBe(false);

    scope.stop();
    expect(prefListeners.size).toBe(0);
  });

  it('active: false 時停用載入與訂閱並維持 enabled 為 false', async () => {
    const scope = effectScope();
    const config = scope.run(() => usePoe2RuneConfig('poe2', { active: false }))!;
    await Promise.resolve();
    expect(config.enabled.value).toBe(false);
    expect(prefListeners.size).toBe(0);
    scope.stop();
  });
});
