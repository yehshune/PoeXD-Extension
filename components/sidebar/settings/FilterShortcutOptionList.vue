<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { GripVertical } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useSortableTrashList } from '@/components/sidebar/composables/useSortableTrashList';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import { getCatalogOptionLabel } from '@/utils/filter-shortcut-catalog';

const { gameVersion, fieldId, officialOptions, modelValue } = defineProps<{
  gameVersion: PoeVersion;
  fieldId: string;
  officialOptions: readonly string[];
  modelValue: readonly string[];
}>();

const emit = defineEmits<{
  'update:modelValue': [next: string[]];
}>();

const selectedListRef = useTemplateRef<HTMLElement>('selectedListRef');

const activeOrderedOptions = computed(() =>
  modelValue.filter((id) => officialOptions.includes(id)),
);

const unselectedOptions = computed(() => {
  const activeSet = new Set(activeOrderedOptions.value);
  return officialOptions.filter((id) => !activeSet.has(id));
});

const toggleOption = (optId: string) => {
  if (modelValue.includes(optId)) {
    emit(
      'update:modelValue',
      modelValue.filter((id) => id !== optId),
    );
  } else {
    emit('update:modelValue', [...modelValue, optId]);
  }
};

const selectAll = () => {
  emit('update:modelValue', [...officialOptions]);
};

const clearSelection = () => {
  emit('update:modelValue', []);
};

const canDrag = computed(() => activeOrderedOptions.value.length > 1);
const hasItems = computed(() => activeOrderedOptions.value.length > 0);

useSortableTrashList({
  listRef: selectedListRef,
  scrollSelector: '[data-slot="scroll-area-viewport"]',
  draggableSelector: '[data-shortcut-option-row]',
  filter: 'button, input, [data-slot="checkbox"]',
  canDrag,
  hasItems,
  getItemId: (el) => el.dataset.shortcutOptionRow,
  getOrderedIds: () => activeOrderedOptions.value,
  onReorder: (nextIds) => {
    emit('update:modelValue', nextIds);
  },
});
</script>

<template>
  <div class="pxd-shortcut-option-list flex flex-col gap-[var(--pxd-space-xs)]">
    <div class="flex items-center justify-between gap-[var(--pxd-space-sm)]">
      <span class="text-[length:var(--pxd-font-caption)] font-medium text-foreground">
        {{ t('filterShortcuts.editor.optionsLabel') }}
      </span>
      <div class="flex items-center gap-[var(--pxd-space-xs)]">
        <Button type="button" variant="ghost" size="sm" @click="selectAll">
          {{ t('filterShortcuts.editor.selectAll') }}
        </Button>
        <Button type="button" variant="ghost" size="sm" @click="clearSelection">
          {{ t('filterShortcuts.editor.clearSelection') }}
        </Button>
      </div>
    </div>

    <ScrollArea
      class="rounded-md border border-border"
      viewport-class="max-h-[160px] p-[var(--pxd-space-xs)]"
    >
      <div class="flex flex-col gap-0.5">
        <div
          v-if="activeOrderedOptions.length > 0"
          ref="selectedListRef"
          class="flex flex-col gap-0.5"
        >
          <div
            v-for="optId in activeOrderedOptions"
            :key="optId"
            class="pxd-shortcut-option-row flex cursor-grab items-center gap-[var(--pxd-space-sm)] rounded-sm px-[var(--pxd-space-xs)] py-1 hover:bg-accent/50 active:cursor-grabbing"
            :data-shortcut-option-row="optId"
          >
            <GripVertical
              class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground"
            />
            <label
              class="flex min-w-0 flex-1 cursor-pointer items-center gap-[var(--pxd-space-sm)]"
            >
              <Checkbox :model-value="true" @update:model-value="toggleOption(optId)" />
              <span class="truncate text-[length:var(--pxd-font-caption)] text-foreground">
                {{ getCatalogOptionLabel(optId, fieldId, gameVersion) }}
              </span>
            </label>
          </div>
        </div>

        <div
          v-for="optId in unselectedOptions"
          :key="optId"
          class="flex items-center gap-[var(--pxd-space-sm)] rounded-sm px-[var(--pxd-space-xs)] py-1 opacity-75 hover:bg-accent/50"
        >
          <span class="size-[var(--control-icon-sm,14px)] shrink-0" aria-hidden="true" />
          <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-[var(--pxd-space-sm)]">
            <Checkbox :model-value="false" @update:model-value="toggleOption(optId)" />
            <span class="truncate text-[length:var(--pxd-font-caption)] text-muted-foreground">
              {{ getCatalogOptionLabel(optId, fieldId, gameVersion) }}
            </span>
          </label>
        </div>
      </div>
    </ScrollArea>
  </div>
</template>

<style scoped>
.pxd-shortcut-option-list :deep([data-dnd-placeholder]) {
  opacity: 0.3;
  outline: 1px dashed var(--ring);
  outline-offset: -1px;
}

.pxd-shortcut-option-list :deep(.pxd-shortcut-option-row[data-dnd-dragging]) {
  background-color: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-lg);
}
</style>
