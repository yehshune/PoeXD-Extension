<script setup lang="ts">
/**
 * PoeXD 官方搜尋列停靠式快捷篩選工作條（Host-Native PoE Controls Exception）：
 * - 維持官方暗曜石與暖金風格，不隨側邊欄主題切色。
 * - 「僅圖示」時只留圖示與數值，完整條件寫在選單標題；沒有圖示的項目照常顯示文字。
 * - 按鈕文字直接寫出按下去會套用的條件（`chipText`），啟用前後文字相同，寬度不跳動。
 * - 懸停選單交由 Reka `Popover` 自動避障翻轉，游標移出按鈕與彈窗 140ms 後自然收合。
 * - 鍵盤：Tab 聚焦（focus-visible）即開啟選單，↑／↓ 把焦點移進選單，Esc 關閉並把焦點還給按鈕。
 */
import { computed, nextTick, onUnmounted, useTemplateRef } from 'vue';
import { Eraser, Funnel, Pencil } from '@lucide/vue';
import { t } from '@/utils/i18n';
import type { FilterShortcutViewEntry } from '@/entrypoints/content/logic/filter-shortcut-controller';
import type { FilterShortcutNumericValue, FilterShortcutsPosition } from '@/utils/filter-shortcuts';
import FilterShortcutPopover from './FilterShortcutPopover.vue';

const HOVER_OPEN_DELAY_MS = 180;
const HOVER_CLOSE_DELAY_MS = 140;

const {
  entries,
  hasAnyOn,
  openPopoverKey = null,
  barPosition = 'bottom',
  iconOnly = false,
  showActiveFiltersToggle = false,
  activeFiltersOnly = false,
  activeFiltersCount = 0,
} = defineProps<{
  entries: readonly FilterShortcutViewEntry[];
  hasAnyOn: boolean;
  openPopoverKey?: string | null;
  barPosition?: FilterShortcutsPosition;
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
  toggleActiveFilters: [];
}>();

let openTimer: ReturnType<typeof setTimeout> | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;

const cancelOpenTimer = () => {
  if (openTimer) {
    clearTimeout(openTimer);
    openTimer = null;
  }
};

