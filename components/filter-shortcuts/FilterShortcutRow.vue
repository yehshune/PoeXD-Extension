<script setup lang="ts">
/**
 * PoeXD 官方搜尋列停靠式快捷篩選工作條（Host-Native PoE Controls Exception）：
 * - 無間距緊貼 `#trade .search-panel > .controls` 正上方，採煙燻毛玻璃底座與靠左對齊的工作台節奏。
 * - 採「流式內嵌展開鍵 + 2px 暖金左緣狀態條」：未啟用時為緊湊暗色方鍵，啟用或有記憶值時
 *   於正常版面流中自然展開並排顯示數值（如 `80+`、`75–82`、`稀有`），徹底杜絕字體遮擋隔壁按鈕。
 * - 滑鼠移入即時於上方展開選單（並依按鈕位置自動切換靠左／靠右對齊防裁切）；點擊開關或點選數值時
 *   不強制關閉懸停中的選單，游標移出後 140ms 自然收合。
 */
import { onMounted, onUnmounted, shallowRef, useTemplateRef } from 'vue';
import { Eraser, Settings } from '@lucide/vue';
import { t } from '@/utils/i18n';
import type { FilterShortcutViewEntry } from '@/entrypoints/content/logic/filter-shortcut-controller';
import type { FilterShortcutNumericValue } from '@/utils/filter-shortcuts';
import FilterShortcutPopover from './FilterShortcutPopover.vue';

const HOVER_CLOSE_DELAY_MS = 140;

const {
  entries,
  hasAnyOn,
  openPopoverKey = null,
  settingsOpen = false,
} = defineProps<{
  entries: readonly FilterShortcutViewEntry[];
  hasAnyOn: boolean;
  openPopoverKey?: string | null;
  settingsOpen?: boolean;
}>();

const emit = defineEmits<{
  toggle: [key: string];
  openPopover: [key: string];
  closePopover: [];
  setNumeric: [key: string, value: FilterShortcutNumericValue | null];
  pickOption: [key: string, value: string];
  clearOne: [key: string];
  clearAll: [];
  openSettings: [];
}>();

const rowRef = useTemplateRef<HTMLElement>('rowRef');
const popoverAlign = shallowRef<'left' | 'right'>('left');
let closeTimer: ReturnType<typeof setTimeout> | null = null;

const cancelCloseTimer = () => {
  if (closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
};

const computeAlignForItem = (itemEl: HTMLElement | null): 'left' | 'right' => {
  const rowEl = rowRef.value;
  if (!rowEl || !itemEl) return 'left';
  const rowRect = rowEl.getBoundingClientRect();
  const itemRect = itemEl.getBoundingClientRect();
  if (rowRect.width <= 0) return 'left';
  const itemCenter = itemRect.left - rowRect.left + itemRect.width / 2;
  return itemCenter > rowRect.width * 0.58 ? 'right' : 'left';
};

const handleItemEnter = (entry: FilterShortcutViewEntry, event: MouseEvent) => {
  cancelCloseTimer();
  if (entry.status === 'disabled' || settingsOpen) return;
  popoverAlign.value = computeAlignForItem(event.currentTarget as HTMLElement | null);
  emit('openPopover', entry.key);
};

const handleItemLeave = (key: string) => {
  cancelCloseTimer();
  closeTimer = setTimeout(() => {
    closeTimer = null;
    if (openPopoverKey === key) {
      emit('closePopover');
    }
  }, HOVER_CLOSE_DELAY_MS);
};

const handleDocumentClick = (event: MouseEvent) => {
  if (!openPopoverKey) return;
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  if (rowRef.value && path.includes(rowRef.value)) return;
  const target = event.target as Node | null;
  if (target && rowRef.value?.contains(target)) return;
  cancelCloseTimer();
  emit('closePopover');
};

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && openPopoverKey) {
    cancelCloseTimer();
    emit('closePopover');
  }
};

onMounted(() => {
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleKeydown);
});

