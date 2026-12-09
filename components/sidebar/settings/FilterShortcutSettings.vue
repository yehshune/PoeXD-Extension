<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { GripVertical, Plus, RotateCcw, SlidersHorizontal, Trash2, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useSortableTrashList } from '@/components/sidebar/composables/useSortableTrashList';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import {
  catalogFieldKey,
  getCatalogFieldLabel,
  getCatalogOptionLabel,
  getFilterShortcutCatalog,
  type FilterCatalogField,
} from '@/utils/filter-shortcut-catalog';
import { resolveShortcutIcon } from '@/utils/filter-shortcut-icons';
import {
  expandNumericRange,
  filterShortcutKey,
  formatShortcutBadge,
  getShortcutDefaultNumericValue,
  isFilterShortcutRange,
  type FilterShortcutDefinition,
} from '@/utils/filter-shortcuts';
import FilterShortcutEditor from './FilterShortcutEditor.vue';
import FilterShortcutFieldBrowser from './FilterShortcutFieldBrowser.vue';

const {
  gameVersion,
  shortcuts,
  closable = false,
  embeddedInDialog = false,
} = defineProps<{
  gameVersion: PoeVersion;
  shortcuts: readonly FilterShortcutDefinition[];
  closable?: boolean;
  embeddedInDialog?: boolean;
}>();

const emit = defineEmits<{
  update: [next: FilterShortcutDefinition[]];
  restoreDefaults: [];
  close: [];
}>();

interface NumericFieldDefault {
  from: number;
  to: number;
  step: number;
  defaultMin?: number;
  defaultMax?: number;
}

const NUMERIC_FIELD_DEFAULTS: Readonly<Record<string, NumericFieldDefault>> = {
  ilvl: { from: 75, to: 86, step: 1, defaultMin: 80 },
  quality: { from: 1, to: 20, step: 1, defaultMin: 20 },
  gem_level: { from: 1, to: 21, step: 1, defaultMin: 20, defaultMax: 20 },
  lvl: { from: 10, to: 90, step: 10, defaultMax: 80 },
  map_tier: { from: 1, to: 16, step: 1, defaultMin: 15 },
  waystone_tier: { from: 1, to: 16, step: 1, defaultMin: 15 },
  rune_sockets: { from: 1, to: 3, step: 1, defaultMin: 2 },
  links: { from: 1, to: 6, step: 1, defaultMin: 6 },
  sockets: { from: 1, to: 6, step: 1 },
  gem_sockets: { from: 2, to: 5, step: 1, defaultMin: 4 },
};

const rightPaneMode = shallowRef<'edit' | 'browse'>(shortcuts.length > 0 ? 'edit' : 'browse');
const selectedKey = shallowRef<string | null>(
  shortcuts[0] ? filterShortcutKey(shortcuts[0]) : null,
);
const listRef = useTemplateRef<HTMLElement>('listRef');

const catalog = computed(() => getFilterShortcutCatalog(gameVersion));

const selectedIndex = computed(() => {
  if (!selectedKey.value) return -1;
  return shortcuts.findIndex((item) => filterShortcutKey(item) === selectedKey.value);
});

const selectedShortcut = computed(() =>
  selectedIndex.value >= 0 ? shortcuts[selectedIndex.value] : null,
);

watch(
  () => shortcuts,
  (next) => {
    if (next.length === 0) {
      selectedKey.value = null;
      rightPaneMode.value = 'browse';
      return;
    }
    if (selectedKey.value && next.some((item) => filterShortcutKey(item) === selectedKey.value)) {
      return;
    }
    selectedKey.value = filterShortcutKey(next[0]);
  },
);

const selectShortcutByKey = (key: string) => {
  selectedKey.value = key;
  rightPaneMode.value = 'edit';
};

const openBrowse = () => {
  rightPaneMode.value = 'browse';
};

const handleLiveChange = (definition: FilterShortcutDefinition) => {
  const index = selectedIndex.value;
  if (index < 0) return;
  const next = [...shortcuts];
  next[index] = definition;
  emit('update', next);
};

const handleAddField = (field: FilterCatalogField) => {
  const key = catalogFieldKey(field.group, field.field);
  if (shortcuts.some((item) => filterShortcutKey(item) === key)) {
    selectShortcutByKey(key);
    return;
  }

  let definition: FilterShortcutDefinition;
  if (field.kind === 'numeric') {
    const preset = NUMERIC_FIELD_DEFAULTS[field.field] ?? { from: 1, to: 20, step: 1 };
    definition = {
      group: field.group,
      field: field.field,
      values: { from: preset.from, to: preset.to, step: preset.step },
      ...(preset.defaultMin !== undefined ? { defaultMin: preset.defaultMin } : {}),
      ...(preset.defaultMax !== undefined ? { defaultMax: preset.defaultMax } : {}),
    };
  } else {
    definition = {
      group: field.group,
      field: field.field,
    };
  }

  emit('update', [...shortcuts, definition]);
  selectedKey.value = key;
};

