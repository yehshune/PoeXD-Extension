// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { useMercenaryPicker } from '@/components/injected/mercenary/useMercenaryPicker';
import { createMercenaryCatalog, type MercenaryDataFile } from '@/utils/mercenary-data';
import type { CriteriaOverlayFormSnapshot } from '@/utils/criteria-overlay';
import { deferred, flushPromises } from './helpers/async-race-helpers';

const catalogData: MercenaryDataFile = {
  patch: '3.29.0',
  builds: [
    {
      tradeType: 'WarrantA',
      infamous: false,
      core: [0],
      main: [1],
      mainCount: 1,
      utility: [],
      utilityCount: 0,
    },
  ],
  skills: [
    { tradeId: 'mercenary.skill_1', slots: 'low', supports: [0] },
    { tradeId: 'mercenary.skill_2', slots: 'high', supports: [0] },
  ],
  supports: [{ tradeId: 'mercenary.support_10', tier: 1, family: 'Chain' }],
};

const catalogA = createMercenaryCatalog(catalogData, {
  patch: '3.29.0',
  builds: ['Build A'],
  skills: ['Skill A1', 'Skill A2'],
  supports: ['Chain A'],
});

const catalogB = createMercenaryCatalog(catalogData, {
  patch: '3.29.0',
  builds: ['Build B'],
  skills: ['Skill B1', 'Skill B2'],
  supports: ['Chain B'],
});

const emptyForm: CriteriaOverlayFormSnapshot = {
  name: null,
  type: 'WarrantA',
  disc: 'mercenary_warrant',
  term: null,
  stats: [],
};

describe('useMercenaryPicker async race hygiene (#66)', () => {
  it('discards superseded open() results and keeps loading true until the latest open settles', async () => {
    const firstCatalog = deferred<typeof catalogA>();
    const secondCatalog = deferred<typeof catalogB>();
    let call = 0;
    const loadCatalog = vi.fn(() => (++call === 1 ? firstCatalog.promise : secondCatalog.promise));
    const manager = {
      readFormSnapshot: vi.fn(async () => emptyForm),
      replaceStatGroup: vi.fn(async () => true),
      overlay: vi.fn(async () => true),
      updateStatGroup: vi.fn(async () => true),
    };

    const picker = useMercenaryPicker({ manager, loadCatalog });

    const p1 = picker.open({ mode: 'edit', groupIndex: 0 });
    const p2 = picker.open({ mode: 'batch' });

    // First (superseded) open rejects early -> must NOT flip loading=false or loadFailed=true
    firstCatalog.reject(new Error('stale error'));
    await p1;
    expect(picker.loading.value).toBe(true);
    expect(picker.loadFailed.value).toBe(false);
    expect(picker.mode.value).toBe('batch');

    // Second (current) open resolves -> populates catalogB and clears loading
    secondCatalog.resolve(catalogB);
    await p2;
    expect(picker.loading.value).toBe(false);
    expect(picker.loadFailed.value).toBe(false);
    expect(picker.catalog.value).toBe(catalogB);
    expect(picker.build.value?.name).toBe('Build B');
  });

  it('discards slower first open() resolving after faster second open()', async () => {
    const firstCatalog = deferred<typeof catalogA>();
    const secondCatalog = deferred<typeof catalogB>();
    let call = 0;
    const loadCatalog = vi.fn(() => (++call === 1 ? firstCatalog.promise : secondCatalog.promise));
    const manager = {
      readFormSnapshot: vi.fn(async () => emptyForm),
      replaceStatGroup: vi.fn(async () => true),
      overlay: vi.fn(async () => true),
      updateStatGroup: vi.fn(async () => true),
    };

    const picker = useMercenaryPicker({ manager, loadCatalog });

    const p1 = picker.open({ mode: 'edit', groupIndex: 0 });
    const p2 = picker.open({ mode: 'batch' });

    secondCatalog.resolve(catalogB);
    await p2;
    expect(picker.catalog.value).toBe(catalogB);

    firstCatalog.resolve(catalogA);
    await p1;
    expect(picker.catalog.value).toBe(catalogB);
    expect(picker.mode.value).toBe('batch');
  });

  it('ignores in-flight open() resolution after scope disposal', async () => {
    const pendingCatalog = deferred<typeof catalogA>();
    const manager = {
      readFormSnapshot: vi.fn(async () => emptyForm),
      replaceStatGroup: vi.fn(async () => true),
      overlay: vi.fn(async () => true),
      updateStatGroup: vi.fn(async () => true),
    };

    const scope = effectScope();
    const picker = scope.run(() =>
      useMercenaryPicker({ manager, loadCatalog: () => pendingCatalog.promise }),
    )!;

    const openPromise = picker.open({ mode: 'batch' });
    scope.stop();

    pendingCatalog.resolve(catalogA);
    await openPromise;
    expect(picker.catalog.value).toBeNull();
  });
});
