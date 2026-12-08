<script setup lang="ts">
/**
 * 快捷篩選頁內設定彈窗外殼：
 * - 掛載於快捷篩選列齒輪按鈕正上方，透過 Shadow DOM `ConfigProvider` 完整繼承
 *   PoeXD Theme × Scale × Density 契約（`bg-popover`、`border-border`、`rounded-md`、`shadow-xl`）。
 * - 內部由 `FilterShortcutSettings` 提供「清單 ↔ 編輯」兩段式切換與固定底部操作列。
 */
import { onMounted, onUnmounted } from 'vue';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import type { FilterShortcutDefinition } from '@/utils/filter-shortcuts';
import FilterShortcutSettings from '@/components/sidebar/settings/FilterShortcutSettings.vue';

const { gameVersion, shortcuts } = defineProps<{
  gameVersion: PoeVersion;
  shortcuts: readonly FilterShortcutDefinition[];
}>();

const emit = defineEmits<{
  update: [next: FilterShortcutDefinition[]];
  restoreDefaults: [];
  close: [];
}>();

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  emit('close');
};

onMounted(() => {
  document.addEventListener('keydown', handleKeydown);
});

onUnmounted(() => {
  document.removeEventListener('keydown', handleKeydown);
});
</script>

<template>
  <section
    class="absolute right-0 bottom-[calc(100%+var(--pxd-space-sm))] z-(--pxd-z-floating) flex max-h-[min(var(--pxd-temporary-search-dialog-max-height,520px),calc(100vh-96px))] w-[min(var(--pxd-temporary-search-dialog-width,420px),calc(100vw-32px))] flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-xl"
    role="dialog"
    :aria-label="t('filterShortcuts.settings.title')"
    data-testid="filter-shortcut-configurator"
    @click.stop
  >
    <FilterShortcutSettings
      :game-version="gameVersion"
      :shortcuts="shortcuts"
      closable
      @update="emit('update', $event)"
      @restore-defaults="emit('restoreDefaults')"
      @close="emit('close')"
    />
  </section>
</template>
