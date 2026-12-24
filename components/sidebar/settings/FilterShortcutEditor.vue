<script setup lang="ts">
/**
 * 單一 Shortcut 的編輯面板（快捷列就地編輯的彈出面板內容）。本地表單狀態只在建立時讀一次 `shortcut` 初值：
 * 父層切換編輯對象時以 `:key` 重建本元件來重設，不監聽 props 變化。
 * 驗證與組裝交給 `utils/filter-shortcut-draft.ts`，本元件只負責表單狀態與錯誤文字翻譯。
 */
import { computed, shallowRef, watch } from 'vue';
import { Image as ImageIcon } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import {
  catalogFieldKey,
  getCatalogFieldLabel,
  getFilterShortcutCatalog,
} from '@/utils/filter-shortcut-catalog';
import { resolveShortcutIcon } from '@/utils/filter-shortcut-icons';
import { formatShortcutChipLabel } from '@/utils/filter-shortcut-label';
import {
  FILTER_SHORTCUT_MAX_SHORT_NAME_LENGTH,
  resolveFilterShortcutKind,
  type FilterShortcutDefinition,
} from '@/utils/filter-shortcuts';
import {
  buildFilterShortcutFromDraft,
  formatShortcutValuesText,
  isBooleanDefaultMode,
  type BooleanDefaultMode,
  type FilterShortcutDraft,
  type FilterShortcutDraftError,
} from '@/utils/filter-shortcut-draft';
import FilterShortcutIconPicker from './FilterShortcutIconPicker.vue';
import FilterShortcutOptionList from './FilterShortcutOptionList.vue';

const {
  gameVersion,
  shortcut,
  iconOnly = false,
} = defineProps<{
  gameVersion: PoeVersion;
  shortcut: FilterShortcutDefinition;
  iconOnly?: boolean;
}>();

const iconPickerOpen = defineModel<boolean>('iconPickerOpen', { default: false });

const emit = defineEmits<{
  change: [definition: FilterShortcutDefinition];
  remove: [];
}>();

const catalog = computed(() => getFilterShortcutCatalog(gameVersion));
const selectedField = computed(
  () => catalog.value.byKey.get(catalogFieldKey(shortcut.group, shortcut.field)) ?? null,
);
const currentFieldLabel = computed(() => getCatalogFieldLabel(shortcut.field, gameVersion));
const fieldKind = computed(() => resolveFilterShortcutKind(shortcut, selectedField.value?.kind));
const officialOptions = computed(() => selectedField.value?.options ?? []);
/** 留空時按鈕會顯示的文字；數值條件由系統接在後面，選項則直接顯示選項名稱 */
const shortNamePlaceholder = computed(
  () =>
    formatShortcutChipLabel(
      { field: shortcut.field },
      fieldKind.value,
      fieldKind.value === 'option' ? (shortcut.defaultOption ?? null) : null,
      gameVersion,
    ).chipText,
);

const initialOptionList =
  Array.isArray(shortcut.values) && typeof shortcut.values[0] === 'string'
    ? (shortcut.values as string[])
    : null;

const defaultMinText = shallowRef(
  shortcut.defaultMin !== undefined ? String(shortcut.defaultMin) : '',
);
const defaultMaxText = shallowRef(
  shortcut.defaultMax !== undefined ? String(shortcut.defaultMax) : '',
);
const valuesText = shallowRef(formatShortcutValuesText(shortcut.values));
const selectedOptions = shallowRef<string[]>([...(initialOptionList ?? officialOptions.value)]);
const defaultOption = shallowRef<string | null | undefined>(shortcut.defaultOption);
const shortName = shallowRef(shortcut.shortName ?? '');
const icon = shallowRef<string | null | undefined>(shortcut.icon);

const resolvedIcon = computed(() => resolveShortcutIcon(shortcut.field, icon.value, gameVersion));

const booleanDefaultMode = computed<BooleanDefaultMode>(() => {
  if (defaultOption.value === null) return 'menu';
  return defaultOption.value === 'false' ? 'false' : 'true';
});

const handleBooleanDefaultChange = (next: unknown) => {
  if (!isBooleanDefaultMode(next)) return;
  defaultOption.value = next === 'menu' ? null : next;
};

const draft = computed<FilterShortcutDraft>(() => ({
  group: shortcut.group,
  field: shortcut.field,
  kind: fieldKind.value,
  defaultMinText: defaultMinText.value,
  defaultMaxText: defaultMaxText.value,
  valuesText: valuesText.value,
  officialOptions: officialOptions.value,
  selectedOptions: selectedOptions.value,
  defaultOption: defaultOption.value,
  shortName: shortName.value,
  icon: icon.value,
}));

const formatDraftError = (error: FilterShortcutDraftError): string => {
  switch (error.code) {
    case 'invalid-number':
      return t('filterShortcuts.validation.invalidNumber', { value: error.value });
    case 'invalid-default-range':
      return t('filterShortcuts.validation.invalidDefaultRange');
    case 'empty-list':
      return t('filterShortcuts.validation.emptyList');
    case 'too-many-values':
      return t('filterShortcuts.validation.tooManyValues', {
        count: String(error.count),
        max: String(error.max),
      });
    case 'invalid-bounds':
      return t('filterShortcuts.validation.invalidBounds');
  }
};

const buildResult = computed(() => buildFilterShortcutFromDraft(draft.value));
const validationError = computed(() =>
  buildResult.value.ok ? null : formatDraftError(buildResult.value.error),
);