const handleDeleteByKey = (key: string) => {
  const index = shortcuts.findIndex((item) => filterShortcutKey(item) === key);
  if (index >= 0) handleDelete(index);
};

const handleDelete = (index: number) => {
  const removed = shortcuts[index];
  const next = shortcuts.filter((_, i) => i !== index);
  emit('update', next);
  if (removed && filterShortcutKey(removed) === selectedKey.value) {
    const fallback = next[Math.min(index, next.length - 1)];
    selectedKey.value = fallback ? filterShortcutKey(fallback) : null;
    if (!fallback) rightPaneMode.value = 'browse';
  }
};

const formatPresetTag = (item: FilterShortcutDefinition): string => {
  const entry = catalog.value.byKey.get(catalogFieldKey(item.group, item.field));
  const kind =
    entry?.kind ??
    (item.defaultMin !== undefined ||
    item.defaultMax !== undefined ||
    isFilterShortcutRange(item.values)
      ? 'numeric'
      : 'option');

  if (kind === 'numeric') {
    const preset = getShortcutDefaultNumericValue(item);
    return preset ? formatShortcutBadge({ kind: 'numeric', value: preset }) : '';
  }
  if (kind === 'boolean') {
    if (item.defaultOption === null) return '';
    return item.defaultOption === 'false'
      ? t('filterShortcuts.boolean.no')
      : t('filterShortcuts.boolean.yes');
  }
  if (typeof item.defaultOption === 'string' && item.defaultOption.trim()) {
    return formatShortcutBadge({
      kind: 'option',
      value: item.defaultOption,
      optionLabel: getCatalogOptionLabel(item.defaultOption, item.field, gameVersion),
    });
  }
  return '';
};

const summarizeShortcut = (item: FilterShortcutDefinition): string => {
  const entry = catalog.value.byKey.get(catalogFieldKey(item.group, item.field));
  const kind =
    entry?.kind ??
    (item.defaultMin !== undefined ||
    item.defaultMax !== undefined ||
    isFilterShortcutRange(item.values)
      ? 'numeric'
      : 'option');

  if (kind === 'boolean') {
    return t('filterShortcuts.settings.summaryYesNo');
  }

  if (kind === 'numeric') {
    if (isFilterShortcutRange(item.values)) {
      const expanded = expandNumericRange(item.values);
      const count = expanded.ok ? expanded.values.length : 0;
      return t('filterShortcuts.settings.summaryRange', {
        from: String(item.values.from),
        to: String(item.values.to),
        count: String(count),
      });
    }
    if (Array.isArray(item.values) && item.values.length > 0) {
      const preview = item.values.slice(0, 5).join(', ');
      return item.values.length > 5
        ? `${preview} … (${t('filterShortcuts.settings.summaryValuesCount', { count: String(item.values.length) })})`
        : preview;
    }
    return t('filterShortcuts.settings.summaryValuesCount', { count: '0' });
  }

  const total = entry?.options?.length ?? 0;
  if (Array.isArray(item.values) && item.values.length > 0 && total > 0) {
    if (item.values.length < total) {
      return t('filterShortcuts.settings.summaryOptionCount', {
        selected: String(item.values.length),
        total: String(total),
      });
    }
  }
  return t('filterShortcuts.settings.summaryAllOptions');
};

const shortcutRows = computed(() =>
  shortcuts.map((item, index) => {
    const label = getCatalogFieldLabel(item.field, gameVersion);
    const key = filterShortcutKey(item);
    return {
      item,
      index,
      key,
      label,
      displayLabel: item.shortName?.trim() || label,
      presetTag: formatPresetTag(item),
      summary: summarizeShortcut(item),
      iconUrl: resolveShortcutIcon(item.field, item.icon, gameVersion)?.url ?? null,
      fallbackText: (item.shortName?.trim() || label).slice(0, 2),
      selected: rightPaneMode.value === 'edit' && selectedKey.value === key,
    };
  }),
);

const canDrag = computed(() => shortcuts.length > 1);
const hasItems = computed(() => shortcuts.length > 0);

