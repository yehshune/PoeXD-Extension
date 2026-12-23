<script setup lang="ts">
/**
 * 快捷列的就地編輯狀態：按鈕本身就是編輯對象，拖曳排序、× 移除、點按鈕開小面板修改、＋ 新增。
 * 變更即時儲存；移除與重設可用「復原」還原到操作前的清單。
 */
import { computed, nextTick, onMounted, shallowRef, useTemplateRef } from 'vue';
import { Ellipsis, Plus, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useSortableTrashList } from '@/components/sidebar/composables/useSortableTrashList';
import FilterShortcutEditor from '@/components/sidebar/settings/FilterShortcutEditor.vue';
import FilterShortcutFieldBrowser from '@/components/sidebar/settings/FilterShortcutFieldBrowser.vue';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import {
  catalogFieldKey,
  getCatalogFieldLabel,
  getFilterShortcutCatalog,
  type FilterCatalogField,
} from '@/utils/filter-shortcut-catalog';
import { resolveShortcutIcon } from '@/utils/filter-shortcut-icons';
import { formatShortcutChipLabel } from '@/utils/filter-shortcut-label';
import {
  createFilterShortcutForField,
  filterShortcutKey,
  getDefaultFilterShortcuts,
  getShortcutDefaultValue,
  resolveFilterShortcutKind,
  type FilterShortcutDefinition,
  type FilterShortcutsPosition,
} from '@/utils/filter-shortcuts';

const ADD_PANEL = 'panel:add';
const MORE_PANEL = 'panel:more';

const { gameVersion, shortcuts, barPosition, barSticky, iconOnly } = defineProps<{
  gameVersion: PoeVersion;
  shortcuts: readonly FilterShortcutDefinition[];
  barPosition: FilterShortcutsPosition;
  barSticky: boolean;
  iconOnly: boolean;
}>();

const emit = defineEmits<{
  update: [next: FilterShortcutDefinition[]];
  updatePosition: [position: FilterShortcutsPosition];
  updateSticky: [sticky: boolean];
  updateIconOnly: [iconOnly: boolean];
  done: [];
}>();

interface UndoState {
  readonly message: string;
  readonly shortcuts: readonly FilterShortcutDefinition[];
}

const listRef = useTemplateRef<HTMLElement>('listRef');
const doneRef = useTemplateRef<HTMLButtonElement>('doneRef');
const openPanel = shallowRef<string | null>(null);
const iconPickerOpen = shallowRef(false);
const undoState = shallowRef<UndoState | null>(null);

const catalog = computed(() => getFilterShortcutCatalog(gameVersion));
const panelSide = computed(() => (barPosition === 'top' ? 'bottom' : 'top'));

const chips = computed(() =>
  shortcuts.map((item) => {
    const kind = resolveFilterShortcutKind(
      item,
      catalog.value.byKey.get(catalogFieldKey(item.group, item.field))?.kind,
    );
    const label = formatShortcutChipLabel(
      item,
      kind,
      getShortcutDefaultValue(item, kind),
      gameVersion,
    );
    const iconUrl = resolveShortcutIcon(item.field, item.icon, gameVersion)?.url ?? null;
    const compact = iconOnly && iconUrl !== null;
    return {
      item,
      key: filterShortcutKey(item),
      name: getCatalogFieldLabel(item.field, gameVersion),
      text: compact ? null : label.chipText,
      valueText: label.valueText,
      condition: label.conditionText ?? getCatalogFieldLabel(item.field, gameVersion),
      compact,
      iconUrl,
    };
  }),
);

const setPanel = (panel: string, open: boolean) => {
  if (open) openPanel.value = panel;
  else if (openPanel.value === panel) openPanel.value = null;
  iconPickerOpen.value = false;
};

const commit = (next: readonly FilterShortcutDefinition[], undoMessage?: string) => {
  undoState.value = undoMessage ? { message: undoMessage, shortcuts } : null;
  emit('update', [...next]);
};

const handleChange = (key: string, definition: FilterShortcutDefinition) => {
  commit(shortcuts.map((item) => (filterShortcutKey(item) === key ? definition : item)));
};

/** 被按下的按鈕隨即消失，把焦點接回編輯列，Esc 與 Tab 才能繼續用 */
const focusDone = () => {
  void nextTick(() => doneRef.value?.focus({ preventScroll: true }));
};

const handleRemove = (key: string, name: string) => {
  openPanel.value = null;
  commit(
    shortcuts.filter((item) => filterShortcutKey(item) !== key),
    t('filterShortcuts.edit.removed', { name }),
  );
  focusDone();
};

const handleAdd = (field: FilterCatalogField) => {
  if (shortcuts.some((item) => filterShortcutKey(item) === filterShortcutKey(field))) return;
  commit([...shortcuts, createFilterShortcutForField(field)]);
};

const handleReset = () => {
  openPanel.value = null;
  commit(getDefaultFilterShortcuts(gameVersion), t('filterShortcuts.edit.resetDone'));
};

