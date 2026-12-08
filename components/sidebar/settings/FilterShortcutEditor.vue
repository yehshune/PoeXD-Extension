<script setup lang="ts">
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
  getCatalogGroupLabel,
  getCatalogOptionLabel,
  getFilterShortcutCatalog,
} from '@/utils/filter-shortcut-catalog';
import { resolveShortcutIcon } from '@/utils/filter-shortcut-icons';
import {
  FILTER_SHORTCUT_MAX_RANGE_VALUES,
  FILTER_SHORTCUT_MAX_SHORT_NAME_LENGTH,
  checkShortcutConflict,
  expandNumericRange,
  formatShortcutBadge,
  isFilterShortcutRange,
  type FilterShortcutDefinition,
  type FilterShortcutValues,
} from '@/utils/filter-shortcuts';
import FilterShortcutFieldPicker from './FilterShortcutFieldPicker.vue';
import FilterShortcutIconPicker from './FilterShortcutIconPicker.vue';
import FilterShortcutOptionList from './FilterShortcutOptionList.vue';

const {
  gameVersion,
  existing,
  editingIndex = null,
  initial = null,
} = defineProps<{
  gameVersion: PoeVersion;
  existing: readonly FilterShortcutDefinition[];
  editingIndex?: number | null;
  initial?: FilterShortcutDefinition | null;
}>();

