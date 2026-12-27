import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPageFeatureLifecycle,
  type PageFeature,
} from '@/entrypoints/content/logic/page-feature-lifecycle';
import { createPageFeatureHealth } from '@/utils/page-feature-health';
import { DEFAULT_PREFERENCES, type Preferences } from '@/utils/preferences';

const prefs = (changes: Partial<Preferences> = {}): Readonly<Preferences> => ({
  ...DEFAULT_PREFERENCES,
  ...changes,
});

let log: string[];

function fakeFeature(name: string, overrides: Partial<PageFeature> = {}): PageFeature {
  return {
    name,
    statusId: null,
    isActive: () => true,
    install: ({ onRelease }) => {
      log.push(`install:${name}`);
      onRelease(() => log.push(`release:${name}`));
      return () => log.push(`apply:${name}`);
    },
    ...overrides,
  };
}

beforeEach(() => {
  log = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('頁內功能生命週期', () => {
  it('安裝前的偏好變更不觸發功能；安裝後推送，釋放時依相反順序', () => {
    const lifecycle = createPageFeatureLifecycle(
      [fakeFeature('a'), fakeFeature('b')],
      createPageFeatureHealth(),
    );
    lifecycle.applyPreferences(prefs());
    expect(log).toEqual([]);

    lifecycle.install('normal', prefs());
    lifecycle.applyPreferences(prefs());
    lifecycle.dispose();
    expect(log).toEqual(['install:a', 'install:b', 'apply:a', 'apply:b', 'release:b', 'release:a']);

    lifecycle.applyPreferences(prefs());
    lifecycle.install('normal', prefs());
    lifecycle.dispose();
    expect(log).toHaveLength(6);
  });

  it('依角色與偏好決定是否啟用；關閉就釋放，重新啟用再安裝', () => {
    const feature = fakeFeature('title', {
      isActive: ({ pageRole, preferences }) => pageRole === 'normal' && preferences.enableAutoTitle,
    });
    const primary = createPageFeatureLifecycle([feature], createPageFeatureHealth());
    primary.install('live-search-primary', prefs({ enableAutoTitle: true }));
    primary.applyPreferences(prefs({ enableAutoTitle: true }));
    expect(log).toEqual([]);

    const normal = createPageFeatureLifecycle([feature], createPageFeatureHealth());
    normal.install('normal', prefs({ enableAutoTitle: true }));
    normal.applyPreferences(prefs({ enableAutoTitle: false }));
    normal.applyPreferences(prefs({ enableAutoTitle: false }));
    normal.applyPreferences(prefs({ enableAutoTitle: true }));
    expect(log).toEqual(['install:title', 'release:title', 'install:title']);
  });

  it('安裝到一半失敗時釋放已裝的部分並標為暫停，其他功能照常', () => {
    const health = createPageFeatureHealth();
    const install = vi.fn<PageFeature['install']>(({ onRelease }) => {
      onRelease(() => log.push('release:partial'));
      throw new TypeError('官方結構改了');
    });
    const lifecycle = createPageFeatureLifecycle(
      [fakeFeature('broken', { statusId: 'input-helpers', install }), fakeFeature('b')],
      health,
    );
    lifecycle.install('normal', prefs());
    expect(log).toEqual(['release:partial', 'install:b']);
    expect(health.read()).toMatchObject([{ feature: 'input-helpers', reason: 'error' }]);

    lifecycle.applyPreferences(prefs());
    expect(install).toHaveBeenCalledTimes(1);
  });

  it('套用偏好失敗一次就釋放，之後不再安裝；不顯示狀態的功能只記錄錯誤', () => {
    const health = createPageFeatureHealth();
    const apply = vi.fn(() => {
      throw new Error('boom');
    });
    const lifecycle = createPageFeatureLifecycle(
      [
        fakeFeature('hidden', {
          install: ({ onRelease }) => {
            onRelease(() => log.push('release:hidden'));
            return apply;
          },
        }),
        fakeFeature('b'),
      ],
      health,
    );
    lifecycle.install('normal', prefs());
    lifecycle.applyPreferences(prefs());
    lifecycle.applyPreferences(prefs());

    expect(apply).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['install:b', 'release:hidden', 'apply:b', 'apply:b']);
    expect(health.read()).toEqual([]);
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('擴充已被重新載入時往外拋，不算功能故障', () => {
    const health = createPageFeatureHealth();
    const lifecycle = createPageFeatureLifecycle(
      [
        fakeFeature('stale', {
          statusId: 'input-helpers',
          install: () => {
            throw new Error('Extension context invalidated.');
          },
        }),
      ],
      health,
    );
    expect(() => lifecycle.install('normal', prefs())).toThrow('Extension context invalidated');
    expect(health.read()).toEqual([]);
  });
});