const handleUndo = () => {
  if (!undoState.value) return;
  commit(undoState.value.shortcuts);
  focusDone();
};

const handleMove = (key: string, offset: -1 | 1) => {
  const from = shortcuts.findIndex((item) => filterShortcutKey(item) === key);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= shortcuts.length) return;
  const next = [...shortcuts];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  commit(next);
  // 搬移 DOM 會讓按鈕失焦，補回焦點才能連續按 Alt+←／→
  void nextTick(() => {
    listRef.value
      ?.querySelector<HTMLElement>(`[data-shortcut-row="${key}"] [data-fs-part="body"]`)
      ?.focus();
  });
};

const handlePositionChange = (next: unknown) => {
  if (next !== 'top' && next !== 'bottom') return;
  openPanel.value = null;
  emit('updatePosition', next);
};

/** 圖示選單傳送到面板外，選圖示時不要把編輯面板當成點了外面而關閉 */
const handleEditorInteractOutside = (event: Event) => {
  if (iconPickerOpen.value) event.preventDefault();
};

/** 面板開著時 Esc 先關面板 */
const handleEscape = () => {
  if (openPanel.value === null) emit('done');
};

// 原本的「編輯」按鈕已被換掉，把焦點接到編輯列，Esc 才收得到
onMounted(() => doneRef.value?.focus({ preventScroll: true }));

/** 面板第一個按鈕是「移除」；焦點改放第一個設定欄位，避免一打開按 Enter 就誤刪 */
const handleEditorAutoFocus = (event: Event) => {
  event.preventDefault();
  (event.target as HTMLElement | null)
    ?.querySelector<HTMLElement>(
      'input, [role="radio"], button:not([data-testid="shortcut-remove"])',
    )
    ?.focus();
};

useSortableTrashList({
  listRef,
  scrollSelector: '[data-testid="filter-shortcut-edit-bar"]',
  draggableSelector: '[data-shortcut-row]',
  filter: '[data-fs-part="remove"]',
  canDrag: computed(() => shortcuts.length > 1),
  hasItems: computed(() => shortcuts.length > 0),
  getItemId: (el) => el.dataset.shortcutRow,
  getOrderedIds: () => shortcuts.map((item) => filterShortcutKey(item)),
  onReorder: (nextIds) => {
    const byKey = new Map(shortcuts.map((item) => [filterShortcutKey(item), item]));
    const reordered = nextIds
      .map((id) => byKey.get(id))
      .filter((item): item is FilterShortcutDefinition => item !== undefined);
    if (reordered.length === shortcuts.length) commit(reordered);
  },
});
</script>

