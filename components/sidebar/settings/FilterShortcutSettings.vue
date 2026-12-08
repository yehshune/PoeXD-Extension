<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue';
import {
  ArrowLeft,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useSortableTrashList } from '@/components/sidebar/composables/useSortableTrashList';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import {
  catalogFieldKey,
  getCatalogFieldLabel,
  getFilterShortcutCatalog,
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

const {
  gameVersion,
  shortcuts,
  closable = false,
} = defineProps<{
  gameVersion: PoeVersion;
  shortcuts: readonly FilterShortcutDefinition[];
  closable?: boolean;
}>();

const emit = defineEmits<{
  update: [next: FilterShortcutDefinition[]];
  restoreDefaults: [];
  close: [];
}>();

const editorMode = shallowRef<'closed' | 'add' | 'edit'>('closed');
const editingIndex = shallowRef<number | null>(null);
const listRef = useTemplateRef<HTMLElement>('listRef');

const catalog = computed(() => getFilterShortcutCatalog(gameVersion));

const headerTitle = computed(() => {
  if (editorMode.value === 'add') return t('filterShortcuts.settings.addTitle');
  if (editorMode.value === 'edit') return t('filterShortcuts.settings.editTitle');
  return t('filterShortcuts.settings.title');
});

const openAdd = () => {
  editingIndex.value = null;
  editorMode.value = 'add';
};

const openEdit = (index: number) => {
  editingIndex.value = index;
  editorMode.value = 'edit';
};

const closeEditor = () => {
  editorMode.value = 'closed';
  editingIndex.value = null;
};

const handleSave = (definition: FilterShortcutDefinition) => {
  const next = [...shortcuts];
  if (editorMode.value === 'edit' && editingIndex.value !== null) {
    next[editingIndex.value] = definition;
  } else {
    next.push(definition);
  }
  emit('update', next);
  closeEditor();
};

const handleDelete = (index: number) => {
  const next = shortcuts.filter((_, i) => i !== index);
  emit('update', next);
  if (editingIndex.value === index) closeEditor();
};

const formatPresetTag = (item: FilterShortcutDefinition): string => {
  const preset = getShortcutDefaultNumericValue(item);
  if (!preset) return '';
  return formatShortcutBadge({ kind: 'numeric', value: preset });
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
    return {
      item,
      index,
      key: filterShortcutKey(item),
      label,
      presetTag: formatPresetTag(item),
      summary: summarizeShortcut(item),
      iconUrl: resolveShortcutIcon(item.field, item.icon, gameVersion)?.url ?? null,
      fallbackText: (item.shortName?.trim() || label).slice(0, 2),
    };
  }),
);

const canDrag = computed(() => editorMode.value === 'closed' && shortcuts.length > 1);
const hasItems = computed(() => editorMode.value === 'closed' && shortcuts.length > 0);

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
    class="pxd-shortcut-settings flex min-h-0 flex-1 flex-col"
    data-testid="filter-shortcut-settings"
  >
    <header
      class="flex shrink-0 items-center justify-between gap-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-lg)] py-[var(--pxd-space-md)]"
    >
      <div class="flex min-w-0 items-center gap-[var(--pxd-space-sm)]">
        <Button
          v-if="editorMode !== 'closed'"
          type="button"
          variant="ghost"
          size="icon-sm"
          :title="t('filterShortcuts.settings.back')"
          :aria-label="t('filterShortcuts.settings.back')"
          data-testid="shortcut-editor-back"
          @click="closeEditor"
        >
          <ArrowLeft />
        </Button>
        <SlidersHorizontal
          v-else
          class="size-[var(--control-icon-sm,14px)] shrink-0 text-primary"
        />

        <h3 class="m-0 truncate text-[length:var(--pxd-font-body)] font-semibold text-foreground">
          {{ headerTitle }}
        </h3>

        <span
          v-if="editorMode === 'closed' && shortcuts.length > 0"
          class="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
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
        <X />
      </Button>
    </header>

    <template v-if="editorMode === 'closed'">
      <ScrollArea class="min-h-0 flex-1" viewport-class="p-[var(--pxd-space-lg)]">
        <div class="flex flex-col gap-[var(--pxd-space-md)]">
          <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
            {{ t('filterShortcuts.settings.description') }}
          </p>

          <div
            v-if="shortcuts.length === 0"
            class="rounded-md border border-dashed border-border bg-muted/20 px-[var(--pxd-space-lg)] py-[var(--pxd-space-xl)] text-center text-[length:var(--pxd-font-caption)] text-muted-foreground"
          >
            {{ t('filterShortcuts.settings.empty') }}
          </div>

          <div v-else ref="listRef" class="flex flex-col gap-[var(--pxd-space-xs)]">
            <div
              v-for="row in shortcutRows"
              :key="row.key"
              class="pxd-shortcut-row-item flex cursor-grab items-center gap-[var(--pxd-space-sm)] rounded-md border border-border bg-card px-[var(--pxd-space-sm)] py-[var(--pxd-space-sm)] transition-colors hover:bg-accent/50 active:cursor-grabbing"
              :data-shortcut-row="row.key"
            >
              <GripVertical
                class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground"
              />

              <div
                class="flex size-[var(--control-height-sm)] shrink-0 items-center justify-center rounded-sm border border-border bg-muted/50"
              >
                <img v-if="row.iconUrl" :src="row.iconUrl" alt="" class="size-4 object-contain" />
                <span
                  v-else
                  class="text-[length:var(--pxd-font-micro)] font-medium text-muted-foreground"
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
                    class="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-[length:var(--pxd-font-micro)] leading-none tabular-nums text-foreground"
                  >
                    {{ row.presetTag }}
                  </span>
                  <span
                    v-if="row.item.shortName"
                    class="truncate text-[length:var(--pxd-font-micro)] font-normal text-muted-foreground"
                  >
                    · {{ row.item.shortName }}
                  </span>
                </div>
                <div
                  class="truncate text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
                >
                  {{ row.summary }}
                </div>
              </div>

              <div class="flex shrink-0 items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  :title="t('filterShortcuts.settings.edit')"
                  :aria-label="t('filterShortcuts.settings.edit')"
                  :data-testid="`shortcut-edit-${row.index}`"
                  @click="openEdit(row.index)"
                >
                  <Pencil />
                </Button>
                <Button
                  type="button"
                  variant="ghost-destructive"
                  size="icon-sm"
                  :title="t('common.delete')"
                  :aria-label="t('common.delete')"
                  :data-testid="`shortcut-delete-${row.index}`"
                  @click="handleDelete(row.index)"
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </ScrollArea>

      <footer
        class="flex shrink-0 items-center justify-between gap-[var(--pxd-space-sm)] border-t border-border bg-muted/20 px-[var(--pxd-space-lg)] py-[var(--pxd-space-md)]"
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

        <Button type="button" size="sm" data-testid="shortcut-add-btn" @click="openAdd">
          <Plus />
          {{ t('filterShortcuts.settings.add') }}
        </Button>
      </footer>
    </template>

    <FilterShortcutEditor
      v-else
      :key="editorMode === 'edit' ? `edit-${editingIndex}` : 'add'"
      :game-version="gameVersion"
      :existing="shortcuts"
      :editing-index="editingIndex"
      :initial="editingIndex !== null ? shortcuts[editingIndex] : null"
      @save="handleSave"
      @cancel="closeEditor"
    />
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
