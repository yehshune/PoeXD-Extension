<script setup lang="ts">
/**
 * 快捷篩選列的薄殼宿主 SFC：
 * 承載 Reka `ConfigProvider`（將 Popover 傳送至 Shadow DOM 內的 `portalRoot`），
 * 確保所有懸停面板完整繼承 PoeXD Theme × Scale × Density，並與官方頁面樣式隔離。
 * 按「編輯」時快捷列換成同位置的 `FilterShortcutEditBar` 就地編輯。
 */
import { nextTick, useTemplateRef } from 'vue';
import { ConfigProvider } from 'reka-ui';
import type { FilterShortcutViewEntry } from '@/entrypoints/content/logic/filter-shortcut-controller';
import type {
  FilterShortcutDefinition,
  FilterShortcutNumericValue,
  FilterShortcutsPosition,
} from '@/utils/filter-shortcuts';
import type { PoeVersion } from '@/utils/trade-context';
import FilterShortcutEditBar from './FilterShortcutEditBar.vue';
import FilterShortcutRow from './FilterShortcutRow.vue';

const {
  portal,
  entries,
  hasAnyOn,
  openPopoverKey,
  editing,
  gameVersion,
  shortcuts,
  barPosition = 'bottom',
  barSticky = true,
  iconOnly = false,
  showActiveFiltersToggle = false,
  activeFiltersOnly = false,
  activeFiltersCount = 0,
} = defineProps<{
  portal: HTMLElement | null;
  entries: readonly FilterShortcutViewEntry[];
  hasAnyOn: boolean;
  openPopoverKey: string | null;
  editing: boolean;
  gameVersion: PoeVersion;
  shortcuts: readonly FilterShortcutDefinition[];
  barPosition?: FilterShortcutsPosition;
  barSticky?: boolean;
  iconOnly?: boolean;
  showActiveFiltersToggle?: boolean;
  activeFiltersOnly?: boolean;
  activeFiltersCount?: number;
}>();

const emit = defineEmits<{
  toggle: [key: string];
  openPopover: [key: string];
  closePopover: [];
  setNumeric: [key: string, value: FilterShortcutNumericValue | null];
  pickOption: [key: string, value: string];
  clearOne: [key: string];
  clearAll: [];
  startEditing: [];
  stopEditing: [];
  updateShortcuts: [next: FilterShortcutDefinition[]];
  updatePosition: [position: FilterShortcutsPosition];
  updateSticky: [sticky: boolean];
  updateIconOnly: [iconOnly: boolean];
  toggleActiveFilters: [];
}>();

const rootRef = useTemplateRef<HTMLElement>('rootRef');

/** 「完成」按鈕隨編輯列消失，把焦點接回「編輯」按鈕 */
const handleDone = async () => {
  emit('stopEditing');
  await nextTick();
  rootRef.value
    ?.querySelector<HTMLElement>('[data-testid="shortcut-start-editing"]')
    ?.focus({ preventScroll: true });
};
</script>

<template>
  <ConfigProvider :teleport-to="portal ?? undefined" :scroll-body="false">
    <div ref="rootRef" class="relative w-full">
      <FilterShortcutEditBar
        v-if="editing"
        :game-version="gameVersion"
        :shortcuts="shortcuts"
        :bar-position="barPosition"
        :bar-sticky="barSticky"
        :icon-only="iconOnly"
        @update="emit('updateShortcuts', $event)"
        @update-position="emit('updatePosition', $event)"
        @update-sticky="emit('updateSticky', $event)"
        @update-icon-only="emit('updateIconOnly', $event)"
        @done="handleDone"
      />
      <FilterShortcutRow
        v-else
        :entries="entries"
        :icon-only="iconOnly"
        :has-any-on="hasAnyOn"
        :open-popover-key="openPopoverKey"
        :bar-position="barPosition"
        :show-active-filters-toggle="showActiveFiltersToggle"
        :active-filters-only="activeFiltersOnly"
        :active-filters-count="activeFiltersCount"
        @toggle="emit('toggle', $event)"
        @open-popover="emit('openPopover', $event)"
        @close-popover="emit('closePopover')"
        @set-numeric="(key, value) => emit('setNumeric', key, value)"
        @pick-option="(key, value) => emit('pickOption', key, value)"
        @clear-one="emit('clearOne', $event)"
        @clear-all="emit('clearAll')"
        @start-editing="emit('startEditing')"
        @toggle-active-filters="emit('toggleActiveFilters')"
      />
    </div>
  </ConfigProvider>
</template>
