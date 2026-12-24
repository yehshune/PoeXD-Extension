<script setup lang="ts">
import { computed, nextTick, reactive, watch } from 'vue';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import { resolveFilterOptionLabel } from '@/utils/trade-label-resolver';
import {
  EQUIVALENT_CURRENCY,
  isSameTradePrice,
  normalizeTradePrice,
  tradePriceCurrencies,
  type TradePrice,
} from '@/utils/trade-price-filter';
import { useNestedMenu } from '../stat-domain/useNestedMenu';
import { blurTarget, parseNumericEvent } from './numeric-input';
import { PREVIEW_BOUND_INPUT_CLASS, PREVIEW_COMPACT_SELECT_CLASS } from './preview-classes';

/** 直購價條件：最低、最高與通貨（書籤／歷史、PoB 共用），選項與文字同官方市集 */
const {
  price,
  version = 'poe1',
  disabled = false,
} = defineProps<{
  price?: TradePrice;
  version?: PoeVersion;
  disabled?: boolean;
}>();

const emit = defineEmits<{ update: [price: TradePrice | undefined] }>();

const onMenuOpenChange = useNestedMenu();

type PriceBound = 'min' | 'max';
const BOUNDS: readonly PriceBound[] = ['min', 'max'];

const currency = computed(() => price?.currency ?? EQUIVALENT_CURRENCY);
const currencies = computed(() => tradePriceCurrencies(version, price?.currency));

const textOf = (value: number | undefined): string => (value === undefined ? '' : String(value));

/** 輸入框顯示的文字：由這裡保存，確認時清掉的 0 或無效文字才不會在重繪時又出現 */
const drafts = reactive<Record<PriceBound, string>>({ min: '', max: '' });
watch(
  () => [price?.min, price?.max] as const,
  ([min, max]) => {
    // 輸入中的「5.0」與條件 5 相同，不改寫使用者正在打的文字
    if (Number(drafts.min) !== (min ?? 0)) drafts.min = textOf(min);
    if (Number(drafts.max) !== (max ?? 0)) drafts.max = textOf(max);
  },
  { immediate: true },
);

const boundLabel = (bound: PriceBound): string =>
  t(bound === 'min' ? 'searchPreview.price.min' : 'searchPreview.price.max');

function update(patch: Partial<TradePrice>): void {
  const next = normalizeTradePrice({ ...price, ...patch });
  if (!isSameTradePrice(next, price)) emit('update', next);
}

/** 輸入當下即時套用；0 可能是「0.5」的開頭，等輸入完再判斷 */
function onInput(bound: PriceBound, event: Event): void {
  const { commit, value } = parseNumericEvent(event, true);
  if (commit && (value === null || value > 0)) update({ [bound]: value ?? undefined });
}

/** 輸入完成：0 或負數等於不限，無效文字還原成目前的條件 */
async function onChange(bound: PriceBound, event: Event): Promise<void> {
  const { commit, value } = parseNumericEvent(event, false);
  const next = commit ? (value !== null && value > 0 ? value : undefined) : price?.[bound];
  const input = event.target as HTMLInputElement;
  update({ [bound]: next });
  // 方向鍵會在同一瞬間觸發輸入與確認：先讓輸入框收到打的文字，再換成確認後的，才會真的更新
  await nextTick();
  drafts[bound] = textOf(next);
  // 文字沒變時 Vue 不會重繪，直接清掉輸入框殘留的無效文字
  if (input.value !== drafts[bound]) input.value = drafts[bound];
}
</script>

<template>
  <div
    class="flex min-w-0 flex-wrap items-center gap-[var(--pxd-space-xs)]"
    data-test="preview-price"
  >
    <Input
      v-for="bound in BOUNDS"
      :key="bound"
      size="sm"
      type="number"
      inputmode="decimal"
      step="any"
      min="0"
      :data-price-bound="bound"
      :class="PREVIEW_BOUND_INPUT_CLASS"
      :model-value="drafts[bound]"
      @update:model-value="(text) => (drafts[bound] = String(text))"
      :placeholder="
        t(bound === 'min' ? 'tierDropdown.minPlaceholder' : 'tierDropdown.maxPlaceholder')
      "
      :disabled="disabled"
      :title="boundLabel(bound)"
      :aria-label="boundLabel(bound)"
      @input="onInput(bound, $event)"
      @change="onChange(bound, $event)"
      @keydown.enter.prevent="blurTarget"
    />
    <Select
      :model-value="currency"
      :disabled="disabled"
      @update:open="onMenuOpenChange"
      @update:model-value="(value) => update({ currency: String(value) })"
    >
      <SelectTrigger
        size="sm"
        :class="PREVIEW_COMPACT_SELECT_CLASS"
        data-test="preview-price-currency"
        :title="t('searchPreview.price.currencyTitle')"
        :aria-label="t('searchPreview.price.currencyTitle')"
      >
        <SelectValue>{{ resolveFilterOptionLabel(currency, 'price', version) }}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem v-for="option in currencies" :key="option" :value="option">
          {{ resolveFilterOptionLabel(option, 'price', version) }}
        </SelectItem>
      </SelectContent>
    </Select>
  </div>
</template>
