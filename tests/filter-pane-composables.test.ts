// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import type { CategoryGroup, ModGroup } from '@/components/sidebar/types';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import { getTradeMapping } from '@/components/sidebar/mapping-registry';
import { useAffixFilter } from '@/components/sidebar/composables/useAffixFilter';
import { useOfficialCategorySync } from '@/components/sidebar/composables/useOfficialCategorySync';
import { useItemTypeSelector } from '@/components/sidebar/composables/useItemTypeSelector';
import {
  clearTierCategorySelectionTarget,
  setTierCategorySelectionTarget,
} from '@/utils/tier-slot-registry';
import { cleanupTrackedVueResources, flushPromises, withSetup } from './helpers/vue-test';

const makeMod = (overrides: Partial<ModGroup> = {}): ModGroup => ({
  id: 'mod_life',
  officialId: 'explicit.stat_life',
  key: '+# to maximum Life',
  displayKey: '最大生命',
  displayTemplate: '+# 最大生命',
  details: 'Lv.1',
  generation_type: '1',
  affinities: ['normal'],
  tiers: [
    {
      id: 'explicit.stat_life',
      officialId: 'explicit.stat_life',
      key: '+# to maximum Life',
      level: '1',
      values: [['10', '20']],
      types: ['body-armour'],
      displayKey: '最大生命',
      displayTemplate: '+# 最大生命',
      generation_type: '1',
      affinities: ['normal'],
    },
  ],
  ...overrides,
});

