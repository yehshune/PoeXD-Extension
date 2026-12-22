// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, effectScope, h, nextTick, shallowRef, type App, type EffectScope } from 'vue';
import FilterSelectedPanel from '@/components/sidebar/FilterSelectedPanel.vue';
import { useTargetGroupFilters } from '@/components/sidebar/composables/useTargetGroupFilters';
import type { CriteriaOverlayFormSnapshot } from '@/utils/criteria-overlay';
import { flushPromises } from './helpers/async-race-helpers';

type Snapshot = CriteriaOverlayFormSnapshot;

const snapshotWith = (...ids: string[]) =>
  ({
    stats: ids.map((id) => ({ type: 'and', filters: [{ id, value: { min: 100 } }] })),
  }) as unknown as Snapshot;

describe('詞綴選擇器：目標群組現有條件', () => {
  let scope: EffectScope;

  beforeEach(() => {
    scope = effectScope();
  });

  afterEach(() => {
    scope.stop();
    vi.restoreAllMocks();
  });

  const setup = (readSnapshot: () => Promise<Snapshot>, open = true) => {
    const isOpen = shallowRef(open);
    const targetGroupIndex = shallowRef(0);
    const { targetGroupFilters } = scope.run(() =>
      useTargetGroupFilters({
        version: 'poe2',
        isOpen,
        targetGroupIndex,
        readSnapshot,
        loadDictionaries: async () => undefined,
      }),
    )!;
    return { isOpen, targetGroupIndex, targetGroupFilters };
  };

  it('只在開啟時讀取，並在切換目標群組後改列該群組的條件', async () => {
    const readSnapshot = vi.fn(async () => snapshotWith('stat.a', 'stat.b'));
    const { isOpen, targetGroupIndex, targetGroupFilters } = setup(readSnapshot, false);
    await flushPromises();
    expect(readSnapshot).not.toHaveBeenCalled();

    isOpen.value = true;
    await flushPromises();
    expect(targetGroupFilters.value.map((filter) => filter.key)).toEqual(['0:stat.a']);
    expect(targetGroupFilters.value[0].range).toContain('100');

    targetGroupIndex.value = 1;
    await flushPromises();
    expect(targetGroupFilters.value.map((filter) => filter.key)).toEqual(['0:stat.b']);

    isOpen.value = false;
    await nextTick();
    expect(targetGroupFilters.value).toEqual([]);
  });

  it('忽略切換群組前送出、較晚回來的結果', async () => {
    const resolvers: ((snapshot: Snapshot) => void)[] = [];
    const { targetGroupIndex, targetGroupFilters } = setup(
      () => new Promise((resolve) => resolvers.push(resolve)),
    );
    targetGroupIndex.value = 1;
    await nextTick();

    resolvers[1](snapshotWith('stat.a', 'stat.new'));
    await flushPromises();
    resolvers[0](snapshotWith('stat.old', 'stat.old'));
    await flushPromises();
    expect(targetGroupFilters.value.map((filter) => filter.key)).toEqual(['0:stat.new']);
  });

  it('讀取失敗時留空並記錄警告，不拋出例外', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { targetGroupFilters } = setup(async () => {
      throw new Error('no response');
    });
    await flushPromises();
    expect(targetGroupFilters.value).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('面板列出現有條件與群組編號；沒有條件時仍指出要加入哪一組，第一組則不顯示', async () => {
    const host = document.createElement('div');
    const filters = shallowRef([
      { key: '0:a', lines: ['最大生命'], range: '≥100', disabled: false },
      { key: '1:b', lines: ['火焰抗性'], range: '≥30', disabled: true },
    ]);
    const targetGroupIndex = shallowRef(1);
    const app: App = createApp(() =>
      h(FilterSelectedPanel, {
        selectedCount: 0,
        groupedSelectedMods: [],
        currentTypeGroups: [],
        targetGroupIndex: targetGroupIndex.value,
        targetGroupFilters: filters.value,
      }),
    );
    app.mount(host);

    const section = host.querySelector('[data-target-group-filters]');
    expect(section?.querySelector('h3')?.textContent?.trim()).toBe('群組 2 已有 2');
    const rows = Array.from(section!.querySelectorAll('li')).map((row) => row.textContent);
    expect(rows[0]).toContain('最大生命');
    expect(rows[0]).toContain('≥100');
    expect(rows[1]).toContain('已停用');

    filters.value = [];
    await nextTick();
    expect(host.querySelector('[data-target-group-filters]')?.textContent?.trim()).toBe(
      '加入群組 2',
    );

    targetGroupIndex.value = 0;
    await nextTick();
    expect(host.querySelector('[data-target-group-filters]')).toBeNull();
    app.unmount();
  });
});