onUnmounted(() => {
  cancelCloseTimer();
  document.removeEventListener('click', handleDocumentClick);
  document.removeEventListener('keydown', handleKeydown);
});
</script>

<template>
  <div
    ref="rowRef"
    class="pxd-fs-row"
    role="toolbar"
    :aria-label="t('filterShortcuts.title')"
    data-testid="filter-shortcut-row"
  >
    <div class="pxd-fs-chips">
      <div
        v-for="entry in entries"
        :key="entry.key"
        class="pxd-fs-item"
        :data-shortcut-key="entry.key"
        :data-status="entry.status"
        :data-remembered="entry.hasRememberedValue ? 'true' : 'false'"
        @mouseenter="handleItemEnter(entry, $event)"
        @mouseleave="handleItemLeave(entry.key)"
      >
        <button
          type="button"
          class="pxd-fs-key"
          :class="{
            'pxd-fs-key-compact': Boolean(entry.iconUrl) && !entry.badge,
            'pxd-fs-key-on': entry.status === 'on',
            'pxd-fs-key-remembered': entry.status === 'off' && entry.hasRememberedValue,
            'pxd-fs-key-open': openPopoverKey === entry.key,
            'pxd-fs-key-disabled': entry.status === 'disabled',
          }"
          data-fs-part="body"
          :disabled="entry.status === 'disabled'"
          :aria-pressed="entry.status === 'on'"
          :aria-expanded="openPopoverKey === entry.key"
          :title="entry.tooltip"
          @click="emit('toggle', entry.key)"
        >
          <img
            v-if="entry.iconUrl"
            :src="entry.iconUrl"
            :alt="entry.shortLabel"
            class="pxd-fs-icon"
            loading="lazy"
          />
          <span v-else class="pxd-fs-label">{{ entry.shortLabel }}</span>

          <span
            v-if="entry.badge"
            class="pxd-fs-value"
            :class="{ 'pxd-fs-value-muted': entry.status !== 'on' }"
            data-fs-part="value"
          >
            {{ entry.badge }}
          </span>
        </button>

        <FilterShortcutPopover
          v-if="openPopoverKey === entry.key"
          :entry="entry"
          :align="popoverAlign"
          @set-numeric="emit('setNumeric', entry.key, $event)"
          @pick-option="emit('pickOption', entry.key, $event)"
          @clear="emit('clearOne', entry.key)"
          @close="emit('closePopover')"
        />
      </div>
    </div>

    <div class="pxd-fs-trailing">
      <button
        v-if="hasAnyOn"
        type="button"
        class="pxd-fs-tool-btn pxd-fs-clear-btn"
        :title="t('filterShortcuts.clearAllTooltip')"
        :aria-label="t('filterShortcuts.clearAllTooltip')"
        data-testid="shortcut-clear-all"
        @click="emit('clearAll')"
      >
        <Eraser class="pxd-fs-tool-icon" />
      </button>

      <button
        type="button"
        class="pxd-fs-tool-btn"
        :class="{ 'pxd-fs-tool-active': settingsOpen }"
        :aria-expanded="settingsOpen"
        :title="t('filterShortcuts.openSettingsTooltip')"
        :aria-label="t('filterShortcuts.openSettingsTooltip')"
        data-testid="shortcut-open-settings"
        @click.stop="emit('openSettings')"
      >
        <Settings class="pxd-fs-tool-icon" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.pxd-fs-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 6px 8px;
  border-top: 1px solid oklch(0.88 0.012 80 / 0.14);
  border-bottom: 1px solid oklch(0.88 0.012 80 / 0.1);
  border-left: none;
  border-right: none;
  border-radius: 0;
  background: oklch(0.11 0.005 70 / 0.78);
  backdrop-filter: blur(10px) saturate(1.08);
  -webkit-backdrop-filter: blur(10px) saturate(1.08);
  box-shadow: inset 0 1px 0 oklch(1 0 0 / 0.04);
  box-sizing: border-box;
  font-family: 'Microsoft JhengHei', '微軟正黑體', system-ui, sans-serif;
  font-size: 12px;
}

