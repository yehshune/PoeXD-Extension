import { shallowReadonly, shallowRef, type ShallowRef } from 'vue';
import { getTierFilterBounds } from '../utils';
import type { ModGroup, ModTier, SelectedModInfo } from '../types';

export function useModSelection() {
  const selectedModsMap = shallowRef<Map<string, SelectedModInfo>>(new Map());

  const isModSelected = (modId: string, affinity: string) => {
    return selectedModsMap.value.has(`${modId}_${affinity}`);
  };

  const isTierSelected = (modId: string, tierIndex: number, affinity: string) => {
    const info = selectedModsMap.value.get(`${modId}_${affinity}`);
    if (info && info.selectedTierIndex !== undefined) {
      return tierIndex >= info.selectedTierIndex;
    }
    return false;
  };

  const toggleModSelection = (mod: ModGroup, currentAffinity: string) => {
    const key = `${mod.id}_${currentAffinity}`;
    const newMap = new Map(selectedModsMap.value);
    if (newMap.has(key) && newMap.get(key)?.selectedTierIndex === undefined) {
      newMap.delete(key);
    } else {
      newMap.set(key, {
        id: mod.id,
        officialId: mod.officialId,
        ids: mod.ids,
        key: mod.key,
        displayKey: mod.displayKey,
        displayTemplate: mod.displayTemplate,
        affinities: [currentAffinity],
      });
    }
    selectedModsMap.value = newMap;
  };

  const toggleTierSelection = (
    mod: ModGroup,
    tier: ModTier,
    tierIndex: number,
    currentAffinity: string,
  ) => {
    const key = `${mod.id}_${currentAffinity}`;
    const newMap = new Map(selectedModsMap.value);

    if (newMap.has(key) && newMap.get(key)?.selectedTierIndex === tierIndex) {
      newMap.delete(key);
    } else {
      const { atLeast } = getTierFilterBounds(mod.key, tier);
      newMap.set(key, {
        id: mod.id,
        officialId: tier.id || tier.officialId || mod.officialId,
        ids: tier.ids || mod.ids,
        key: mod.key,
        displayKey: mod.displayKey,
        displayTemplate: mod.displayTemplate,
        affinities: [currentAffinity],
        ...atLeast,
        selectedTierIndex: tierIndex,
      });
    }
    selectedModsMap.value = newMap;
  };

  const removeSelection = (key: string) => {
    if (!selectedModsMap.value.has(key)) return;
    const newMap = new Map(selectedModsMap.value);
    newMap.delete(key);
    selectedModsMap.value = newMap;
  };

  const selectMods = (entries: ReadonlyArray<{ mod: ModGroup; affinity: string }>) => {
    const newMap = new Map(selectedModsMap.value);
    let changed = false;
    for (const { mod, affinity } of entries) {
      const hasId = Boolean(mod.officialId || (mod.ids && mod.ids.length > 0));
      if (!hasId) continue;
      const key = `${mod.id}_${affinity}`;
      if (!newMap.has(key)) {
        newMap.set(key, {
          id: mod.id,
          officialId: mod.officialId,
          ids: mod.ids,
          key: mod.key,
          displayKey: mod.displayKey,
          displayTemplate: mod.displayTemplate,
          affinities: [affinity],
        });
        changed = true;
      }
    }
    if (changed) selectedModsMap.value = newMap;
  };

  const toggleMaxLimit = (key: string, currentTypeGroups: readonly ModGroup[]) => {
    const info = selectedModsMap.value.get(key);
    if (!info) return;
    const newMap = new Map(selectedModsMap.value);
    const modObj = currentTypeGroups.find((m) => m.id === info.id);
    const tier =
      info.selectedTierIndex !== undefined ? modObj?.tiers?.[info.selectedTierIndex] : undefined;
    // 負值階級（市集填 -18）的「至少此階」在最大值，上限改在最小值
    const capField = tier?.tradeNegated ? 'mins' : 'maxs';
    if (info[capField]) {
      newMap.set(key, { ...info, [capField]: undefined });
    } else if (modObj && tier) {
      const { cap } = getTierFilterBounds(modObj.key, tier);
      newMap.set(key, { ...info, [capField]: cap });
    } else {
      newMap.set(key, { ...info });
    }
    selectedModsMap.value = newMap;
  };

  const clearAllSelection = () => {
    if (selectedModsMap.value.size === 0) return;
    selectedModsMap.value = new Map();
  };

  const applyT1ToSelected = (
    currentTypeGroups: ModGroup[],
    resolveTierIndex?: (mod: ModGroup, localTierIndex: number) => number,
  ) => {
    const newMap = new Map(selectedModsMap.value);
    const updatedMap = new Map<string, SelectedModInfo>();

    newMap.forEach((info, mapKey) => {
      const modObj = currentTypeGroups.find((m) => m.id === info.id);
      if (modObj && modObj.tiers && modObj.tiers.length > 0) {
        const localIdx = modObj.tiers.length - 1; // T1 最強 (在我們的 sorted list 中最後一個是 T1 最強)
        const tIdx = resolveTierIndex ? resolveTierIndex(modObj, localIdx) : localIdx;
        const tier = modObj.tiers[localIdx];
        const { atLeast } = getTierFilterBounds(modObj.key, tier);

        updatedMap.set(mapKey, {
          id: info.id,
          officialId: tier.id || tier.officialId || modObj.officialId,
          ids: tier.ids || modObj.ids,
          key: info.key,
          displayKey: info.displayKey,
          displayTemplate: info.displayTemplate,
          affinities: info.affinities,
          ...atLeast,
          selectedTierIndex: tIdx,
        });
      } else {
        updatedMap.set(mapKey, info);
      }
    });
    selectedModsMap.value = updatedMap;
  };

  return {
    selectedModsMap: shallowReadonly(selectedModsMap) as Readonly<
      ShallowRef<ReadonlyMap<string, SelectedModInfo>>
    >,
    isModSelected,
    isTierSelected,
    toggleModSelection,
    toggleTierSelection,
    removeSelection,
    selectMods,
    toggleMaxLimit,
    clearAllSelection,
    applyT1ToSelected,
  };
}
