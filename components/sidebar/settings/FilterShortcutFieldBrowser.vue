<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { Check, Plus, Search, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import {
  catalogFieldKey,
  getCatalogFieldLabel,
  getCatalogGroupLabel,
  getFilterShortcutCatalog,
  type FilterCatalogField,
  type FilterFieldKind,
} from '@/utils/filter-shortcut-catalog';
import { resolveShortcutIcon } from '@/utils/filter-shortcut-icons';
import { filterShortcutKey, type FilterShortcutDefinition } from '@/utils/filter-shortcuts';

const { gameVersion, existing } = defineProps<{
  gameVersion: PoeVersion;
  existing: readonly FilterShortcutDefinition[];
}>();

const emit = defineEmits<{
  addField: [field: FilterCatalogField];
  selectExisting: [key: string];
  removeField: [key: string];
}>();

const searchText = shallowRef('');
const catalog = computed(() => getFilterShortcutCatalog(gameVersion));

const existingKeySet = computed(() => new Set(existing.map((item) => filterShortcutKey(item))));

const kindLabel = (kind: FilterFieldKind): string => {
  if (kind === 'numeric') return t('filterShortcuts.editor.kindNumeric');
  if (kind === 'boolean') return t('filterShortcuts.editor.kindBoolean');
  return t('filterShortcuts.editor.kindOption');
};

const filteredGroups = computed(() => {
  const keyword = searchText.value.trim().toLowerCase();
  return catalog.value.groups
    .map((group) => {
      const groupLabel = getCatalogGroupLabel(group.id, gameVersion);
      const fields = group.fields
        .map((field) => {
          const fieldLabel = getCatalogFieldLabel(field.field, gameVersion);
          const key = catalogFieldKey(field.group, field.field);
          return {
            field,
            fieldLabel,
            key,
            added: existingKeySet.value.has(key),
            iconUrl: resolveShortcutIcon(field.field, undefined, gameVersion)?.url ?? null,
          };
        })
        .filter((item) => {
          if (!keyword) return true;
          return (
            item.fieldLabel.toLowerCase().includes(keyword) ||
            item.field.field.toLowerCase().includes(keyword) ||
            groupLabel.toLowerCase().includes(keyword)
          );
        });
      return { id: group.id, label: groupLabel, fields };
    })
    .filter((group) => group.fields.length > 0);
});
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-testid="shortcut-field-browser">
    <div
      class="flex shrink-0 flex-col gap-[var(--pxd-space-sm)] border-b border-border bg-background px-[var(--pxd-pane-padding)] py-[var(--pxd-space-md)]"
    >
      <div class="flex items-center justify-between gap-2">
        <h4 class="m-0 text-[length:var(--pxd-font-body)] font-medium text-foreground">
          {{ t('filterShortcuts.settings.addTitle') }}
        </h4>
        <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
          {{ t('filterShortcuts.settings.browseHint') }}
        </span>
      </div>
      <div class="relative">
        <Search
          class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          v-model="searchText"
          size="sm"
          class="pl-8"
          :placeholder="t('filterShortcuts.editor.fieldSearchPlaceholder')"
          data-testid="shortcut-browser-search"
        />
      </div>
    </div>

    <ScrollArea class="min-h-0 flex-1" viewport-class="p-[var(--pxd-pane-padding)]">
      <div
        v-if="filteredGroups.length === 0"
        class="rounded-md border border-dashed border-border bg-muted/20 px-[var(--pxd-pane-padding)] py-[var(--pxd-space-xl)] text-center text-[length:var(--pxd-font-caption)] text-muted-foreground"
      >
        {{ t('filterShortcuts.editor.fieldNoMatch') }}
      </div>

      <div v-else class="flex flex-col gap-[var(--pxd-space-lg)]">
        <section
          v-for="group in filteredGroups"
          :key="group.id"
          class="flex flex-col gap-[var(--pxd-space-sm)]"
        >
          <h5 class="m-0 text-[length:var(--pxd-font-caption)] font-semibold text-muted-foreground">
            {{ group.label }}
          </h5>
          <div class="grid grid-cols-2 gap-[var(--pxd-space-sm)]">
            <div
              v-for="item in group.fields"
              :key="item.key"
              class="flex items-center gap-2 rounded-md border px-2.5 py-2 transition-colors"
              :class="
                item.added
                  ? 'border-primary/40 bg-primary/5 text-foreground hover:bg-primary/10'
                  : 'border-border bg-card text-foreground hover:border-border/80 hover:bg-accent/50'
              "
            >
              <button
                type="button"
                class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                :data-testid="`shortcut-browse-field-${item.field.field}`"
                @click="
                  item.added ? emit('selectExisting', item.key) : emit('addField', item.field)
                "
              >
                <span
                  class="flex size-8 shrink-0 items-center justify-center rounded-sm border border-border/70 bg-muted/40"
                >
                  <img
                    v-if="item.iconUrl"
                    :src="item.iconUrl"
                    alt=""
                    class="size-6 object-contain"
                    loading="lazy"
                  />
                  <span
                    v-else
                    class="whitespace-nowrap text-[length:var(--pxd-font-micro)] leading-none font-medium text-muted-foreground"
                  >
                    {{ item.fieldLabel.slice(0, 2) }}
                  </span>
                </span>

                <span class="min-w-0 flex-1">
                  <span
                    class="block truncate text-[length:var(--pxd-font-secondary)] font-medium text-foreground"
                  >
                    {{ item.fieldLabel }}
                  </span>
                  <span class="block text-[length:var(--pxd-font-micro)] text-muted-foreground">
                    {{ kindLabel(item.field.kind) }}
                  </span>
                </span>

                <span
                  v-if="item.added"
                  class="inline-flex shrink-0 items-center gap-1 text-[length:var(--pxd-font-micro)] font-medium text-primary"
                >
                  <Check class="size-3.5" />
                  {{ t('filterShortcuts.editor.fieldAdded') }}
                </span>
                <Plus v-else class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>

              <Button
                v-if="item.added"
                type="button"
                variant="ghost-destructive"
                size="icon-sm"
                class="size-6 shrink-0"
                :title="t('filterShortcuts.settings.removeField')"
                :aria-label="t('filterShortcuts.settings.removeField')"
                @click.stop="emit('removeField', item.key)"
              >
                <X class="size-3.5" />
              </Button>
            </div>
          </div>
        </section>
      </div>
    </ScrollArea>
  </div>
</template>
