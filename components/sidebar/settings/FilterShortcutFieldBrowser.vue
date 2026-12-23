<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { Plus, Search } from '@lucide/vue';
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
} from '@/utils/filter-shortcut-catalog';
import { resolveShortcutIcon } from '@/utils/filter-shortcut-icons';
import {
  COMMON_FILTER_SHORTCUT_FIELDS,
  filterShortcutKey,
  type FilterShortcutDefinition,
} from '@/utils/filter-shortcuts';

const { gameVersion, existing } = defineProps<{
  gameVersion: PoeVersion;
  existing: readonly FilterShortcutDefinition[];
}>();

const emit = defineEmits<{
  addField: [field: FilterCatalogField];
}>();

const searchText = shallowRef('');
const catalog = computed(() => getFilterShortcutCatalog(gameVersion));

const existingKeySet = computed(() => new Set(existing.map((item) => filterShortcutKey(item))));

interface FieldGroup {
  readonly id: string;
  readonly label: string;
  readonly fields: ReadonlyArray<ReturnType<typeof toFieldItem>>;
}

const COMMON_GROUP_ID = 'common';
/** 打開面板前就已加入的欄位；之後加入的留在原位，連點才不會誤加遞補上來的下一項 */
const initiallyAddedKeys = new Set(existing.map((item) => filterShortcutKey(item)));

const toFieldItem = (field: FilterCatalogField) => {
  const key = catalogFieldKey(field.group, field.field);
  return {
    field,
    key,
    fieldLabel: getCatalogFieldLabel(field.field, gameVersion),
    added: existingKeySet.value.has(key),
    iconUrl: resolveShortcutIcon(field.field, undefined, gameVersion)?.url ?? null,
  };
};

/** 打開面板時尚未加入的常用欄位排在最前面；搜尋時只列符合的官方群組，避免同一欄位出現兩次。 */
const commonGroup = computed<FieldGroup>(() => {
  const fields = catalog.value.groups.flatMap((group) => group.fields);
  return {
    id: COMMON_GROUP_ID,
    label: t('filterShortcuts.edit.common'),
    fields: COMMON_FILTER_SHORTCUT_FIELDS.flatMap((id) => {
      const field = fields.find((candidate) => candidate.field === id);
      return field ? [toFieldItem(field)] : [];
    }).filter((item) => !initiallyAddedKeys.has(item.key)),
  };
});

const visibleGroups = computed<FieldGroup[]>(() => {
  const keyword = searchText.value.trim().toLowerCase();
  const official = catalog.value.groups.map((group): FieldGroup => {
    const label = getCatalogGroupLabel(group.id, gameVersion);
    const fields = group.fields
      .map(toFieldItem)
      .filter((item) =>
        [item.fieldLabel, item.field.field, label].some((text) =>
          text.toLowerCase().includes(keyword),
        ),
      );
    return { id: group.id, label, fields };
  });
  return (keyword ? official : [commonGroup.value, ...official]).filter(
    (group) => group.fields.length > 0,
  );
});
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-testid="shortcut-field-browser">
    <div class="relative shrink-0 border-b border-border p-[var(--pxd-space-md)]">
      <Search
        class="pointer-events-none absolute top-1/2 left-[calc(var(--pxd-space-md)+8px)] size-4 -translate-y-1/2 text-muted-foreground"
        :stroke-width="1.5"
      />
      <Input
        v-model="searchText"
        size="sm"
        class="pl-8"
        :placeholder="t('filterShortcuts.editor.fieldSearchPlaceholder')"
        :aria-label="t('filterShortcuts.editor.fieldSearchPlaceholder')"
        data-testid="shortcut-browser-search"
      />
    </div>

    <ScrollArea class="min-h-0 flex-1" viewport-class="p-[var(--pxd-space-sm)]">
      <p
        v-if="visibleGroups.length === 0"
        class="m-0 px-[var(--pxd-space-md)] py-[var(--pxd-space-xl)] text-center text-[length:var(--pxd-font-caption)] text-muted-foreground"
      >
        {{ t('filterShortcuts.editor.fieldNoMatch') }}
      </p>

      <section v-for="group in visibleGroups" :key="group.id" :data-field-group="group.id">
        <h5
          class="m-0 px-[var(--pxd-space-md)] pt-[var(--pxd-space-lg)] pb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-micro)] font-normal text-muted-foreground"
        >
          {{ group.label }}
        </h5>
        <button
          v-for="item in group.fields"
          :key="item.key"
          type="button"
          class="flex h-[var(--control-height-default,32px)] w-full cursor-pointer items-center gap-[var(--pxd-space-md)] px-[var(--pxd-space-md)] text-left text-[length:var(--pxd-font-secondary)] text-foreground transition-colors hover:bg-accent/50 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default disabled:bg-transparent disabled:text-muted-foreground"
          :disabled="item.added"
          :data-testid="`shortcut-browse-field-${item.field.field}`"
          @click="emit('addField', item.field)"
        >
          <span class="flex size-5 shrink-0 items-center justify-center">
            <img
              v-if="item.iconUrl"
              :src="item.iconUrl"
              alt=""
              class="size-5 object-contain"
              loading="lazy"
            />
          </span>
          <span class="min-w-0 flex-1 truncate">{{ item.fieldLabel }}</span>
          <span v-if="item.added" class="shrink-0 text-[length:var(--pxd-font-micro)]">
            {{ t('filterShortcuts.editor.fieldAdded') }}
          </span>
          <Plus
            v-else
            class="size-4 shrink-0 text-muted-foreground"
            :stroke-width="1.5"
            aria-hidden="true"
          />
        </button>
      </section>
    </ScrollArea>
  </div>
</template>