const emit = defineEmits<{
  save: [definition: FilterShortcutDefinition];
  cancel: [];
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

const catalog = computed(() => getFilterShortcutCatalog(gameVersion));

const pickInitialFieldKey = (): string => {
  if (initial) return catalogFieldKey(initial.group, initial.field);
  for (const group of catalog.value.groups) {
    for (const field of group.fields) {
      if (!checkShortcutConflict(existing, { group: group.id, field: field.field })) {
        return catalogFieldKey(group.id, field.field);
      }
    }
  }
  const firstGroup = catalog.value.groups[0];
  const firstField = firstGroup?.fields[0];
  return firstField ? catalogFieldKey(firstGroup.id, firstField.field) : 'misc_filters.ilvl';
};

const initialKey = pickInitialFieldKey();
const initialFieldEntry = catalog.value.byKey.get(initialKey);
const initialNumericPreset =
  !initial && initialFieldEntry?.kind === 'numeric'
    ? (NUMERIC_FIELD_DEFAULTS[initialFieldEntry.field] ?? {
        from: 1,
        to: 20,
        step: 1,
      })
    : null;

const selectedFieldKey = shallowRef(initialKey);
const defaultMinText = shallowRef(
  initial?.defaultMin !== undefined
    ? String(initial.defaultMin)
    : initialNumericPreset?.defaultMin !== undefined
      ? String(initialNumericPreset.defaultMin)
      : '',
);
const defaultMaxText = shallowRef(
  initial?.defaultMax !== undefined
    ? String(initial.defaultMax)
    : initialNumericPreset?.defaultMax !== undefined
      ? String(initialNumericPreset.defaultMax)
      : '',
);
const numericMode = shallowRef<'range' | 'list'>(
  Array.isArray(initial?.values) && typeof initial.values[0] === 'number' ? 'list' : 'range',
);
const rangeFrom = shallowRef(
  isFilterShortcutRange(initial?.values)
    ? String(initial.values.from)
    : String(initialNumericPreset?.from ?? 1),
);
const rangeTo = shallowRef(
  isFilterShortcutRange(initial?.values)
    ? String(initial.values.to)
    : String(initialNumericPreset?.to ?? 20),
);
const rangeStep = shallowRef(
  isFilterShortcutRange(initial?.values)
    ? String(initial.values.step)
    : String(initialNumericPreset?.step ?? 1),
);
const customListText = shallowRef(
  Array.isArray(initial?.values) && typeof initial.values[0] === 'number'
    ? (initial.values as number[]).join(', ')
    : '',
);
const selectedOptions = shallowRef<string[]>(
  Array.isArray(initial?.values) && typeof initial.values[0] === 'string'
    ? [...(initial.values as string[])]
    : [],
);
const shortName = shallowRef(initial?.shortName ?? '');
const icon = shallowRef<string | null | undefined>(initial?.icon);
const iconPickerOpen = shallowRef(false);

const selectedField = computed(() => catalog.value.byKey.get(selectedFieldKey.value) ?? null);
const currentGroup = computed(() => selectedField.value?.group ?? initial?.group ?? 'misc_filters');
const currentFieldId = computed(() => selectedField.value?.field ?? initial?.field ?? 'ilvl');
const currentFieldLabel = computed(() => getCatalogFieldLabel(currentFieldId.value, gameVersion));
const currentGroupLabel = computed(() => getCatalogGroupLabel(currentGroup.value, gameVersion));
const fieldKind = computed(
  () =>
    selectedField.value?.kind ??
    (initial?.defaultMin !== undefined ||
    initial?.defaultMax !== undefined ||
    isFilterShortcutRange(initial?.values)
      ? 'numeric'
      : 'option'),
);
const officialOptions = computed(() => selectedField.value?.options ?? []);

watch(selectedFieldKey, () => {
  if (fieldKind.value === 'option') {
    selectedOptions.value = [...officialOptions.value];
    return;
  }
  if (fieldKind.value === 'numeric' && !initial) {
    const preset = NUMERIC_FIELD_DEFAULTS[currentFieldId.value];
    rangeFrom.value = String(preset?.from ?? 1);
    rangeTo.value = String(preset?.to ?? 20);
    rangeStep.value = String(preset?.step ?? 1);
    defaultMinText.value = preset?.defaultMin !== undefined ? String(preset.defaultMin) : '';
    defaultMaxText.value = preset?.defaultMax !== undefined ? String(preset.defaultMax) : '';
  }
});

if (fieldKind.value === 'option' && selectedOptions.value.length === 0) {
  selectedOptions.value = [...officialOptions.value];
}

const resolvedIcon = computed(() =>
  resolveShortcutIcon(currentFieldId.value, icon.value, gameVersion),
);

const handleNumericModeChange = (next: unknown) => {
  if (next === 'range' || next === 'list') {
    numericMode.value = next;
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

const previewBadge = computed<string>(() => {
  if (fieldKind.value === 'boolean') return t('filterShortcuts.boolean.yes');
  if (fieldKind.value === 'numeric') {
    const dMin = parsedDefaultMin.value.ok ? parsedDefaultMin.value.value : undefined;
    const dMax = parsedDefaultMax.value.ok ? parsedDefaultMax.value.value : undefined;
    if (dMin !== undefined || dMax !== undefined) {
      return formatShortcutBadge({
        kind: 'numeric',
        value: {
          ...(dMin !== undefined ? { min: dMin } : {}),
          ...(dMax !== undefined ? { max: dMax } : {}),
        },
      });
    }
    const sample = numericPreviewValues.value?.[0] ?? parseDecimalInput(rangeFrom.value);
    return formatShortcutBadge({
      kind: 'numeric',
      value: { min: Number.isFinite(sample) ? sample : 1 },
    });
  }
  const firstOpt = selectedOptions.value[0] ?? officialOptions.value[0];
  return firstOpt ? getCatalogOptionLabel(firstOpt, currentFieldId.value, gameVersion) : '';
});

const previewLabel = computed(() => shortName.value.trim() || currentFieldLabel.value);

const validationError = computed<string | null>(() => {
  const conflict = checkShortcutConflict(
    existing,
    { group: currentGroup.value, field: currentFieldId.value },
    editingIndex ?? undefined,
  );
  if (conflict === 'duplicate-field') {
    return t('filterShortcuts.validation.duplicate');
  }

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

const handleSave = () => {
  if (validationError.value) return;

  let values: FilterShortcutValues | undefined;
  let defaultMin: number | undefined;
  let defaultMax: number | undefined;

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
  }

  const trimmedShortName = shortName.value.trim();
  const definition: FilterShortcutDefinition = {
    group: currentGroup.value,
    field: currentFieldId.value,
    ...(defaultMin !== undefined ? { defaultMin } : {}),
    ...(defaultMax !== undefined ? { defaultMax } : {}),
    ...(values !== undefined ? { values } : {}),
    ...(trimmedShortName ? { shortName: trimmedShortName } : {}),
    ...(icon.value !== undefined ? { icon: icon.value } : {}),
  };
  emit('save', definition);
};
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-testid="filter-shortcut-editor">
    <ScrollArea class="min-h-0 flex-1" viewport-class="p-[var(--pxd-space-lg)]">
      <div class="flex flex-col gap-[var(--pxd-space-lg)]">
        <!-- 即時按鈕預覽（PoeXD 內嵌流式展開鍵樣式） -->
        <div
          class="flex items-center justify-between gap-[var(--pxd-space-md)] rounded-md border border-border bg-muted/30 px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
        >
          <span class="text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground">
            {{ t('filterShortcuts.editor.previewLabel') }}
          </span>
          <div class="pxd-fs-preview-wrap" aria-hidden="true">
            <span class="pxd-fs-preview-key">
              <img v-if="resolvedIcon" :src="resolvedIcon.url" alt="" class="pxd-fs-preview-icon" />
              <span v-else class="pxd-fs-preview-label">{{ previewLabel }}</span>
              <span v-if="previewBadge" class="pxd-fs-preview-value">{{ previewBadge }}</span>
            </span>
          </div>
        </div>

        <!-- 篩選項目 -->
        <div class="flex flex-col gap-[var(--pxd-space-xs)]">
          <span class="text-[length:var(--pxd-font-caption)] font-medium text-foreground">
            {{ t('filterShortcuts.editor.fieldLabel') }}
          </span>
          <FilterShortcutFieldPicker
            v-model="selectedFieldKey"
            :game-version="gameVersion"
            :group-label="currentGroupLabel"
            :field-label="currentFieldLabel"
            :field-kind="fieldKind"
            :existing="existing"
            :editing-index="editingIndex"
          />
        </div>

        <!-- 數值型欄位設定 -->
        <div v-if="fieldKind === 'numeric'" class="flex flex-col gap-[var(--pxd-space-md)]">
          <!-- 一鍵預設（選填） -->
          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <span class="text-[length:var(--pxd-font-caption)] font-medium text-foreground">
              {{ t('filterShortcuts.editor.defaultPresetLabel') }}
            </span>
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
          </div>

          <!-- 常用數值 -->
          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <div class="flex items-center justify-between gap-[var(--pxd-space-sm)]">
              <span class="text-[length:var(--pxd-font-caption)] font-medium text-foreground">
                {{ t('filterShortcuts.editor.valuesMode') }}
              </span>
              <ToggleGroup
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
              class="flex flex-wrap items-center gap-1 rounded-md border border-border/70 bg-muted/25 px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
              data-testid="shortcut-values-preview"
            >
              <span
                v-for="val in numericPreviewValues.slice(0, 10)"
                :key="val"
                class="rounded-sm bg-background px-1.5 py-0.5 text-foreground"
              >
                {{ val }}
              </span>
              <span v-if="numericPreviewValues.length > 10">
                … {{ numericPreviewValues[numericPreviewValues.length - 1] }}
              </span>
              <span class="ml-auto shrink-0">
                {{
                  t('filterShortcuts.editor.previewValuesCount', {
                    count: String(numericPreviewValues.length),
                  })
                }}
              </span>
            </div>
          </div>
        </div>

        <!-- 選項型欄位設定 -->
        <FilterShortcutOptionList
          v-else-if="fieldKind === 'option' && officialOptions.length > 0"
          v-model="selectedOptions"
          :game-version="gameVersion"
          :field-id="currentFieldId"
          :official-options="officialOptions"
        />

        <!-- 布林型欄位提示 -->
        <p
          v-else-if="fieldKind === 'boolean'"
          class="m-0 rounded-md border border-border/70 bg-muted/30 px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >
          {{ t('filterShortcuts.editor.booleanHint') }}
        </p>

        <!-- 圖示與按鈕文字 -->
        <div class="flex flex-col gap-[var(--pxd-space-xs)]">
          <span class="text-[length:var(--pxd-font-caption)] font-medium text-foreground">
            {{ t('filterShortcuts.editor.appearanceLabel') }}
          </span>
          <div class="flex items-center gap-[var(--pxd-space-sm)]">
            <FilterShortcutIconPicker
              :open="iconPickerOpen"
              :game-version="gameVersion"
              :field-id="currentFieldId"
              :icon="icon"
              @update:open="iconPickerOpen = $event"
              @select="icon = $event"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="shrink-0"
                data-testid="shortcut-icon-trigger"
              >
                <img
                  v-if="resolvedIcon"
                  :src="resolvedIcon.url"
                  alt=""
                  class="size-4 object-contain"
                />
                <ImageIcon v-else class="text-muted-foreground" />
                <span>{{ t('filterShortcuts.editor.iconButton') }}</span>
              </Button>
            </FilterShortcutIconPicker>

            <Input
              v-model="shortName"
              size="sm"
              class="min-w-0 flex-1"
              :maxlength="FILTER_SHORTCUT_MAX_SHORT_NAME_LENGTH"
              :placeholder="t('filterShortcuts.editor.shortNameLabel')"
              data-testid="shortcut-short-name"
            />
          </div>
          <span class="text-[length:var(--pxd-font-micro)] text-muted-foreground">
            {{ t('filterShortcuts.editor.shortNameHint') }}
          </span>
        </div>
      </div>
    </ScrollArea>

    <div
      v-if="validationError"
      role="alert"
      class="shrink-0 border-t border-destructive/30 bg-destructive/10 px-[var(--pxd-space-lg)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-destructive"
      data-testid="shortcut-validation-error"
    >
      {{ validationError }}
    </div>

    <footer
      class="flex shrink-0 items-center justify-end gap-[var(--pxd-space-sm)] border-t border-border bg-muted/20 px-[var(--pxd-space-lg)] py-[var(--pxd-space-md)]"
    >
      <Button type="button" variant="ghost" size="sm" @click="emit('cancel')">
        {{ t('common.cancel') }}
      </Button>
      <Button
        type="button"
        size="sm"
        :disabled="Boolean(validationError)"
        data-testid="shortcut-save-btn"
        @click="handleSave"
      >
        {{ t('common.save') }}
      </Button>
    </footer>
  </div>
</template>

<style scoped>
/* 預覽區塊模擬實際官方頁面上的 PoeXD 停靠式流式展開鍵 */
.pxd-fs-preview-wrap {
  display: inline-flex;
  align-items: center;
  padding: 4px 8px;
  border-top: 1px solid oklch(0.88 0.012 80 / 0.14);
  border-bottom: 1px solid oklch(0.88 0.012 80 / 0.1);
  background: oklch(0.11 0.005 70 / 0.85);
}

.pxd-fs-preview-key {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px 0 7px;
  border: 1px solid oklch(0.72 0.072 78 / 0.68);
  border-left: 2px solid oklch(0.78 0.09 78);
  border-radius: 0;
  background: oklch(0.24 0.032 76 / 0.92);
  color: oklch(0.96 0.024 84);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  box-sizing: border-box;
}

.pxd-fs-preview-icon {
  width: 20px;
  height: 20px;
  object-fit: contain;
  display: block;
}

.pxd-fs-preview-label {
  max-width: 84px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pxd-fs-preview-value {
  max-width: 84px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
  color: oklch(0.95 0.032 82);
}
</style>