.pxd-fs-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
}

.pxd-fs-item {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
}

.pxd-fs-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  margin: 0;
  border: 1px solid oklch(0.88 0.012 80 / 0.14);
  border-radius: 0;
  background: oklch(0.17 0.006 70 / 0.84);
  color: oklch(0.84 0.014 80);
  font-family: inherit;
  font-size: 12px;
  font-weight: 400;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  box-sizing: border-box;
  transition:
    background-color 120ms ease-out,
    border-color 120ms ease-out,
    color 120ms ease-out,
    opacity 120ms ease-out;
}

.pxd-fs-key-compact {
  width: 30px;
  padding: 0;
}

.pxd-fs-key:not(.pxd-fs-key-on):not(.pxd-fs-key-disabled) {
  opacity: 0.82;
}

.pxd-fs-key:hover:not(:disabled),
.pxd-fs-key-open:not(:disabled) {
  opacity: 1;
  background: oklch(0.24 0.009 72 / 0.94);
  border-color: oklch(0.88 0.02 80 / 0.3);
  color: oklch(0.95 0.016 80);
}

.pxd-fs-key:focus-visible,
.pxd-fs-tool-btn:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1px oklch(0.76 0.085 78);
}

/* PoeXD 專屬識別：啟用鍵左側 2px 暖金刻線 + 微抬升暖暗底面 */
.pxd-fs-key-on {
  opacity: 1;
  padding-left: 7px;
  border-color: oklch(0.72 0.072 78 / 0.68);
  border-left: 2px solid oklch(0.78 0.09 78);
  background: oklch(0.24 0.032 76 / 0.92);
  color: oklch(0.96 0.024 84);
  font-weight: 500;
}

.pxd-fs-key-on:hover:not(:disabled) {
  background: oklch(0.29 0.038 76 / 0.96);
  border-color: oklch(0.8 0.085 78 / 0.85);
  border-left-color: oklch(0.84 0.095 80);
}

.pxd-fs-key-remembered {
  border-style: dashed;
  border-color: oklch(0.72 0.055 78 / 0.48);
  color: oklch(0.82 0.015 80);
}

.pxd-fs-key-disabled {
  opacity: 0.32;
  cursor: not-allowed;
}

.pxd-fs-icon {
  width: 20px;
  height: 20px;
  object-fit: contain;
  flex: 0 0 auto;
  display: block;
}

.pxd-fs-label {
  max-width: 84px;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 內嵌於按鈕水平流中的數值讀數，永不覆蓋隔壁按鈕 */
.pxd-fs-value {
  max-width: 84px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: oklch(0.95 0.032 82);
}

.pxd-fs-value-muted {
  font-weight: 400;
  color: oklch(0.74 0.016 80);
}

.pxd-fs-trailing {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  padding-left: 8px;
  border-left: 1px solid oklch(0.88 0.012 80 / 0.12);
}

.pxd-fs-tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  margin: 0;
  border: 1px solid oklch(0.88 0.012 80 / 0.14);
  border-radius: 0;
  background: oklch(0.17 0.006 70 / 0.84);
  color: oklch(0.74 0.012 80);
  cursor: pointer;
  box-sizing: border-box;
  transition:
    background-color 120ms ease-out,
    border-color 120ms ease-out,
    color 120ms ease-out;
}

.pxd-fs-tool-btn:hover {
  background: oklch(0.24 0.009 72 / 0.94);
  border-color: oklch(0.88 0.02 80 / 0.3);
  color: oklch(0.94 0.015 80);
}

.pxd-fs-tool-active {
  border-color: oklch(0.72 0.072 78 / 0.72);
  background: oklch(0.24 0.032 76 / 0.92);
  color: oklch(0.96 0.024 84);
}

.pxd-fs-clear-btn:hover {
  border-color: oklch(0.64 0.16 22 / 0.65);
  color: oklch(0.82 0.12 22);
}

.pxd-fs-tool-icon {
  width: 14px;
  height: 14px;
}
</style>
