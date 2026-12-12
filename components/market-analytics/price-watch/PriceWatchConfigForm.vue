<script setup lang="ts">
import { computed } from 'vue';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { t } from '@/utils/i18n';
import {
  DEFAULT_PRICE_WATCH_CURRENCIES,
  hasPriceFixerWarning,
  PRICE_WATCH_CURRENCIES,
  PRICE_WATCH_FETCH_COUNTS,
  PRICE_WATCH_INTERVALS,
  type PriceWatch,
  type PriceWatchConfig,
} from '@/utils/market-analytics/price-watch';
import { priceWatchRequestCount } from '@/utils/market-analytics/price-watch-coordinator';
import { useSaleCurrency } from '../currency-context';

/**
 * 一個追蹤的取樣設定：即時購買、查詢通貨（或沿用原本價格條件）、每次抓取筆數與間隔。
 * 只發出修改，凍結的搜尋不在這裡。
 */
const { watch } = defineProps<{ watch: PriceWatch }>();
const emit = defineEmits<{ update: [config: Partial<PriceWatchConfig>] }>();

const ROW = 'flex flex-wrap items-center gap-[var(--pxd-space-md)]';
const LABEL = 'min-w-[96px] text-muted-foreground';

const currencyOf = useSaleCurrency();
const asIs = computed(() => watch.currencyModes === 'as-is');
const selectedCurrencies = computed(() =>
  watch.currencyModes === 'as-is' ? [] : [...watch.currencyModes],
);
/** 這個版本可勾的通貨，加上這個追蹤已經在用、但不在清單上的通貨 */
const currencyChoices = computed(() => {
  const choices = [...PRICE_WATCH_CURRENCIES[watch.gameVersion]];
  for (const code of selectedCurrencies.value) if (!choices.includes(code)) choices.push(code);
  return choices;
});
const requestCount = computed(() => priceWatchRequestCount(watch));

const intervalLabel = (minutes: number) =>
  minutes < 60
    ? t('marketAnalytics.priceWatch.config.minutes', { minutes })
    : t('marketAnalytics.priceWatch.config.hours', { hours: minutes / 60 });

const onInstantBuyout = (value: boolean) =>
  emit('update', { statusMode: value ? 'securable' : 'online' });
const onAsIs = (value: boolean) =>
  emit('update', {
    currencyModes: value ? 'as-is' : DEFAULT_PRICE_WATCH_CURRENCIES[watch.gameVersion],
  });
const onCurrencies = (value: unknown) => {
  // 至少留一種通貨；全部取消時保持原狀
  if (!Array.isArray(value) || value.length === 0) return;
  const codes = currencyChoices.value.filter((code) => value.includes(code));
  emit('update', { currencyModes: codes });
};
const onFetchCount = (value: unknown) => {
  const count = PRICE_WATCH_FETCH_COUNTS.find((entry) => String(entry) === value);
  if (count) emit('update', { fetchCount: count });
};
const onInterval = (value: unknown) => {
  const minutes = PRICE_WATCH_INTERVALS.find((entry) => String(entry) === value);
  if (minutes) emit('update', { intervalMinutes: minutes });
};
</script>

<template>
  <section class="flex flex-col gap-[var(--pxd-space-sm)]" data-ma-pw-config>
    <h3 class="m-0 text-[length:var(--pxd-font-section-title)] font-semibold">
      {{ t('marketAnalytics.priceWatch.config.title') }}
    </h3>
    <div :class="ROW">
      <span :class="LABEL">{{ t('marketAnalytics.priceWatch.config.instantBuyout') }}</span>
      <Switch
        :model-value="watch.statusMode === 'securable'"
        :aria-label="t('marketAnalytics.priceWatch.config.instantBuyout')"
        data-ma-pw-instant
        @update:model-value="onInstantBuyout"
      />
    </div>
    <p
      v-if="hasPriceFixerWarning(watch)"
      class="m-0 text-[length:var(--pxd-font-caption)] text-status-warning"
      role="note"
      data-ma-pw-fixer-warning
    >
      {{ t('marketAnalytics.priceWatch.config.priceFixerWarning') }}
    </p>
    <div :class="ROW">
      <span :class="LABEL">{{ t('marketAnalytics.priceWatch.config.currencies') }}</span>
      <ToggleGroup
        v-if="!asIs"
        :model-value="selectedCurrencies"
        type="multiple"
        variant="outline"
        size="sm"
        data-ma-pw-currencies
        @update:model-value="onCurrencies"
      >
        <ToggleGroupItem
          v-for="code in currencyChoices"
          :key="code"
          :value="code"
          class="data-[state=on]:font-semibold"
        >
          {{ currencyOf(code).name }}
        </ToggleGroupItem>
      </ToggleGroup>
      <label class="inline-flex items-center gap-[var(--pxd-space-xs)]">
        <Switch :model-value="asIs" data-ma-pw-as-is @update:model-value="onAsIs" />
        <span>{{ t('marketAnalytics.priceWatch.config.asIs') }}</span>
      </label>
    </div>
    <div :class="ROW">
      <span :class="LABEL">{{ t('marketAnalytics.priceWatch.config.fetchCount') }}</span>
      <ToggleGroup
        :model-value="String(watch.fetchCount)"
        type="single"
        variant="outline"
        size="sm"
        data-ma-pw-fetch
        @update:model-value="onFetchCount"
      >
        <ToggleGroupItem
          v-for="count in PRICE_WATCH_FETCH_COUNTS"
          :key="count"
          :value="String(count)"
          class="data-[state=on]:font-semibold"
        >
          {{ t('marketAnalytics.priceWatch.config.listings', { count }) }}
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
    <div :class="ROW">
      <span :class="LABEL">{{ t('marketAnalytics.priceWatch.config.interval') }}</span>
      <ToggleGroup
        :model-value="String(watch.intervalMinutes)"
        type="single"
        variant="outline"
        size="sm"
        data-ma-pw-interval
        @update:model-value="onInterval"
      >
        <ToggleGroupItem
          v-for="minutes in PRICE_WATCH_INTERVALS"
          :key="minutes"
          :value="String(minutes)"
          class="data-[state=on]:font-semibold"
        >
          {{ intervalLabel(minutes) }}
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
    <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
      {{ t('marketAnalytics.priceWatch.config.requests', { count: requestCount }) }}
    </p>
  </section>
</template>
