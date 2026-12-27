// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createPageFeatures } from '@/entrypoints/content/logic/page-features';
import type { TradePageRole } from '@/utils/live-search-contract';
import { createPageFeatureHealth } from '@/utils/page-feature-health';
import { DEFAULT_PREFERENCES, type Preferences } from '@/utils/preferences';
import { createFakePreferencesModule } from './helpers/content-page-runtime-harness';

function setup() {
  const health = createPageFeatureHealth();
  const { module: preferences } = createFakePreferencesModule();
  return { health, features: createPageFeatures({ version: 'poe2', preferences, health }) };
}

const activeFeatures = (pageRole: TradePageRole, changes: Partial<Preferences> = {}) => {
  const preferences = {
    ...DEFAULT_PREFERENCES,
    enableAutoTitle: true,
    sidebarModuleMarketAnalytics: true,
    ...changes,
  };
  return setup()
    .features.filter((feature) => feature.isActive({ pageRole, preferences }))
    .map(({ name }) => name);
};

describe('頁內功能清單', () => {
  it('依頁面角色與偏好啟用', () => {
    const everywhere = ['input-helpers', 'result-scroll-anchor-guard'];
    expect(activeFeatures('normal')).toEqual([
      ...everywhere,
      'search-page-title',
      'two-column-hint',
      'sale-capture',
    ]);
    // 主控台分頁的標題由主控台固定，也不提示雙欄
    expect(activeFeatures('live-search-primary')).toEqual([...everywhere, 'sale-capture']);
    expect(
      activeFeatures('normal', { enableAutoTitle: false, sidebarModuleMarketAnalytics: false }),
    ).toEqual([...everywhere, 'two-column-hint']);
  });

  it('輸入輔助裝好後回報正常，並登記清理', () => {
    const { health, features } = setup();
    const cleanups: (() => void)[] = [];
    features
      .find(({ name }) => name === 'input-helpers')!
      .install({
        pageRole: 'normal',
        preferences: DEFAULT_PREFERENCES,
        onRelease: (cleanup) => cleanups.push(cleanup),
      });
    expect([...health.readWorking('search')]).toEqual(['input-helpers']);
    expect(cleanups).toHaveLength(2);
    cleanups.forEach((cleanup) => cleanup());
  });
});
