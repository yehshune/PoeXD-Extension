<script setup lang="ts">
import { computed, reactive, useId, watch } from 'vue';
import { Input } from '@/components/ui/input';
import { t, type I18nKey } from '@/utils/i18n';
import { MAX_GEM_LEVEL, MAX_GEM_QUALITY, MAX_GEM_SOCKETS } from '@/utils/pob-entry-search';
import { blurTarget } from '../item-preview/numeric-input';
import { PREVIEW_BOUND_INPUT_CLASS, PREVIEW_CARD_CLASS } from '../item-preview/preview-classes';
import type { ShoppingRow } from './pob-build-view';

/** 寶石條件：等級、品質與插槽數下限（預設為 PoB 的數值，空白為不限） */
const { row, resetKey } = defineProps<{
  row: ShoppingRow;
  /** 換了項目或重新開啟面板時，丟掉輸入到一半的文字 */
  resetKey: string;
}>();

export type GemBoundField = 'gemLevel' | 'gemQuality' | 'gemSockets';
const emit = defineEmits<{ update: [field: GemBoundField, value: number | null] }>();

interface GemField {
  field: GemBoundField;
  /** 測試與樣式用的屬性名稱 */
  attribute: string;
  label: I18nKey;
  max: number;
  current: number | undefined;
  pob: string | number;
}

const fields = computed<GemField[]>(() => [
  {
    field: 'gemLevel',
    attribute: 'data-pob-build-gem-level',
    label: 'pobBuild.gemFilters.level',
    max: MAX_GEM_LEVEL,
    current: row.gemLevelMin,
    pob: row.level ?? 1,
  },
  {
    field: 'gemQuality',
    attribute: 'data-pob-build-gem-quality',
    label: 'pobBuild.gemFilters.quality',
    max: MAX_GEM_QUALITY,
    current: row.gemQualityMin,
    pob: `${row.quality ?? 0}%`,
  },
  // PoE 2 技能寶石的輔助寶石插槽數（PoB 連了幾顆輔助寶石）
  ...(row.gemSockets !== undefined
    ? [
        {
          field: 'gemSockets' as const,
          attribute: 'data-pob-build-gem-sockets',
          label: 'pobBuild.gemFilters.sockets' as const,
          max: MAX_GEM_SOCKETS,
          current: row.gemSocketsMin,
          pob: row.gemSockets,
        },
      ]
    : []),
]);

const idPrefix = useId();
const drafts = reactive<Record<GemBoundField, string>>({
  gemLevel: '',
  gemQuality: '',
  gemSockets: '',
});

const textOf = (value: number | undefined): string => (value === undefined ? '' : String(value));

watch(
  () => [resetKey, row.gemLevelMin, row.gemQualityMin, row.gemSocketsMin] as const,
  ([, level, quality, sockets]) => {
    drafts.gemLevel = textOf(level);
    drafts.gemQuality = textOf(quality);
    drafts.gemSockets = textOf(sockets);
  },
  { immediate: true },
);

/** 輸入時保留中間字串，只在有效整數或清空時即時同步草稿 */
function onInput({ field, max, current }: GemField, payload: string | number): void {
  const text = String(payload);
  drafts[field] = text;
  if (row.searchOverride) return;
  const raw = text.trim();
  if (raw === '') {
    if (current !== undefined) emit('update', field, null);
    return;
  }
  const value = Math.floor(Number(raw));
  const isExact = String(value) === raw && value >= 1 && value <= max;
  if (isExact && value !== current) emit('update', field, value);
}

/** 失焦或確認時驗證並正規化：空白與 0 為不限，超出範圍還原 */
function commit({ field, max, current }: GemField, event: Event): void {
  if (row.searchOverride) return;
  const input = event.target as HTMLInputElement;
  const raw = input.value.trim();
  const value = raw === '' ? 0 : Math.floor(Number(raw));
  const isValid = Number.isFinite(value) && value >= 0 && value <= max;
  const next = isValid ? value || undefined : current;
  drafts[field] = textOf(next);
  // 草稿文字沒變時 Vue 不會重繪，直接清掉輸入框殘留的無效文字
  if (input.value !== drafts[field]) input.value = drafts[field];
  if (next !== current) emit('update', field, next ?? null);
}
</script>

<template>
  <div data-pob-build-gem-filters class="flex flex-col gap-[var(--pxd-space-xs)]">
    <span class="text-[length:var(--pxd-font-section-title)] font-semibold text-foreground">
      {{ t('pobBuild.gemFilters.title') }}
    </span>
    <div
      :class="[
        PREVIEW_CARD_CLASS,
        'grid grid-cols-[auto_1fr_auto] items-center gap-x-[var(--pxd-space-md)] gap-y-[var(--pxd-space-sm)] p-[var(--pxd-space-sm)]',
      ]"
    >
      <template v-for="entry in fields" :key="entry.field">
        <label
          :for="`${idPrefix}-${entry.field}`"
          class="text-[length:var(--pxd-font-secondary)] text-muted-foreground"
          >{{ t(entry.label) }}</label
        >
        <Input
          :id="`${idPrefix}-${entry.field}`"
          size="sm"
          type="number"
          min="0"
          :max="entry.max"
          step="1"
          v-bind="{ [entry.attribute]: '' }"
          :disabled="row.searchOverride"
          :class="PREVIEW_BOUND_INPUT_CLASS"
          :placeholder="t('pobBuild.gemFilters.any')"
          :model-value="drafts[entry.field]"
          @update:model-value="onInput(entry, $event)"
          @change="commit(entry, $event)"
          @blur="commit(entry, $event)"
          @keydown.enter.prevent="blurTarget"
        />
        <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums">
          {{ t('pobBuild.gemFilters.pob', { value: entry.pob }) }}
        </span>
      </template>
    </div>
  </div>
</template>
