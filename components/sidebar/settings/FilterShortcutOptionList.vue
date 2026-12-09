<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue';
import { GripVertical, Search, Star } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useSortableTrashList } from '@/components/sidebar/composables/useSortableTrashList';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import { getCatalogOptionLabel } from '@/utils/filter-shortcut-catalog';

const {
  gameVersion,
  fieldId,
  officialOptions,
  modelValue,
  defaultOption = null,
} = defineProps<{
  gameVersion: PoeVersion;
  fieldId: string;
  officialOptions: readonly string[];
  modelValue: readonly string[];
  defaultOption?: string | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [next: string[]];
  'update:defaultOption': [next: string | null];
}>();

const selectedListRef = useTemplateRef<HTMLElement>('selectedListRef');
const filterText = shallowRef('');

const activeOrderedOptions = computed(() =>
  modelValue.filter((id) => officialOptions.includes(id)),
);

const unselectedOptions = computed(() => {
  const activeSet = new Set(activeOrderedOptions.value);
  return officialOptions.filter((id) => !activeSet.has(id));
});

const matchesFilter = (optId: string): boolean => {
  const keyword = filterText.value.trim().toLowerCase();
  if (!keyword) return true;
  const label = getCatalogOptionLabel(optId, fieldId, gameVersion).toLowerCase();
  return label.includes(keyword) || optId.toLowerCase().includes(keyword);
};

const visibleActiveOptions = computed(() => activeOrderedOptions.value.filter(matchesFilter));
const visibleUnselectedOptions = computed(() => unselectedOptions.value.filter(matchesFilter));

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

const toggleDefault = (optId: string) => {
  const next = defaultOption === optId ? null : optId;
  emit('update:defaultOption', next);
  // 若設為一鍵預設但尚未勾選顯示，一併勾選以保持一致
  if (next && !modelValue.includes(optId)) {
    emit('update:modelValue', [...modelValue, optId]);
  }
};

const selectAll = () => {
  emit('update:modelValue', [...officialOptions]);
};

const clearSelection = () => {
  emit('update:modelValue', []);
};

const canDrag = computed(
  () => filterText.value.trim() === '' && activeOrderedOptions.value.length > 1,
);
const hasItems = computed(() => visibleActiveOptions.value.length > 0);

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
  <div class="pxd-shortcut-option-list flex flex-col gap-2">
    <div class="flex items-center justify-between gap-2">
      <span class="text-[length:var(--pxd-font-caption)] font-medium text-foreground">
        {{ t('filterShortcuts.editor.optionsLabel') }}
      </span>
      <div class="flex items-center gap-1">
        <Button type="button" variant="ghost" size="sm" @click="selectAll">
          {{ t('filterShortcuts.editor.selectAll') }}
        </Button>
        <Button type="button" variant="ghost" size="sm" @click="clearSelection">
          {{ t('filterShortcuts.editor.clearSelection') }}
        </Button>
      </div>
    </div>

    <div v-if="officialOptions.length > 8" class="relative">
      <Search
        class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        v-model="filterText"
        size="sm"
        class="pl-8"
        :placeholder="t('filterShortcuts.editor.optionSearchPlaceholder')"
      />
    </div>

    <ScrollArea
      class="rounded-md border border-border bg-card/40"
      viewport-class="max-h-[248px] p-1.5"
    >
      <div class="flex flex-col gap-1">
        <div
          v-if="visibleActiveOptions.length > 0"
          ref="selectedListRef"
          class="flex flex-col gap-1"
        >
          <div
            v-for="optId in visibleActiveOptions"
            :key="optId"
            class="pxd-shortcut-option-row flex items-center gap-2 rounded-sm px-2 py-1.5 transition-colors hover:bg-accent/50"
            :class="[
              canDrag ? 'cursor-grab active:cursor-grabbing' : '',
              defaultOption === optId ? 'bg-primary/10' : '',
            ]"
            :data-shortcut-option-row="optId"
          >
            <GripVertical
              class="size-4 shrink-0 text-muted-foreground"
              :class="{ 'opacity-30': !canDrag }"
            />
            <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
              <Checkbox :model-value="true" @update:model-value="toggleOption(optId)" />
              <span class="truncate text-[length:var(--pxd-font-secondary)] text-foreground">
                {{ getCatalogOptionLabel(optId, fieldId, gameVersion) }}
              </span>
            </label>
            <button
              type="button"
              class="inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-0.5 text-[length:var(--pxd-font-micro)] transition-colors"
              :class="
                defaultOption === optId
                  ? 'bg-primary/15 font-medium text-primary'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              "
              :title="t('filterShortcuts.editor.setAsDefault')"
              :data-testid="`shortcut-option-default-${optId}`"
              @click.stop="toggleDefault(optId)"
            >
              <Star class="size-3.5" :class="{ 'fill-current': defaultOption === optId }" />
              <span v-if="defaultOption === optId">{{
                t('filterShortcuts.editor.isDefault')
              }}</span>
            </button>
          </div>
        </div>

        <div
          v-for="optId in visibleUnselectedOptions"
          :key="optId"
          class="flex items-center gap-2 rounded-sm px-2 py-1.5 opacity-75 transition-colors hover:bg-accent/50 hover:opacity-100"
        >
          <span class="size-4 shrink-0" aria-hidden="true" />
          <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
            <Checkbox :model-value="false" @update:model-value="toggleOption(optId)" />
            <span class="truncate text-[length:var(--pxd-font-secondary)] text-muted-foreground">
              {{ getCatalogOptionLabel(optId, fieldId, gameVersion) }}
            </span>
          </label>
          <button
            type="button"
            class="inline-flex shrink-0 items-center gap-1 rounded-sm px-2 py-0.5 text-[length:var(--pxd-font-micro)] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            :title="t('filterShortcuts.editor.setAsDefault')"
            :data-testid="`shortcut-option-default-${optId}`"
            @click.stop="toggleDefault(optId)"
          >
            <Star class="size-3.5" />
          </button>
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
