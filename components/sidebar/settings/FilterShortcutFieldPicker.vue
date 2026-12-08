<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { Check, ChevronDown, Search, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import {
  catalogFieldKey,
  getCatalogFieldLabel,
  getCatalogGroupLabel,
  getFilterShortcutCatalog,
  type FilterFieldKind,
} from '@/utils/filter-shortcut-catalog';
import { checkShortcutConflict, type FilterShortcutDefinition } from '@/utils/filter-shortcuts';

const {
  gameVersion,
  modelValue,
  groupLabel,
  fieldLabel,
  fieldKind,
  existing,
  editingIndex = null,
} = defineProps<{
  gameVersion: PoeVersion;
  modelValue: string;
  groupLabel: string;
  fieldLabel: string;
  fieldKind: FilterFieldKind;
  existing: readonly FilterShortcutDefinition[];
  editingIndex?: number | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [key: string];
}>();

const open = shallowRef(false);
const searchQuery = shallowRef('');

const catalog = computed(() => getFilterShortcutCatalog(gameVersion));

const kindLabel = (kind: FilterFieldKind) => {
  if (kind === 'numeric') return t('filterShortcuts.editor.kindNumeric');
  if (kind === 'boolean') return t('filterShortcuts.editor.kindBoolean');
  return t('filterShortcuts.editor.kindOption');
};

const filteredGroups = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  const ignoreIdx = editingIndex ?? undefined;
  return catalog.value.groups
    .map((group) => {
      const label = getCatalogGroupLabel(group.id, gameVersion);
      const groupMatches = !q || label.toLowerCase().includes(q);
      const fields = group.fields
        .map((field) => {
          const disabled =
            checkShortcutConflict(existing, { group: group.id, field: field.field }, ignoreIdx) !==
            null;
          return {
            key: catalogFieldKey(group.id, field.field),
            field,
            label: getCatalogFieldLabel(field.field, gameVersion),
            disabled,
          };
        })
        .filter(
          (item) =>
            groupMatches ||
            item.label.toLowerCase().includes(q) ||
            item.field.field.toLowerCase().includes(q),
        );
      return { id: group.id, label, fields };
    })
    .filter((group) => group.fields.length > 0);
});

const selectField = (key: string, disabled: boolean) => {
  if (disabled) return;
  emit('update:modelValue', key);
  open.value = false;
  searchQuery.value = '';
};
</script>

<template>
  <Popover :open="open" @update:open="open = $event">
    <PopoverTrigger as-child>
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="w-full justify-between font-normal"
        data-testid="shortcut-field-trigger"
      >
        <span class="flex min-w-0 items-center gap-[var(--pxd-space-xs)] truncate">
          <span class="shrink-0 text-[length:var(--pxd-font-micro)] text-muted-foreground">
            {{ groupLabel }} /
          </span>
          <span class="truncate font-medium text-foreground">{{ fieldLabel }}</span>
        </span>
        <span class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
          <span
            class="rounded-sm bg-muted px-1.5 py-0.5 text-[length:var(--pxd-font-micro)] text-muted-foreground"
          >
            {{ kindLabel(fieldKind) }}
          </span>
          <ChevronDown class="text-muted-foreground" />
        </span>
      </Button>
    </PopoverTrigger>
    <PopoverContent
      align="start"
      :side-offset="4"
      :collision-padding="8"
      class="flex w-[var(--reka-popover-trigger-width)] min-w-[var(--pxd-result-board-seller-popover-width,260px)] flex-col gap-[var(--pxd-space-sm)] p-[var(--pxd-space-sm)]"
      @click.stop
    >
      <div class="relative flex items-center">
        <Search
          class="pointer-events-none absolute left-[var(--input-padding-x-sm)] size-[var(--control-icon-sm,14px)] text-muted-foreground"
        />
        <Input
          v-model="searchQuery"
          size="sm"
          class="w-full pl-[calc(var(--input-padding-x-sm)+var(--control-icon-sm,14px)+var(--pxd-space-sm))] pr-[calc(var(--control-height-sm)+var(--pxd-space-xs))]"
          :placeholder="t('filterShortcuts.editor.fieldSearchPlaceholder')"
          data-testid="shortcut-field-search"
        />
        <Button
          v-if="searchQuery"
          type="button"
          variant="ghost"
          size="icon-sm"
          class="absolute right-[var(--pxd-space-xs)]"
          :aria-label="t('common.clearSearch')"
          @click="searchQuery = ''"
        >
          <X />
        </Button>
      </div>

      <ScrollArea viewport-class="max-h-[min(var(--pxd-menu-max-height,240px),40vh)]">
        <p
          v-if="filteredGroups.length === 0"
          class="m-0 py-[var(--pxd-space-lg)] text-center text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >
          {{ t('filterShortcuts.editor.fieldNoMatch') }}
        </p>
        <div v-else class="flex flex-col gap-[var(--pxd-space-sm)] pr-[var(--pxd-space-xs)]">
          <div v-for="group in filteredGroups" :key="group.id" class="flex flex-col gap-0.5">
            <div
              class="px-[var(--pxd-space-sm)] py-0.5 text-[length:var(--pxd-font-micro)] font-semibold text-muted-foreground"
            >
              {{ group.label }}
            </div>
            <Button
              v-for="item in group.fields"
              :key="item.key"
              type="button"
              variant="ghost"
              size="sm"
              class="w-full justify-between font-normal"
              :class="
                modelValue === item.key
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-foreground'
              "
              :disabled="item.disabled"
              :data-shortcut-field-option="item.key"
              :data-shortcut-field-disabled="item.disabled ? 'true' : 'false'"
              @click="selectField(item.key, item.disabled)"
            >
              <span class="flex min-w-0 items-center gap-[var(--pxd-space-xs)] truncate">
                <Check
                  class="size-3.5 shrink-0"
                  :class="modelValue === item.key ? 'opacity-100' : 'opacity-0'"
                />
                <span class="truncate">{{ item.label }}</span>
              </span>
              <span class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
                <span
                  v-if="item.disabled"
                  class="rounded-sm bg-muted px-1.5 py-0.5 text-[length:var(--pxd-font-micro)] text-muted-foreground"
                >
                  {{ t('filterShortcuts.editor.fieldAdded') }}
                </span>
                <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
                  {{ kindLabel(item.field.kind) }}
                </span>
              </span>
            </Button>
          </div>
        </div>
      </ScrollArea>
    </PopoverContent>
  </Popover>
</template>