useSortableTrashList({
  listRef,
  scrollSelector: '[data-slot="scroll-area-viewport"]',
  draggableSelector: '[data-shortcut-row]',
  filter: 'button, input',
  canDrag,
  hasItems,
  getItemId: (el) => el.dataset.shortcutRow,
  getOrderedIds: () => shortcuts.map((item) => filterShortcutKey(item)),
  onReorder: (nextIds) => {
    const byKey = new Map(shortcuts.map((item) => [filterShortcutKey(item), item]));
    const reordered = nextIds
      .map((id) => byKey.get(id))
      .filter((item): item is FilterShortcutDefinition => item !== undefined);
    if (reordered.length === shortcuts.length) {
      emit('update', reordered);
    }
  },
});
</script>

<template>
  <div
    class="pxd-shortcut-settings flex min-h-0 flex-1 flex-col bg-background text-foreground"
    data-testid="filter-shortcut-settings"
  >
    <!-- 獨立掛載（非 Dialog）時才顯示標題列 -->
    <header
      v-if="!embeddedInDialog"
      class="flex shrink-0 items-center justify-between gap-[var(--pxd-space-md)] border-b border-border bg-background px-[var(--pxd-pane-padding)] py-[var(--pxd-space-md)]"
    >
      <div class="flex min-w-0 items-center gap-[var(--pxd-space-sm)]">
        <SlidersHorizontal class="size-4 shrink-0 text-primary" />
        <h3
          class="m-0 truncate text-[length:var(--pxd-font-section-title)] font-bold text-foreground"
        >
          {{ t('filterShortcuts.settings.title') }}
        </h3>
        <span
          v-if="shortcuts.length > 0"
          class="shrink-0 rounded-sm bg-muted px-[var(--pxd-space-xs)] py-0.5 text-[length:var(--pxd-font-caption)] tabular-nums text-muted-foreground"
        >
          {{ t('filterShortcuts.settings.count', { count: String(shortcuts.length) }) }}
        </span>
      </div>

      <Button
        v-if="closable"
        type="button"
        variant="ghost"
        size="icon-sm"
        class="shrink-0 text-muted-foreground"
        :title="t('common.close')"
        :aria-label="t('common.close')"
        data-testid="shortcut-config-close"
        @click="emit('close')"
      >
        <X class="size-4" />
      </Button>
    </header>

    <!-- 停靠列即時預覽（完全使用 PoeXD 語意 token，與所有主題一致） -->
    <div
      class="flex shrink-0 items-center gap-[var(--pxd-space-md)] border-b border-border bg-muted/30 px-[var(--pxd-pane-padding)] py-[var(--pxd-space-sm)]"
      data-testid="shortcut-live-bar-preview"
    >
      <span
        class="shrink-0 text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground"
      >
        {{ t('filterShortcuts.settings.previewBarLabel') }}
      </span>
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-[var(--pxd-space-xs)]">
        <button
          v-for="row in shortcutRows"
          :key="row.key"
          type="button"
          class="inline-flex h-[var(--control-height-default,32px)] cursor-pointer items-center justify-center gap-[var(--pxd-space-xs)] rounded-md border px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] leading-none whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          :class="[
            row.selected
              ? 'border-primary bg-primary/15 font-medium text-foreground ring-1 ring-primary/40'
              : 'border-border bg-card text-foreground/90 hover:border-primary/40 hover:bg-accent/50',
            Boolean(row.iconUrl) && !row.presetTag
              ? 'w-[var(--control-height-default,32px)] px-0'
              : '',
          ]"
          :title="row.label"
          @click="selectShortcutByKey(row.key)"
        >
          <img
            v-if="row.iconUrl"
            :src="row.iconUrl"
            alt=""
            class="size-[22px] shrink-0 object-contain"
          />
          <span v-else class="max-w-[84px] truncate">{{ row.displayLabel }}</span>
          <span
            v-if="row.presetTag"
            class="max-w-[72px] truncate font-medium tabular-nums text-primary"
          >
            {{ row.presetTag }}
          </span>
        </button>
        <button
          type="button"
          class="inline-flex size-[var(--control-height-default,32px)] cursor-pointer items-center justify-center rounded-md border border-dashed border-border text-muted-foreground transition-colors hover:border-primary/60 hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          :class="{ 'border-primary bg-primary/10 text-primary': rightPaneMode === 'browse' }"
          :title="t('filterShortcuts.settings.add')"
          :aria-label="t('filterShortcuts.settings.add')"
          @click="openBrowse"
        >
          <Plus class="size-4" />
        </button>
      </div>
    </div>

    <!-- 雙欄工作台主體 -->
    <div class="flex min-h-0 flex-1 bg-background">
      <!-- 左欄：可拖曳清單 -->
      <aside class="flex w-[300px] shrink-0 flex-col border-r border-border bg-background">
        <ScrollArea class="min-h-0 flex-1" viewport-class="p-[var(--pxd-space-md)]">
          <div
            v-if="shortcuts.length === 0"
            class="rounded-md border border-dashed border-border bg-muted/20 px-[var(--pxd-pane-padding)] py-[var(--pxd-space-xl)] text-center text-[length:var(--pxd-font-caption)] text-muted-foreground"
          >
            {{ t('filterShortcuts.settings.empty') }}
          </div>

          <div v-else ref="listRef" class="flex flex-col gap-[var(--pxd-space-xs)]">
            <div
              v-for="row in shortcutRows"
              :key="row.key"
              class="pxd-shortcut-row-item group flex cursor-pointer items-center gap-[var(--pxd-space-sm)] rounded-md border px-[var(--pxd-space-sm)] py-[var(--pxd-space-sm)] transition-colors"
              :class="
                row.selected
                  ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                  : 'border-border bg-card hover:bg-accent/50'
              "
              :data-shortcut-row="row.key"
              :data-testid="`shortcut-edit-${row.index}`"
              @click="selectShortcutByKey(row.key)"
            >
              <GripVertical
                class="size-[var(--control-icon-sm,14px)] shrink-0 cursor-grab text-muted-foreground/70 active:cursor-grabbing"
              />

              <div
                class="flex size-9 shrink-0 items-center justify-center rounded-sm border border-border bg-muted/40"
              >
                <img v-if="row.iconUrl" :src="row.iconUrl" alt="" class="size-7 object-contain" />
                <span
                  v-else
                  class="whitespace-nowrap text-[length:var(--pxd-font-micro)] leading-none font-medium text-muted-foreground"
                >
                  {{ row.fallbackText }}
                </span>
              </div>

              <div class="min-w-0 flex-1">
                <div
                  class="flex items-center gap-[var(--pxd-space-xs)] truncate text-[length:var(--pxd-font-secondary)] font-medium text-foreground"
                >
                  <span class="truncate">{{ row.label }}</span>
                  <span
                    v-if="row.presetTag"
                    class="shrink-0 rounded-sm bg-primary/15 px-1.5 py-0.5 text-[length:var(--pxd-font-micro)] leading-none tabular-nums text-primary"
                  >
                    {{ row.presetTag }}
                  </span>
                </div>
                <div
                  class="mt-0.5 truncate text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
                >
                  {{ row.summary }}
                </div>
              </div>

              <Button
                type="button"
                variant="ghost-destructive"
                size="icon-sm"
                class="shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
                :title="t('common.delete')"
                :aria-label="t('common.delete')"
                :data-testid="`shortcut-delete-${row.index}`"
                @click.stop="handleDelete(row.index)"
              >
                <Trash2 />
              </Button>
            </div>
          </div>
        </ScrollArea>

        <footer
          class="flex shrink-0 items-center justify-between gap-[var(--pxd-space-sm)] border-t border-border bg-muted/20 p-[var(--pxd-space-md)]"
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="shortcut-restore-btn"
            @click="emit('restoreDefaults')"
          >
            <RotateCcw />
            {{ t('filterShortcuts.settings.restoreDefaults') }}
          </Button>

          <Button
            type="button"
            size="sm"
            :variant="rightPaneMode === 'browse' ? 'secondary' : 'default'"
            data-testid="shortcut-add-btn"
            @click="openBrowse"
          >
            <Plus />
            {{ t('filterShortcuts.settings.add') }}
          </Button>
        </footer>
      </aside>

      <!-- 右欄：即時編輯器或快速新增瀏覽器 -->
      <main class="flex min-w-0 flex-1 flex-col bg-background">
        <FilterShortcutFieldBrowser
          v-if="rightPaneMode === 'browse' || !selectedShortcut"
          :game-version="gameVersion"
          :existing="shortcuts"
          @add-field="handleAddField"
          @select-existing="selectShortcutByKey"
          @remove-field="handleDeleteByKey"
        />
        <FilterShortcutEditor
          v-else
          :key="`${gameVersion}:${selectedKey}`"
          :game-version="gameVersion"
          :shortcut="selectedShortcut"
          @change="handleLiveChange"
        />
      </main>
    </div>
  </div>
</template>

<style scoped>
.pxd-shortcut-settings :deep([data-dnd-placeholder]) {
  opacity: 0.3;
  outline: 1px dashed var(--ring);
  outline-offset: -1px;
}

.pxd-shortcut-settings :deep(.pxd-shortcut-row-item[data-dnd-dragging]) {
  background-color: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-lg);
}
</style>