// 表單欄位多且都以 v-model 綁定，統一在組裝結果改變時即時回寫；序列化比對避免無實質變化的重複 emit
let lastEmittedJson = JSON.stringify(shortcut);
watch(buildResult, (result) => {
  if (!result.ok) return;
  const serialized = JSON.stringify(result.value);
  if (serialized === lastEmittedJson) return;
  lastEmittedJson = serialized;
  emit('change', result.value);
});
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-testid="filter-shortcut-editor">
    <header
      class="flex shrink-0 items-center gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-lg)] py-[var(--pxd-space-sm)]"
    >
      <span
        class="min-w-0 flex-1 truncate text-[length:var(--pxd-font-secondary)] font-medium text-foreground"
      >
        {{ currentFieldLabel }}
      </span>
      <Button
        type="button"
        variant="ghost-destructive"
        size="sm"
        class="shrink-0"
        data-testid="shortcut-remove"
        @click="emit('remove')"
      >
        {{ t('filterShortcuts.settings.removeField') }}
      </Button>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <div
        class="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-[var(--pxd-space-lg)] gap-y-[var(--pxd-space-md)] p-[var(--pxd-space-lg)] text-[length:var(--pxd-font-secondary)]"
      >
        <template v-if="fieldKind === 'numeric'">
          <span class="pt-1 text-muted-foreground">{{ t('filterShortcuts.editor.onClick') }}</span>
          <div class="flex items-center gap-[var(--pxd-space-sm)]">
            <Input
              v-model="defaultMinText"
              inputmode="decimal"
              size="sm"
              class="min-w-0 flex-1 tabular-nums"
              :placeholder="t('filterShortcuts.minPlaceholder')"
              :aria-label="t('filterShortcuts.minPlaceholder')"
              data-testid="shortcut-default-min"
            />
            <span class="shrink-0 text-muted-foreground">–</span>
            <Input
              v-model="defaultMaxText"
              inputmode="decimal"
              size="sm"
              class="min-w-0 flex-1 tabular-nums"
              :placeholder="t('filterShortcuts.maxPlaceholder')"
              :aria-label="t('filterShortcuts.maxPlaceholder')"
              data-testid="shortcut-default-max"
            />
          </div>

          <span class="pt-1 text-muted-foreground">{{
            t('filterShortcuts.editor.menuValues')
          }}</span>
          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <Input
              v-model="valuesText"
              size="sm"
              class="tabular-nums"
              :aria-label="t('filterShortcuts.editor.menuValues')"
              data-testid="shortcut-values-text"
            />
            <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
              {{ t('filterShortcuts.editor.menuValuesHint') }}
            </span>
          </div>
        </template>

        <template v-else-if="fieldKind === 'boolean'">
          <span class="pt-1 text-muted-foreground">{{ t('filterShortcuts.editor.onClick') }}</span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            class="grid w-full grid-cols-3"
            :model-value="booleanDefaultMode"
            @update:model-value="handleBooleanDefaultChange"
          >
            <ToggleGroupItem value="true" class="w-full" data-testid="shortcut-boolean-default-yes">
              {{ t('filterShortcuts.boolean.yes') }}
            </ToggleGroupItem>
            <ToggleGroupItem value="false" class="w-full" data-testid="shortcut-boolean-default-no">
              {{ t('filterShortcuts.boolean.no') }}
            </ToggleGroupItem>
            <ToggleGroupItem
              value="menu"
              class="w-full"
              data-testid="shortcut-boolean-default-menu"
            >
              {{ t('filterShortcuts.editor.booleanDefaultMenu') }}
            </ToggleGroupItem>
          </ToggleGroup>
        </template>

        <span class="pt-1 text-muted-foreground">{{ t('filterShortcuts.editor.icon') }}</span>
        <div>
          <FilterShortcutIconPicker
            v-model:open="iconPickerOpen"
            :game-version="gameVersion"
            :field-id="shortcut.field"
            :icon="icon"
            @select="icon = $event"
          >
            <Button type="button" variant="outline" size="sm" data-testid="shortcut-icon-trigger">
              <img
                v-if="resolvedIcon"
                :src="resolvedIcon.url"
                alt=""
                class="size-5 object-contain"
              />
              <ImageIcon v-else :stroke-width="1.5" />
              {{
                resolvedIcon
                  ? t('filterShortcuts.editor.iconChange')
                  : t('filterShortcuts.editor.iconChoose')
              }}
            </Button>
          </FilterShortcutIconPicker>
        </div>

        <span class="pt-1 text-muted-foreground">{{ t('filterShortcuts.editor.shortName') }}</span>
        <div class="flex flex-col gap-[var(--pxd-space-xs)]">
          <Input
            v-model="shortName"
            size="sm"
            :maxlength="FILTER_SHORTCUT_MAX_SHORT_NAME_LENGTH"
            :placeholder="shortNamePlaceholder"
            :aria-label="t('filterShortcuts.editor.shortName')"
            data-testid="shortcut-short-name"
          />
          <span
            v-if="iconOnly && resolvedIcon"
            class="text-[length:var(--pxd-font-micro)] text-muted-foreground"
            data-testid="shortcut-short-name-hidden"
          >
            {{ t('filterShortcuts.editor.shortNameHidden') }}
          </span>
        </div>

        <FilterShortcutOptionList
          v-if="fieldKind === 'option' && officialOptions.length > 0"
          v-model="selectedOptions"
          class="col-span-2"
          :game-version="gameVersion"
          :field-id="shortcut.field"
          :official-options="officialOptions"
          :default-option="typeof defaultOption === 'string' ? defaultOption : null"
          @update:default-option="defaultOption = $event ?? undefined"
        />
      </div>
    </ScrollArea>

    <div
      v-if="validationError"
      role="alert"
      class="shrink-0 border-t border-border px-[var(--pxd-space-lg)] py-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)] text-destructive"
      data-testid="shortcut-validation-error"
    >
      {{ validationError }}
    </div>
  </div>
</template>