describe('useAffixFilter 換行字元', () => {
  it('useAffixFilter does not falsely match escaped \\n when searching for "\\" or "n"', async () => {
    vi.useFakeTimers();
    try {
      const modWithEscapedNewline = {
        id: 'mod_escaped_newline',
        key: 'foo\\nbar',
        displayKey: '效果持續時間免疫點燃\\n使用時移除燃燒狀態',
        displayTemplate: '效果持續時間免疫點燃\\n使用時移除燃燒狀態',
        details: 'Lv.1',
        generation_type: '2',
        affinities: ['normal'],
        tiers: [],
      };
      const rawModsData = shallowRef<Record<string, unknown>>({
        [modWithEscapedNewline.key]: [],
      });
      const currentTypeGroups = shallowRef([modWithEscapedNewline]);

      const filter = useAffixFilter({
        rawModsData,
        currentTypeGroups,
        getCategoryLabel: (a) => a,
        getCategoryPriority: () => 0,
      });

      filter.searchQuery.value = '\\';
      await nextTick();
      vi.advanceTimersByTime(300);
      await nextTick();
      expect(filter.filteredModTotalCount.value).toBe(0);

      filter.searchQuery.value = 'n';
      await nextTick();
      vi.advanceTimersByTime(300);
      await nextTick();
      expect(filter.filteredModTotalCount.value).toBe(0);

      filter.searchQuery.value = '免疫點燃 移除燃燒';
      await nextTick();
      vi.advanceTimersByTime(300);
      await nextTick();
      expect(filter.filteredModTotalCount.value).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('useAffixFilter matches CJK queries that span a literal or real newline', async () => {
    vi.useFakeTimers();
    try {
      const escapedMod = {
        id: 'mod_cjk_escaped',
        key: 'immune to ignite\\nremoves burning',
        displayKey: '效果持續時間免疫點燃\\n使用時移除燃燒狀態',
        displayTemplate: '效果持續時間免疫點燃\\n使用時移除燃燒狀態',
        details: 'Lv.1',
        generation_type: '2',
        affinities: ['normal'],
        tiers: [],
      };
      const realNewlineMod = {
        ...escapedMod,
        id: 'mod_cjk_real',
        key: 'grants onslaught\nwhile active',
        displayKey: '獲得猛攻\n持續期間',
        displayTemplate: '獲得猛攻\n持續期間',
      };
      const rawModsData = shallowRef<Record<string, unknown>>({
        [escapedMod.key]: [],
        [realNewlineMod.key]: [],
      });
      const currentTypeGroups = shallowRef([escapedMod, realNewlineMod]);

      const filter = useAffixFilter({
        rawModsData,
        currentTypeGroups,
        getCategoryLabel: (a) => a,
        getCategoryPriority: () => 0,
      });

      const search = async (query: string) => {
        filter.searchQuery.value = query;
        await nextTick();
        vi.advanceTimersByTime(300);
        await nextTick();
        return filter.filteredModTotalCount.value;
      };

      expect(await search('點燃使用')).toBe(1);
      expect(await search('猛攻持續')).toBe(1);
      expect(await search('ignite removes')).toBe(1);
      expect(await search('點燃\\n')).toBe(0); // 跳脫的 `\n` 已還原，不殘留反斜線
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useOfficialCategorySync', () => {
  afterEach(() => {
    cleanupTrackedVueResources();
  });

  it('queues detected equipment type until availableTypes loads without flush:sync, and syncs official category', async () => {
    const selectedType = shallowRef('body-armour');
    const availableTypes = shallowRef<string[]>([]);
    const isOpen = shallowRef(false);
    const affixDemoMode = shallowRef(false);
    const onTypeAutoSwitched = vi.fn();
    const mapping = getTradeMapping('poe1');

    const setOfficialEvents: Array<{ option: string }> = [];
    const offSet = listenPoeEvent('poexd-set-official-category', (detail) => {
      setOfficialEvents.push(detail);
    });

    const { result, unmount } = withSetup(() =>
      useOfficialCategorySync({
        version: 'poe1',
        selectedType,
        availableTypes,
        typeRowConfigs: mapping.typeRowConfigs,
        getTypeName: (k) => mapping.typeNames[k] || k,
        isOpen,
        affixDemoMode,
        onTypeAutoSwitched,
      }),
    );

    // Event arrives before availableTypes is hydrated
    dispatchPoeEvent('poexd-equipment-type-changed', { type: 'helmet' });
    expect(selectedType.value).toBe('body-armour');

    // Hydrate availableTypes -> pending detected type is applied automatically
    availableTypes.value = ['body-armour', 'helmet', 'boots'];
    await nextTick();
    expect(selectedType.value).toBe('helmet');
    expect(onTypeAutoSwitched).toHaveBeenCalledTimes(1);

    // User switches locally to boots -> syncableOfficialCategory becomes non-null
    selectedType.value = 'boots';
    await nextTick();
    expect(result.syncableOfficialCategory.value?.mainCategory).toBe('boots');

    result.syncOfficialCategory();
    expect(setOfficialEvents).toHaveLength(1);
    expect(result.syncableOfficialCategory.value).toBeNull();

    unmount();
    offSet();
  });
});

describe('useItemTypeSelector', () => {
  afterEach(() => {
    clearTierCategorySelectionTarget();
    cleanupTrackedVueResources();
  });

  it('opens centered dialog on external trigger, records recent types, and handles tier target selection', async () => {
    const selectedType = shallowRef('body-armour');
    const availableTypes = shallowRef(['body-armour', 'helmet', 'boots']);
    const isOpen = shallowRef(true);
    const affixDemoMode = shallowRef(false);
    const mapping = getTradeMapping('poe1');
    const openChanges: boolean[] = [];
    const syncedTypes: string[] = [];
    const syncOnSelect = shallowRef(false);
    const onSyncSelectedType = vi.fn(() => selectedType.value);

    const statCatEvents: Array<Record<string, unknown>> = [];
    const offStatCat = listenPoeEvent('poexd-update-stat-category', (detail) => {
      statCatEvents.push(detail as unknown as Record<string, unknown>);
    });

    const { result, unmount } = withSetup(() =>
      useItemTypeSelector({
        selectedType,
        availableTypes,
        typeNames: mapping.typeNames,
        tradeMapping: mapping,
        isOpen,
        affixDemoMode,
        getTypeName: (k) => (mapping.typeNames[k] || k).replace(/\s*\([^)]*\)/g, '').trim(),
        getPopoverPanel: () => null,
        getDialogPanel: () => null,
        onOpenChange: (open) => openChanges.push(open),
        syncOfficialOnTypeSelect: syncOnSelect,
        onSyncOfficialCategory: (type) => syncedTypes.push(type),
        onSyncSelectedType,
      }),
    );

    // Selecting normally updates selectedType and recentTypeOptions
    await result.selectTypeOption('helmet');
    expect(selectedType.value).toBe('helmet');
    expect(result.recentTypeOptions.value.map((o) => o.key)).toEqual(['helmet']);
    expect(onSyncSelectedType).not.toHaveBeenCalled();

    // 勾選同步後，親手選擇類別會在類別更新後套用；導覽示範不動官方表單
    syncOnSelect.value = true;
    affixDemoMode.value = true;
    await result.selectTypeOption('body-armour');
    expect(onSyncSelectedType).not.toHaveBeenCalled();
    affixDemoMode.value = false;
    await result.selectTypeOption('helmet');
    expect(onSyncSelectedType).toHaveReturnedWith('helmet');
    syncOnSelect.value = false;

    // External trigger opens centered dialog
    setTierCategorySelectionTarget({
      groupIndex: 0,
      filterIndex: 1,
      bindingId: 'b1',
      currentCategory: 'boots',
      availableTypes: ['boots', 'helmet'],
    });
    dispatchPoeEvent('poexd-trigger-select-type-modal');
    await flushPromises();
    expect(result.isTypeDialogOpen.value).toBe(true);
    expect(result.isTypePopoverOpen.value).toBe(false);
    expect(openChanges).toContain(true);

    syncOnSelect.value = true;
    await result.selectTypeOption('boots');
    expect(statCatEvents).toHaveLength(1);
    expect(statCatEvents[0]).toMatchObject({ groupIndex: 0, filterIndex: 1, category: 'boots' });
    expect(syncedTypes).toEqual(['boots']);
    expect(result.isSelectDropdownOpen.value).toBe(false);

    unmount();
    offStatCat();
  });
});
