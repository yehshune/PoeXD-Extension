<script setup lang="ts">
/**
 * 快捷篩選列與頁內設定彈窗的薄殼宿主 SFC：
 * 承載 Reka `ConfigProvider`（將所有 Popover / Select 傳送至 Shadow DOM 內的 `portalRoot`），
 * 確保所有彈出層完整繼承 PoeXD Theme × Scale × Density，並與官方頁面樣式隔離。
 */
import { ConfigProvider } from 'reka-ui';
import type { FilterShortcutViewEntry } from '@/entrypoints/content/logic/filter-shortcut-controller';
import type {
  FilterShortcutDefinition,
  FilterShortcutNumericValue,
} from '@/utils/filter-shortcuts';
import type { PoeVersion } from '@/utils/trade-context';
import FilterShortcutConfigurator from './FilterShortcutConfigurator.vue';
import FilterShortcutRow from './FilterShortcutRow.vue';

const { portal, gameVersion, shortcuts, entries, hasAnyOn, openPopoverKey, settingsOpen } =
  defineProps<{
    portal: HTMLElement | null;
    gameVersion: PoeVersion;
    shortcuts: readonly FilterShortcutDefinition[];
    entries: readonly FilterShortcutViewEntry[];
    hasAnyOn: boolean;
    openPopoverKey: string | null;
    settingsOpen: boolean;
  }>();

const emit = defineEmits<{
  updateShortcuts: [next: FilterShortcutDefinition[]];
  restoreDefaults: [];
  closeSettings: [];
  toggle: [key: string];
  openPopover: [key: string];
  closePopover: [];
  setNumeric: [key: string, value: FilterShortcutNumericValue | null];
  pickOption: [key: string, value: string];
  clearOne: [key: string];
  clearAll: [];
  openSettings: [];
}>();
</script>

<template>
  <ConfigProvider :teleport-to="portal ?? undefined" :scroll-body="false">
    <div class="relative w-full">
      <FilterShortcutConfigurator
        v-if="settingsOpen"
        :game-version="gameVersion"
        :shortcuts="shortcuts"
        @update="emit('updateShortcuts', $event)"
        @restore-defaults="emit('restoreDefaults')"
        @close="emit('closeSettings')"
      />

      <FilterShortcutRow
        :entries="entries"
        :has-any-on="hasAnyOn"
        :open-popover-key="openPopoverKey"
        :settings-open="settingsOpen"
        @toggle="emit('toggle', $event)"
        @open-popover="emit('openPopover', $event)"
        @close-popover="emit('closePopover')"
        @set-numeric="(key, value) => emit('setNumeric', key, value)"
        @pick-option="(key, value) => emit('pickOption', key, value)"
        @clear-one="emit('clearOne', $event)"
        @clear-all="emit('clearAll')"
        @open-settings="emit('openSettings')"
      />
    </div>
  </ConfigProvider>
</template>
