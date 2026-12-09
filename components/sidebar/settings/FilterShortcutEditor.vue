<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import { Image as ImageIcon, ListFilter, MousePointerClick, Star, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import {
  catalogFieldKey,
  getCatalogFieldLabel,
  getCatalogGroupLabel,
  getCatalogOptionLabel,
  getFilterShortcutCatalog,
} from '@/utils/filter-shortcut-catalog';
import { resolveShortcutIcon } from '@/utils/filter-shortcut-icons';
import {
  FILTER_SHORTCUT_MAX_RANGE_VALUES,
  FILTER_SHORTCUT_MAX_SHORT_NAME_LENGTH,
  expandNumericRange,
  isFilterShortcutRange,
  type FilterShortcutDefinition,
  type FilterShortcutValues,
} from '@/utils/filter-shortcuts';
import FilterShortcutIconPicker from './FilterShortcutIconPicker.vue';
import FilterShortcutOptionList from './FilterShortcutOptionList.vue';

const { gameVersion, shortcut } = defineProps<{
  gameVersion: PoeVersion;
  shortcut: FilterShortcutDefinition;
}>();

const emit = defineEmits<{
  change: [definition: FilterShortcutDefinition];
}>();

const catalog = computed(() => getFilterShortcutCatalog(gameVersion));
const fieldKey = computed(() => catalogFieldKey(shortcut.group, shortcut.field));
const selectedField = computed(() => catalog.value.byKey.get(fieldKey.value) ?? null);
const currentFieldLabel = computed(() => getCatalogFieldLabel(shortcut.field, gameVersion));
const currentGroupLabel = computed(() => getCatalogGroupLabel(shortcut.group, gameVersion));
const fieldKind = computed(
  () =>
    selectedField.value?.kind ??
    (shortcut.defaultMin !== undefined ||
    shortcut.defaultMax !== undefined ||
    isFilterShortcutRange(shortcut.values)
      ? 'numeric'
      : 'option'),
);
const officialOptions = computed(() => selectedField.value?.options ?? []);

const kindLabel = computed(() => {
  if (fieldKind.value === 'numeric') return t('filterShortcuts.editor.kindNumeric');
  if (fieldKind.value === 'boolean') return t('filterShortcuts.editor.kindBoolean');
  return t('filterShortcuts.editor.kindOption');
});

const defaultMinText = shallowRef(
  shortcut.defaultMin !== undefined ? String(shortcut.defaultMin) : '',
);
const defaultMaxText = shallowRef(
  shortcut.defaultMax !== undefined ? String(shortcut.defaultMax) : '',
);
const numericMode = shallowRef<'range' | 'list'>(
  Array.isArray(shortcut.values) && typeof shortcut.values[0] === 'number' ? 'list' : 'range',
);
const rangeFrom = shallowRef(
  isFilterShortcutRange(shortcut.values) ? String(shortcut.values.from) : '1',
);
const rangeTo = shallowRef(
  isFilterShortcutRange(shortcut.values) ? String(shortcut.values.to) : '20',
);
const rangeStep = shallowRef(
  isFilterShortcutRange(shortcut.values) ? String(shortcut.values.step) : '1',
);
const customListText = shallowRef(
  Array.isArray(shortcut.values) && typeof shortcut.values[0] === 'number'
    ? (shortcut.values as number[]).join(', ')
    : '',
);
const selectedOptions = shallowRef<string[]>(
  Array.isArray(shortcut.values) && typeof shortcut.values[0] === 'string'
    ? [...(shortcut.values as string[])]
    : [...officialOptions.value],
);
const defaultOption = shallowRef<string | null | undefined>(shortcut.defaultOption);
const shortName = shallowRef(shortcut.shortName ?? '');
const icon = shallowRef<string | null | undefined>(shortcut.icon);
const iconPickerOpen = shallowRef(false);

const resolvedIcon = computed(() => resolveShortcutIcon(shortcut.field, icon.value, gameVersion));

const activeOptionDefaultLabel = computed(() => {
  if (typeof defaultOption.value !== 'string' || !defaultOption.value.trim()) return null;
  if (!officialOptions.value.includes(defaultOption.value)) return null;
  return getCatalogOptionLabel(defaultOption.value, shortcut.field, gameVersion);
});

const booleanDefaultMode = computed<'true' | 'false' | 'menu'>(() => {
  if (defaultOption.value === null) return 'menu';
  if (defaultOption.value === 'false') return 'false';
  return 'true';
});

const handleBooleanDefaultChange = (next: unknown) => {
  if (next === 'true') defaultOption.value = 'true';
  else if (next === 'false') defaultOption.value = 'false';
  else if (next === 'menu') defaultOption.value = null;
};

const handleNumericModeChange = (next: unknown) => {
  if (next === 'range' || next === 'list') {
    numericMode.value = next;
  }
};

const clearNumericDefault = () => {
  defaultMinText.value = '';
  defaultMaxText.value = '';
};

const toggleNumericChipAsDefaultMin = (val: number) => {
  if (parsedDefaultMin.value.ok && parsedDefaultMin.value.value === val) {
    defaultMinText.value = '';
    return;
  }
  defaultMinText.value = String(val);
  if (
    parsedDefaultMax.value.ok &&
    parsedDefaultMax.value.value !== undefined &&
    parsedDefaultMax.value.value < val
  ) {
    defaultMaxText.value = '';
  }
};

const parseDecimalInput = (raw: string | number): number => {
  const trimmed = String(raw).trim();
  if (!trimmed) return Number.NaN;
  return Number(trimmed);
};

const parseOptionalDefault = (
  raw: string | number,
): { ok: true; value: number | undefined } | { ok: false; raw: string } => {
  const trimmed = String(raw).trim();
  if (!trimmed) return { ok: true, value: undefined };
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return { ok: false, raw: trimmed };
  return { ok: true, value: num };
};

const parsedDefaultMin = computed(() => parseOptionalDefault(defaultMinText.value));
const parsedDefaultMax = computed(() => parseOptionalDefault(defaultMaxText.value));

const expandedRangePreview = computed(() => {
  if (fieldKind.value !== 'numeric' || numericMode.value !== 'range') return null;
  return expandNumericRange({
    from: parseDecimalInput(rangeFrom.value),
    to: parseDecimalInput(rangeTo.value),
    step: parseDecimalInput(rangeStep.value),
  });
});

const parsedCustomList = computed<{ ok: true; values: number[] } | { ok: false; message: string }>(
  () => {
    const parts = customListText.value
      .split(/[\s,，]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      return { ok: false, message: t('filterShortcuts.validation.emptyList') };
    }
    const nums: number[] = [];
    for (const part of parts) {
      const n = Number(part);
      if (!Number.isFinite(n)) {
        return {
          ok: false,
          message: t('filterShortcuts.validation.invalidNumber', { value: part }),
        };
      }
      if (!nums.includes(n)) nums.push(n);
    }
    if (nums.length > FILTER_SHORTCUT_MAX_RANGE_VALUES) {
      return {
        ok: false,
        message: t('filterShortcuts.validation.tooManyValues', {
          count: String(nums.length),
          max: String(FILTER_SHORTCUT_MAX_RANGE_VALUES),
        }),
      };
    }
    return { ok: true, values: nums };
  },
);

const numericPreviewValues = computed<number[] | null>(() => {
  if (fieldKind.value !== 'numeric') return null;
  if (numericMode.value === 'range') {
    return expandedRangePreview.value?.ok ? expandedRangePreview.value.values : null;
  }
  return parsedCustomList.value.ok ? parsedCustomList.value.values : null;
});

const validationError = computed<string | null>(() => {
  if (fieldKind.value === 'numeric') {
    if (!parsedDefaultMin.value.ok) {
      return t('filterShortcuts.validation.invalidNumber', { value: parsedDefaultMin.value.raw });
    }
    if (!parsedDefaultMax.value.ok) {
      return t('filterShortcuts.validation.invalidNumber', { value: parsedDefaultMax.value.raw });
    }
    if (
      parsedDefaultMin.value.value !== undefined &&
      parsedDefaultMax.value.value !== undefined &&
      parsedDefaultMin.value.value > parsedDefaultMax.value.value
    ) {
      return t('filterShortcuts.validation.invalidDefaultRange');
    }

    if (numericMode.value === 'range') {
      const result = expandedRangePreview.value;
      if (result && !result.ok) {
        if (result.code === 'too-many-values') {
          return t('filterShortcuts.validation.tooManyValues', {
            count: String(result.count),
            max: String(result.max),
          });
        }
        if (result.code === 'non-positive-step') {
          return t('filterShortcuts.validation.nonPositiveStep');
        }
        if (result.code === 'invalid-bounds') {
          return t('filterShortcuts.validation.invalidBounds');
        }
        return t('filterShortcuts.validation.invalidRange');
      }
    } else if (!parsedCustomList.value.ok) {
      return parsedCustomList.value.message;
    }
  }
  return null;
});

const builtDefinition = computed<FilterShortcutDefinition | null>(() => {
  if (validationError.value) return null;

  let values: FilterShortcutValues | undefined;
  let defaultMin: number | undefined;
  let defaultMax: number | undefined;
  let nextDefaultOption: string | null | undefined;

  if (fieldKind.value === 'numeric') {
    if (parsedDefaultMin.value.ok) defaultMin = parsedDefaultMin.value.value;
    if (parsedDefaultMax.value.ok) defaultMax = parsedDefaultMax.value.value;

    if (numericMode.value === 'range') {
      values = {
        from: parseDecimalInput(rangeFrom.value),
        to: parseDecimalInput(rangeTo.value),
        step: parseDecimalInput(rangeStep.value),
      };
    } else if (parsedCustomList.value.ok) {
      values = parsedCustomList.value.values;
    }
  } else if (fieldKind.value === 'option') {
    const official = officialOptions.value;
    const cleaned = selectedOptions.value.filter((id) => official.includes(id));
    if (cleaned.length > 0 && cleaned.length < official.length) {
      values = cleaned;
    } else if (cleaned.length === official.length && cleaned.some((id, i) => id !== official[i])) {
      values = cleaned;
    }
    if (typeof defaultOption.value === 'string' && official.includes(defaultOption.value)) {
      nextDefaultOption = defaultOption.value;
    }
  } else if (fieldKind.value === 'boolean') {
    if (defaultOption.value === 'false' || defaultOption.value === null) {
      nextDefaultOption = defaultOption.value;
    }
  }

  const trimmedShortName = shortName.value.trim();
  return {
    group: shortcut.group,
    field: shortcut.field,
    ...(defaultMin !== undefined ? { defaultMin } : {}),
    ...(defaultMax !== undefined ? { defaultMax } : {}),
    ...(nextDefaultOption !== undefined ? { defaultOption: nextDefaultOption } : {}),
    ...(values !== undefined ? { values } : {}),
    ...(trimmedShortName ? { shortName: trimmedShortName } : {}),
    ...(icon.value !== undefined ? { icon: icon.value } : {}),
  };
});

let lastEmittedJson = JSON.stringify(shortcut);

watch(builtDefinition, (next) => {
  if (!next) return;
  const serialized = JSON.stringify(next);
  if (serialized === lastEmittedJson) return;
  lastEmittedJson = serialized;
  emit('change', next);
});
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col bg-background" data-testid="filter-shortcut-editor">
    <!-- 頂部欄位識別與外觀（明確可點的換圖示按鈕 + 欄位名 + 條件式簡稱說明） -->
    <div
      class="flex shrink-0 items-center gap-[var(--pxd-space-md)] border-b border-border bg-background px-[var(--pxd-pane-padding)] py-[var(--pxd-space-md)]"
    >
      <FilterShortcutIconPicker
        :open="iconPickerOpen"
        :game-version="gameVersion"
        :field-id="shortcut.field"
        :icon="icon"
        @update:open="iconPickerOpen = $event"
        @select="icon = $event"
      >
        <button
          type="button"
          class="group flex h-12 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-border bg-card px-2.5 transition-colors hover:border-primary/60 hover:bg-accent/50"
          :title="t('filterShortcuts.editor.iconButton')"
          data-testid="shortcut-icon-trigger"
        >
          <img
            v-if="resolvedIcon"
            :src="resolvedIcon.url"
            alt=""
            class="size-8 shrink-0 object-contain"
          />
          <ImageIcon v-else class="size-5 shrink-0 text-muted-foreground" />
          <span
            class="text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground transition-colors group-hover:text-foreground"
          >
            {{ t('filterShortcuts.editor.iconButton') }}
          </span>
        </button>
      </FilterShortcutIconPicker>

      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-[var(--pxd-space-xs)]">
          <h4 class="m-0 truncate text-[length:var(--pxd-font-body)] font-semibold text-foreground">
            {{ currentFieldLabel }}
          </h4>
          <span
            class="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-[length:var(--pxd-font-micro)] text-muted-foreground"
          >
            {{ kindLabel }}
          </span>
        </div>
        <div class="mt-0.5 truncate text-[length:var(--pxd-font-micro)] text-muted-foreground">
          {{ currentGroupLabel }}
        </div>
      </div>

      <div class="flex w-44 shrink-0 flex-col gap-0.5">
        <Input
          v-model="shortName"
          size="sm"
          :class="{ 'opacity-65': Boolean(resolvedIcon) }"
          :maxlength="FILTER_SHORTCUT_MAX_SHORT_NAME_LENGTH"
          :placeholder="t('filterShortcuts.editor.shortNameLabel')"
          :title="
            resolvedIcon
              ? t('filterShortcuts.editor.shortNameHiddenByIcon')
              : t('filterShortcuts.editor.shortNameHint')
          "
          data-testid="shortcut-short-name"
        />
        <span
          v-if="resolvedIcon"
          class="truncate text-[length:var(--pxd-font-micro)] text-muted-foreground"
        >
          {{ t('filterShortcuts.editor.shortNameHiddenByIcon') }}
        </span>
      </div>
    </div>

    <ScrollArea class="min-h-0 flex-1" viewport-class="p-[var(--pxd-pane-padding)]">
      <div class="flex flex-col gap-[var(--pxd-space-md)]">
        <!-- 卡片 1：點擊按鈕時（一鍵套用） -->
        <section
          class="flex flex-col gap-[var(--pxd-space-sm)] rounded-md border border-border bg-card p-[var(--pxd-space-md)]"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-[var(--pxd-space-xs)]">
              <MousePointerClick class="size-4 shrink-0 text-primary" />
              <span class="text-[length:var(--pxd-font-secondary)] font-semibold text-foreground">
                {{ t('filterShortcuts.editor.onClickSection') }}
              </span>
            </div>
            <Button
              v-if="fieldKind === 'numeric' && (defaultMinText || defaultMaxText)"
              type="button"
              variant="ghost"
              size="sm"
              class="h-6 px-2 text-[length:var(--pxd-font-micro)] text-muted-foreground"
              @click="clearNumericDefault"
            >
              <X class="size-3" />
              {{ t('filterShortcuts.editor.clearPreset') }}
            </Button>
            <Button
              v-else-if="fieldKind === 'option' && activeOptionDefaultLabel"
              type="button"
              variant="ghost"
              size="sm"
              class="h-6 px-2 text-[length:var(--pxd-font-micro)] text-muted-foreground"
              @click="defaultOption = undefined"
            >
              <X class="size-3" />
              {{ t('filterShortcuts.editor.clearPreset') }}
            </Button>
          </div>

          <!-- 數值型預設 -->
          <template v-if="fieldKind === 'numeric'">
            <div class="flex items-center gap-[var(--pxd-space-sm)]">
              <Input
                v-model="defaultMinText"
                inputmode="decimal"
                size="sm"
                class="min-w-0 flex-1 tabular-nums"
                :placeholder="t('filterShortcuts.minPlaceholder')"
                data-testid="shortcut-default-min"
              />
              <span class="shrink-0 text-muted-foreground">–</span>
              <Input
                v-model="defaultMaxText"
                inputmode="decimal"
                size="sm"
                class="min-w-0 flex-1 tabular-nums"
                :placeholder="t('filterShortcuts.maxPlaceholder')"
                data-testid="shortcut-default-max"
              />
            </div>
            <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
              {{ t('filterShortcuts.editor.defaultPresetHint') }}
            </span>
          </template>

          <!-- 選項型預設狀態（與下方星號聯動，不重複做下拉） -->
          <template v-else-if="fieldKind === 'option'">
            <div
              v-if="activeOptionDefaultLabel"
              class="flex items-center gap-2 rounded-sm border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[length:var(--pxd-font-caption)] font-medium text-foreground"
              data-testid="shortcut-option-default-chip"
            >
              <Star class="size-3.5 shrink-0 fill-current text-primary" />
              <span>
                {{
                  t('filterShortcuts.editor.optionDefaultCurrent', {
                    value: activeOptionDefaultLabel,
                  })
                }}
              </span>
            </div>
            <p v-else class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
              {{ t('filterShortcuts.editor.optionDefaultUnset') }}
            </p>
          </template>

          <!-- 布林型預設 -->
          <template v-else-if="fieldKind === 'boolean'">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              class="grid w-full grid-cols-3"
              :model-value="booleanDefaultMode"
              @update:model-value="handleBooleanDefaultChange"
            >
              <ToggleGroupItem
                value="true"
                class="w-full"
                data-testid="shortcut-boolean-default-yes"
              >
                {{ t('filterShortcuts.editor.booleanDefaultYes') }}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="false"
                class="w-full"
                data-testid="shortcut-boolean-default-no"
              >
                {{ t('filterShortcuts.editor.booleanDefaultNo') }}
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
        </section>

        <!-- 卡片 2：滑鼠移入時（快捷選單內容） -->
        <section
          v-if="fieldKind === 'numeric' || (fieldKind === 'option' && officialOptions.length > 0)"
          class="flex flex-col gap-[var(--pxd-space-sm)] rounded-md border border-border bg-card p-[var(--pxd-space-md)]"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-[var(--pxd-space-xs)]">
              <ListFilter class="size-4 shrink-0 text-muted-foreground" />
              <span class="text-[length:var(--pxd-font-secondary)] font-semibold text-foreground">
                {{ t('filterShortcuts.editor.onHoverSection') }}
              </span>
            </div>
            <ToggleGroup
              v-if="fieldKind === 'numeric'"
              type="single"
              variant="outline"
              size="sm"
              :model-value="numericMode"
              @update:model-value="handleNumericModeChange"
            >
              <ToggleGroupItem value="range" data-testid="shortcut-mode-range">
                {{ t('filterShortcuts.editor.modeRange') }}
              </ToggleGroupItem>
              <ToggleGroupItem value="list" data-testid="shortcut-mode-list">
                {{ t('filterShortcuts.editor.modeList') }}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <template v-if="fieldKind === 'numeric'">
            <div v-if="numericMode === 'range'" class="grid grid-cols-3 gap-[var(--pxd-space-sm)]">
              <label class="flex flex-col gap-1">
                <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
                  {{ t('filterShortcuts.editor.from') }}
                </span>
                <Input
                  v-model="rangeFrom"
                  inputmode="decimal"
                  size="sm"
                  class="tabular-nums"
                  data-testid="shortcut-range-from"
                />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
                  {{ t('filterShortcuts.editor.to') }}
                </span>
                <Input
                  v-model="rangeTo"
                  inputmode="decimal"
                  size="sm"
                  class="tabular-nums"
                  data-testid="shortcut-range-to"
                />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
                  {{ t('filterShortcuts.editor.step') }}
                </span>
                <Input
                  v-model="rangeStep"
                  inputmode="decimal"
                  size="sm"
                  class="tabular-nums"
                  data-testid="shortcut-range-step"
                />
              </label>
            </div>

            <div v-else class="flex flex-col gap-1">
              <Input
                v-model="customListText"
                size="sm"
                class="tabular-nums"
                placeholder="1, 5, 10, 20"
                data-testid="shortcut-custom-list"
              />
              <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
                {{ t('filterShortcuts.editor.listHint') }}
              </span>
            </div>

            <div
              v-if="numericPreviewValues && numericPreviewValues.length > 0"
              class="flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/25 p-2.5"
              data-testid="shortcut-values-preview"
            >
              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  v-for="val in numericPreviewValues.slice(0, 16)"
                  :key="val"
                  type="button"
                  class="cursor-pointer rounded-sm border px-2 py-0.5 text-[length:var(--pxd-font-caption)] tabular-nums transition-colors"
                  :class="
                    parsedDefaultMin.ok && parsedDefaultMin.value === val
                      ? 'border-primary bg-primary/15 font-medium text-primary'
                      : 'border-border bg-background text-foreground hover:border-primary/50 hover:bg-accent/50'
                  "
                  :data-testid="`shortcut-preview-chip-${val}`"
                  @click="toggleNumericChipAsDefaultMin(val)"
                >
                  {{ val }}
                </button>
                <span
                  v-if="numericPreviewValues.length > 16"
                  class="text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
                >
                  … {{ numericPreviewValues[numericPreviewValues.length - 1] }}
                </span>
              </div>
              <div
                class="flex items-center justify-between gap-2 text-[length:var(--pxd-font-micro)] text-muted-foreground"
              >
                <span>{{ t('filterShortcuts.editor.onHoverNumericHint') }}</span>
                <span class="shrink-0 tabular-nums">
                  {{
                    t('filterShortcuts.editor.previewValuesCount', {
                      count: String(numericPreviewValues.length),
                    })
                  }}
                </span>
              </div>
            </div>
          </template>

          <template v-else-if="fieldKind === 'option' && officialOptions.length > 0">
            <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
              {{ t('filterShortcuts.editor.onHoverOptionHint') }}
            </span>
            <FilterShortcutOptionList
              v-model="selectedOptions"
              :game-version="gameVersion"
              :field-id="shortcut.field"
              :official-options="officialOptions"
              :default-option="typeof defaultOption === 'string' ? defaultOption : null"
              @update:default-option="defaultOption = $event ?? undefined"
            />
          </template>
        </section>
      </div>
    </ScrollArea>

    <div
      v-if="validationError"
      role="alert"
      class="shrink-0 border-t border-destructive/30 bg-destructive/10 px-[var(--pxd-pane-padding)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-destructive"
      data-testid="shortcut-validation-error"
    >
      {{ validationError }}
    </div>
  </div>
</template>