const cancelCloseTimer = () => {
  if (closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
};

const activeFiltersLabel = computed(() =>
  activeFiltersCount > 0
    ? t('activeFiltersBar.toggleWithCount', { count: String(activeFiltersCount) })
    : t('activeFiltersBar.toggle'),
);

const isCompact = (entry: FilterShortcutViewEntry) => iconOnly && entry.iconUrl !== null;
const getChipLabel = (entry: FilterShortcutViewEntry) =>
  isCompact(entry) ? entry.valueText : entry.chipText;

/** 關閉時標明是「點擊後」才會套用，避免和選單裡選中的「不限」互相矛盾 */
const getPopoverTitle = (entry: FilterShortcutViewEntry) => {
  if (!isCompact(entry) || entry.conditionText === null) return entry.fieldLabel;
  return entry.status === 'on'
    ? entry.conditionText
    : t('filterShortcuts.clickApplies', { condition: entry.conditionText });
};

const handleItemEnter = (entry: FilterShortcutViewEntry) => {
  cancelCloseTimer();
  cancelOpenTimer();
  if (entry.status === 'disabled') return;
  // 已有選單展開時立即切換至鄰近按鈕；從靜止滑入時稍候再展開，避免快速連點閃爍
  if (openPopoverKey !== null) {
    emit('openPopover', entry.key);
    return;
  }
  openTimer = setTimeout(() => {
    openTimer = null;
    emit('openPopover', entry.key);
  }, HOVER_OPEN_DELAY_MS);
};

const handleItemLeave = (key: string) => {
  cancelOpenTimer();
  cancelCloseTimer();
  closeTimer = setTimeout(() => {
    closeTimer = null;
    if (openPopoverKey === key) {
      emit('closePopover');
    }
  }, HOVER_CLOSE_DELAY_MS);
};

const handleItemClick = (entry: FilterShortcutViewEntry) => {
  cancelOpenTimer();
  cancelCloseTimer();
  emit('toggle', entry.key);
};

interface PopoverHandle {
  focusFirstControl: () => Promise<void>;
}

const rowRef = useTemplateRef<HTMLElement>('rowRef');
const popoverHandles = new Map<string, PopoverHandle>();

const setPopoverHandle = (key: string, handle: unknown) => {
  if (handle) popoverHandles.set(key, handle as PopoverHandle);
  else popoverHandles.delete(key);
};

// Esc 關閉後把焦點還給按鈕時，不要因 focus-visible 又立刻重新開啟
let returningFocusKey: string | null = null;

const handleItemFocus = (entry: FilterShortcutViewEntry, event: FocusEvent) => {
  if (returningFocusKey === entry.key) {
    returningFocusKey = null;
    return;
  }
  const target = event.target as HTMLElement | null;
  if (target?.matches(':focus-visible') && entry.status !== 'disabled') {
    cancelOpenTimer();
    cancelCloseTimer();
    emit('openPopover', entry.key);
  }
};

const handleArrowOpen = async (entry: FilterShortcutViewEntry) => {
  if (entry.status === 'disabled') return;
  cancelOpenTimer();
  cancelCloseTimer();
  emit('openPopover', entry.key);
  await nextTick();
  await popoverHandles.get(entry.key)?.focusFirstControl();
};

const handlePopoverEscape = (key: string) => {
  cancelOpenTimer();
  cancelCloseTimer();
  emit('closePopover');
  returningFocusKey = key;
  rowRef.value
    ?.querySelector<HTMLElement>(`[data-shortcut-key="${CSS.escape(key)}"] [data-fs-part="body"]`)
    ?.focus();
};

onUnmounted(() => {
  cancelOpenTimer();
  cancelCloseTimer();
});
</script>

<template>
  <div
    ref="rowRef"
    class="pxd-fs-row"
    :data-position="barPosition"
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
        @mouseenter="handleItemEnter(entry)"
        @mouseleave="handleItemLeave(entry.key)"
      >
        <FilterShortcutPopover
          :ref="(handle) => setPopoverHandle(entry.key, handle)"
          :entry="entry"
          :open="openPopoverKey === entry.key"
          :bar-position="barPosition"
          :title="getPopoverTitle(entry)"
          @set-numeric="emit('setNumeric', entry.key, $event)"
          @pick-option="emit('pickOption', entry.key, $event)"
          @clear="emit('clearOne', entry.key)"
          @close="emit('closePopover')"
          @content-enter="cancelCloseTimer"
          @content-leave="handleItemLeave(entry.key)"
          @escape="handlePopoverEscape(entry.key)"
        >
          <button
            type="button"
            class="pxd-fs-key"
            :class="{
              'pxd-fs-key-on': entry.status === 'on',
              'pxd-fs-key-open': openPopoverKey === entry.key,
              'pxd-fs-key-compact': isCompact(entry),
            }"
            data-fs-part="body"
            :disabled="entry.status === 'disabled'"
            :aria-label="isCompact(entry) ? (entry.conditionText ?? entry.fieldLabel) : undefined"
            :aria-pressed="entry.status === 'on'"
            :aria-expanded="openPopoverKey === entry.key"
            :title="entry.status === 'disabled' ? entry.tooltip : undefined"
            @click="handleItemClick(entry)"
            @focus="handleItemFocus(entry, $event)"
            @blur="handleItemLeave(entry.key)"
            @keydown.down.prevent="handleArrowOpen(entry)"
            @keydown.up.prevent="handleArrowOpen(entry)"
          >
            <img v-if="entry.iconUrl" :src="entry.iconUrl" alt="" class="pxd-fs-icon" />
            <span v-if="getChipLabel(entry)" class="pxd-fs-label">{{ getChipLabel(entry) }}</span>
          </button>
        </FilterShortcutPopover>
      </div>
    </div>

    <div class="pxd-fs-trailing">
      <button
        v-if="showActiveFiltersToggle"
        type="button"
        class="pxd-fs-tool-btn"
        :class="{ 'pxd-fs-tool-active': activeFiltersOnly }"
        :aria-pressed="activeFiltersOnly"
        :aria-label="activeFiltersLabel"
        :title="
          activeFiltersOnly
            ? t('activeFiltersBar.showAllTooltip')
            : t('activeFiltersBar.onlyActiveTooltip')
        "
        data-testid="shortcut-active-filters-toggle"
        @click="emit('toggleActiveFilters')"
      >
        <Funnel class="pxd-fs-action-icon" :stroke-width="1.5" />
        <span class="pxd-fs-tool-text">{{ t('activeFiltersBar.toggle') }}</span>
        <span v-if="activeFiltersCount > 0" data-testid="shortcut-active-filters-count">
          {{ activeFiltersCount }}
        </span>
      </button>

      <!-- 固定留位：出現或消失會推動旁邊的按鈕 -->
      <button
        type="button"
        class="pxd-fs-tool-btn"
        :disabled="!hasAnyOn"
        :title="t('filterShortcuts.clearAllTooltip')"
        :aria-label="t('filterShortcuts.clearAllTooltip')"
        data-testid="shortcut-clear-all"
        @click="emit('clearAll')"
      >
        <Eraser class="pxd-fs-action-icon" :stroke-width="1.5" />
        <span class="pxd-fs-tool-text">{{ t('filterShortcuts.clearAll') }}</span>
      </button>

      <button
        type="button"
        class="pxd-fs-tool-btn"
        :title="t('filterShortcuts.openSettingsTooltip')"
        :aria-label="t('filterShortcuts.openSettingsTooltip')"
        data-testid="shortcut-start-editing"
        @click="emit('startEditing')"
      >
        <Pencil class="pxd-fs-action-icon" :stroke-width="1.5" />
        <span class="pxd-fs-tool-text">{{ t('filterShortcuts.edit.start') }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped src="./filter-shortcut-bar.css"></style>
