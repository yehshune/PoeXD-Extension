<script setup lang="ts">
import { computed } from 'vue';
import { Plus } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import { resolveFilterOptionLabel } from '@/utils/trade-label-resolver';
import {
  PRICE_FIELD,
  PRICE_SECTION,
  tradePriceFilterValue,
  tradePriceOfFilterValue,
} from '@/utils/trade-price-filter';
import { extractFilterOptionValue } from '@/utils/trade-stat-dictionary';
import type { ExtractedFilterItem } from '@/utils/trade-url-codec';
import { PREVIEW_COMPACT_SELECT_CLASS } from '../item-preview/preview-classes';
import PriceRangeField from '../item-preview/PriceRangeField.vue';
import { useNestedMenu } from '../stat-domain/useNestedMenu';
import { categoryOptionGroups } from './category-options';

/** 搜尋條件面板頂部可以直接改的兩項篩選：物品類別與直購價（沒設定時也能加上） */
const {
  filters,
  hasItem = false,
  version = 'poe1',
  canOverlay = false,
  overlayBusy = false,
} = defineProps<{
  filters: readonly ExtractedFilterItem[];
  /** 搜尋已指定名稱或基底：類別由基底決定，沒設定過就不提供 */
  hasItem?: boolean;
  version?: PoeVersion;
  canOverlay?: boolean;
  overlayBusy?: boolean;
}>();

const emit = defineEmits<{
  'set-field': [section: string, field: string, value: Record<string, unknown> | null];
  overlay: [section: string, field: string];
}>();

const CATEGORY_SECTION = 'type_filters';
const CATEGORY_FIELD = 'category';
/** 選單的「不限」：官方以沒有這個條件表示 */
const CATEGORY_ANY = 'any';

const onMenuOpenChange = useNestedMenu();

const valueOf = (section: string, field: string): unknown =>
  filters.find((item) => item.sectionKey === section && item.fieldKey === field)?.value;

const category = computed(() => {
  const value = valueOf(CATEGORY_SECTION, CATEGORY_FIELD);
  const option =
    typeof value === 'object' && value !== null
      ? extractFilterOptionValue((value as { option?: unknown }).option)?.value
      : value;
  return typeof option === 'string' ? option : undefined;
});
const showCategory = computed(() => !hasItem || category.value !== undefined);
const categoryGroups = computed(() => categoryOptionGroups(version, category.value));
const price = computed(() => tradePriceOfFilterValue(valueOf(PRICE_SECTION, PRICE_FIELD)));

const categoryLabel = (id: string): string => resolveFilterOptionLabel(id, 'category', version);

function selectCategory(value: unknown): void {
  const next = String(value);
  if (next === (category.value ?? CATEGORY_ANY)) return;
  emit(
    'set-field',
    CATEGORY_SECTION,
    CATEGORY_FIELD,
    next === CATEGORY_ANY ? null : { option: next },
  );
}

const ROW_CLASS =
  'preview-section flex items-center justify-between gap-[var(--pxd-space-md)] border-t border-border/30 pt-[var(--pxd-space-xs)]';
</script>

<template>
  <div v-if="showCategory" :class="ROW_CLASS" data-test="preview-category-row">
    <div class="flex min-w-0 flex-1 items-center gap-[var(--pxd-space-sm)]">
      <span class="min-w-[5em] shrink-0 text-muted-foreground">{{
        t('searchPreview.label.category')
      }}</span>
      <Select
        :model-value="category ?? CATEGORY_ANY"
        @update:open="onMenuOpenChange"
        @update:model-value="selectCategory"
      >
        <SelectTrigger
          size="sm"
          :class="PREVIEW_COMPACT_SELECT_CLASS"
          data-test="preview-category-select"
        >
          <SelectValue>{{
            category ? categoryLabel(category) : t('searchPreview.categoryAny')
          }}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem :value="CATEGORY_ANY">{{ t('searchPreview.categoryAny') }}</SelectItem>
          <SelectGroup v-for="group in categoryGroups" :key="group.key">
            <SelectSeparator />
            <SelectItem v-for="id in group.ids" :key="id" :value="id">
              {{ categoryLabel(id) }}
            </SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
    <Button
      v-if="canOverlay && category"
      variant="ghost"
      size="icon-sm"
      class="preview-overlay-icon shrink-0"
      data-test="preview-overlay-category"
      :title="t('searchPreview.action.overlayCategoryTitle')"
      :aria-label="t('searchPreview.action.overlayCategoryTitle')"
      :disabled="overlayBusy"
      @click="emit('overlay', CATEGORY_SECTION, CATEGORY_FIELD)"
    >
      <Plus aria-hidden="true" />
    </Button>
  </div>
  <div :class="ROW_CLASS" data-test="preview-price-row">
    <div class="flex min-w-0 flex-1 items-center gap-[var(--pxd-space-sm)]">
      <span class="min-w-[5em] shrink-0 text-muted-foreground">{{
        t('searchPreview.label.price')
      }}</span>
      <PriceRangeField
        :price="price"
        :version="version"
        @update="
          (next) => emit('set-field', PRICE_SECTION, PRICE_FIELD, tradePriceFilterValue(next))
        "
      />
    </div>
    <Button
      v-if="canOverlay && price"
      variant="ghost"
      size="icon-sm"
      class="preview-overlay-icon shrink-0"
      data-test="preview-overlay-price"
      :title="t('searchPreview.action.overlayPriceTitle')"
      :aria-label="t('searchPreview.action.overlayPriceTitle')"
      :disabled="overlayBusy"
      @click="emit('overlay', PRICE_SECTION, PRICE_FIELD)"
    >
      <Plus aria-hidden="true" />
    </Button>
  </div>
</template>