<template>
  <div
    class="pxd-fs-row pxd-fs-row-editing"
    :data-position="barPosition"
    role="group"
    :aria-label="t('filterShortcuts.settings.title')"
    data-testid="filter-shortcut-edit-bar"
    @keydown.esc="handleEscape"
  >
    <div ref="listRef" class="pxd-fs-chips">
      <div v-for="chip in chips" :key="chip.key" class="pxd-fs-item" :data-shortcut-row="chip.key">
        <div
          class="pxd-fs-key pxd-fs-key-editable"
          :class="{
            'pxd-fs-key-open': openPanel === chip.key,
            'pxd-fs-key-compact': chip.compact,
          }"
        >
          <Popover :open="openPanel === chip.key" @update:open="setPanel(chip.key, $event)">
            <PopoverTrigger as-child>
              <button
                type="button"
                class="pxd-fs-key-body"
                data-fs-part="body"
                :title="`${chip.condition}｜${t('filterShortcuts.edit.chipHint')}`"
                :aria-label="chip.compact ? chip.condition : undefined"
                @keydown.alt.left.prevent="handleMove(chip.key, -1)"
                @keydown.alt.right.prevent="handleMove(chip.key, 1)"
              >
                <img
                  v-if="chip.iconUrl"
                  :src="chip.iconUrl"
                  alt=""
                  class="pxd-fs-icon"
                  draggable="false"
                />
                <span v-if="chip.text" class="pxd-fs-label">{{ chip.text }}</span>
                <span v-if="chip.valueText" class="pxd-fs-value">{{ chip.valueText }}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent
              :side="panelSide"
              align="start"
              :side-offset="6"
              :collision-padding="8"
              class="pointer-events-auto flex max-h-[var(--reka-popover-content-available-height,calc(100vh-32px))] w-[min(var(--pxd-overlay-inspect-width,320px),calc(100vw-32px))] flex-col overflow-hidden p-0 shadow-xl"
              @open-auto-focus="handleEditorAutoFocus"
              @interact-outside="handleEditorInteractOutside"
            >
              <FilterShortcutEditor
                v-model:icon-picker-open="iconPickerOpen"
                :game-version="gameVersion"
                :shortcut="chip.item"
                :icon-only="iconOnly"
                @change="handleChange(chip.key, $event)"
                @remove="handleRemove(chip.key, chip.name)"
              />
            </PopoverContent>
          </Popover>
          <button
            type="button"
            class="pxd-fs-remove"
            data-fs-part="remove"
            :title="t('filterShortcuts.settings.removeField')"
            :aria-label="t('filterShortcuts.edit.removeNamed', { name: chip.name })"
            @click="handleRemove(chip.key, chip.name)"
          >
            <X class="size-3.5" :stroke-width="1.5" />
          </button>
        </div>
      </div>

      <Popover :open="openPanel === ADD_PANEL" @update:open="setPanel(ADD_PANEL, $event)">
        <PopoverTrigger as-child>
          <button type="button" class="pxd-fs-key pxd-fs-add" data-testid="shortcut-add-btn">
            <Plus class="size-3.5" :stroke-width="1.5" />
            {{ t('filterShortcuts.edit.add') }}
          </button>
        </PopoverTrigger>
        <PopoverContent
          :side="panelSide"
          align="start"
          :side-offset="6"
          :collision-padding="8"
          class="pointer-events-auto flex h-[min(420px,var(--reka-popover-content-available-height,calc(100vh-32px)))] w-[min(var(--pxd-overlay-inspect-width,320px),calc(100vw-32px))] flex-col overflow-hidden p-0 shadow-xl"
        >
          <FilterShortcutFieldBrowser
            :game-version="gameVersion"
            :existing="shortcuts"
            @add-field="handleAdd"
          />
        </PopoverContent>
      </Popover>
    </div>

    <div class="pxd-fs-trailing">
      <span role="status" class="pxd-fs-tool-text">{{ undoState?.message }}</span>
      <button
        v-if="undoState"
        type="button"
        class="pxd-fs-tool-btn pxd-fs-tool-active"
        :title="undoState.message"
        data-testid="shortcut-undo"
        @click="handleUndo"
      >
        {{ t('filterShortcuts.edit.undo') }}
      </button>

      <Popover :open="openPanel === MORE_PANEL" @update:open="setPanel(MORE_PANEL, $event)">
        <PopoverTrigger as-child>
          <button
            type="button"
            class="pxd-fs-tool-btn"
            :title="t('filterShortcuts.edit.more')"
            :aria-label="t('filterShortcuts.edit.more')"
            data-testid="shortcut-more"
          >
            <Ellipsis class="pxd-fs-action-icon" :stroke-width="1.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          :side="panelSide"
          align="end"
          :side-offset="6"
          :collision-padding="8"
          class="pointer-events-auto flex w-[min(260px,calc(100vw-32px))] flex-col gap-[var(--pxd-space-lg)] text-[length:var(--pxd-font-secondary)] shadow-xl"
        >
          <div class="flex items-center justify-between gap-[var(--pxd-space-md)]">
            <span class="text-muted-foreground">{{
              t('filterShortcuts.settings.positionLabel')
            }}</span>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              :model-value="barPosition"
              @update:model-value="handlePositionChange"
            >
              <ToggleGroupItem
                value="top"
                :title="t('filterShortcuts.settings.positionTopHint')"
                data-testid="filter-shortcut-position-top"
              >
                {{ t('filterShortcuts.settings.positionTop') }}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="bottom"
                :title="t('filterShortcuts.settings.positionBottomHint')"
                data-testid="filter-shortcut-position-bottom"
              >
                {{ t('filterShortcuts.settings.positionBottom') }}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
          <label
            class="flex cursor-pointer items-center justify-between gap-[var(--pxd-space-md)] text-muted-foreground"
            :title="t('filterShortcuts.settings.stickyHint')"
          >
            {{ t('filterShortcuts.settings.sticky') }}
            <Switch
              :model-value="barSticky"
              data-testid="filter-shortcut-sticky-toggle"
              @update:model-value="emit('updateSticky', $event)"
            />
          </label>
          <label
            class="flex cursor-pointer items-center justify-between gap-[var(--pxd-space-md)] text-muted-foreground"
            :title="t('filterShortcuts.settings.iconOnlyHint')"
          >
            {{ t('filterShortcuts.settings.iconOnly') }}
            <Switch
              :model-value="iconOnly"
              data-testid="filter-shortcut-icon-only-toggle"
              @update:model-value="emit('updateIconOnly', $event)"
            />
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="shortcut-restore-btn"
            @click="handleReset"
          >
            {{ t('filterShortcuts.settings.restoreDefaults') }}
          </Button>
        </PopoverContent>
      </Popover>

      <button
        ref="doneRef"
        type="button"
        class="pxd-fs-tool-btn pxd-fs-tool-primary"
        data-testid="shortcut-done"
        @click="emit('done')"
      >
        {{ t('filterShortcuts.edit.done') }}
      </button>
    </div>
  </div>
</template>

<style scoped src="./filter-shortcut-bar.css"></style>
