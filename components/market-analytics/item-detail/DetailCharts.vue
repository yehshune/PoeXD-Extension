<script setup lang="ts">
import { computed } from 'vue';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { t } from '@/utils/i18n';
import {
  premiumRatio,
  type ItemDetail,
  type ModPremiumSeries,
} from '../sales-workspace/item-detail';
import { formatDateTime, formatDivine, formatDivineValue } from '../format';
import InfoHint from '../InfoHint.vue';
import DetailScatterPlot, { type ScatterPoint } from './DetailScatterPlot.vue';
import {
  formatModValue,
  formatPremium,
  formatShortDate,
  timeTicks,
  formatSignedPercent,
  sequentialColor,
} from './detail-format';

/**
 * 詳細檢視的兩張圖，上下排列：上面是每筆售價與當時行情（點依選定詞綴的數值深淺上色），
 * 下面是選定詞綴的數值與「比當時行情高或低」的關係（虛線是 Theil–Sen 趨勢）。
 * 圖的讀法收在標題旁的說明圖示裡。
 */
const props = defineProps<{
  detail: ItemDetail;
  focusMod: string | null;
  focusSeries: ModPremiumSeries;
  focusValues: ReadonlyMap<string, number>;
  highlighted: string | null;
}>();
const emit = defineEmits<{ focus: [key: string]; jump: [itemId: string] }>();

const focusOptions = computed(() => props.detail.mods.filter((mod) => mod.valued >= 2));
const focused = computed(() => props.detail.mods.find((mod) => mod.key === props.focusMod));
const onFocus = (value: unknown) => {
  if (typeof value === 'string') emit('focus', value);
};

const valueRange = computed(() => {
  const values = [...props.focusValues.values()];
  return values.length > 0
    ? { min: Math.min(...values), max: Math.max(...values) }
    : { min: 0, max: 0 };
});

const pricePoints = computed((): ScatterPoint[] =>
  props.detail.points.flatMap((point) => {
    if (point.value === undefined) return [];
    const modValue = props.focusValues.get(point.itemId);
    const lines = [
      formatDateTime(point.soldAt),
      t('marketAnalytics.detail.chart.priceLine', { value: formatDivine(point.value) }),
      ...(point.baseline !== undefined
        ? [
            t('marketAnalytics.detail.chart.baselineLine', {
              value: formatDivine(point.baseline),
              premium: formatPremium(point.premium),
            }),
          ]
        : []),
      ...(focused.value && modValue !== undefined
        ? [
            t('marketAnalytics.detail.chart.modLine', {
              mod: focused.value.label,
              value: formatModValue(modValue),
            }),
          ]
        : []),
      t('marketAnalytics.detail.chart.clickHint'),
    ];
    const color = sequentialColor(modValue, valueRange.value.min, valueRange.value.max);
    return [
      {
        id: point.itemId,
        x: point.soldAt,
        y: point.value,
        faded: !point.matches,
        lines,
        ...(color ? { color } : {}),
      },
    ];
  }),
);

const baselinePath = computed(() =>
  props.detail.points.flatMap((point) =>
    point.baseline === undefined ? [] : [{ x: point.soldAt, y: point.baseline }],
  ),
);

const premiumPoints = computed((): ScatterPoint[] =>
  props.focusSeries.points.map((point) => ({
    id: point.itemId,
    x: point.x,
    y: premiumRatio(point.y),
    lines: [
      t('marketAnalytics.detail.chart.modLine', {
        mod: focused.value?.label ?? '',
        value: formatModValue(point.x),
      }),
      t('marketAnalytics.detail.chart.premiumLine', { premium: formatPremium(point.y) }),
      t('marketAnalytics.detail.chart.clickHint'),
    ],
  })),
);

/** 趨勢在對數溢價上是直線，換成百分比後畫成曲線 */
const premiumTrend = computed(() => {
  const { fit, points } = props.focusSeries;
  if (!fit || points.length < 2) return undefined;
  const xs = points.map((point) => point.x);
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  if (min === max) return undefined;
  const STEPS = 24;
  return Array.from({ length: STEPS + 1 }, (_, index) => {
    const x = min + ((max - min) * index) / STEPS;
    return { x, y: premiumRatio(fit.intercept + fit.slope * x) };
  });
});

const hasBaseline = computed(() => baselinePath.value.length > 0);
const priceHint = computed(() =>
  hasBaseline.value
    ? t('marketAnalytics.detail.chart.priceCaption')
    : t('marketAnalytics.detail.chart.noBaseline'),
);
</script>

<template>
  <div class="flex flex-col gap-[var(--pxd-space-xl)]" data-ma-detail-charts>
    <section class="flex min-w-0 flex-col gap-[var(--pxd-space-xs)]">
      <header class="flex flex-wrap items-center justify-between gap-[var(--pxd-space-sm)]">
        <h3
          class="m-0 flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] font-semibold"
        >
          {{ t('marketAnalytics.detail.chart.priceTitle') }}
          <InfoHint :text="priceHint" :label="t('marketAnalytics.detail.chart.priceHintLabel')" />
        </h3>
        <span
          class="flex flex-wrap items-center gap-x-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >
          <span v-if="hasBaseline" class="inline-flex items-center gap-[var(--pxd-space-xs)]">
            <span class="inline-block h-[2px] w-4 bg-muted-foreground" aria-hidden="true" />
            {{ t('marketAnalytics.detail.chart.baselineLegend') }}
          </span>
          <span
            v-if="focused && focusValues.size > 0"
            class="inline-flex items-center gap-[var(--pxd-space-xs)]"
            data-ma-detail-color-legend
          >
            {{ formatModValue(valueRange.min) }}
            <span
              class="inline-block h-2 w-12 rounded-sm"
              aria-hidden="true"
              :style="{
                background:
                  'linear-gradient(to right, color-mix(in oklab, var(--primary) 25%, var(--background)), var(--primary))',
              }"
            />
            {{ formatModValue(valueRange.max) }}
          </span>
        </span>
      </header>
      <DetailScatterPlot
        :points="pricePoints"
        :path="baselinePath"
        :format-x="formatShortDate"
        :x-ticks="timeTicks"
        :format-y="formatDivineValue"
        :highlighted="highlighted"
        :label="t('marketAnalytics.detail.chart.priceTitle')"
        zero-based
        @select="emit('jump', $event)"
      />
    </section>

    <section class="flex min-w-0 flex-col gap-[var(--pxd-space-xs)]">
      <header class="flex flex-wrap items-center justify-between gap-[var(--pxd-space-sm)]">
        <h3
          class="m-0 flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] font-semibold"
        >
          {{ t('marketAnalytics.detail.chart.premiumTitle') }}
          <InfoHint
            :text="t('marketAnalytics.detail.chart.premiumCaption')"
            :label="t('marketAnalytics.detail.chart.premiumHintLabel')"
          />
        </h3>
        <Select
          v-if="focusOptions.length > 0"
          :model-value="focusMod ?? undefined"
          @update:model-value="onFocus"
        >
          <SelectTrigger
            size="sm"
            class="w-auto max-w-[320px]"
            data-ma-detail-focus
            :aria-label="t('marketAnalytics.detail.chart.focusLabel')"
          >
            <SelectValue :placeholder="t('marketAnalytics.detail.chart.focusLabel')" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="mod in focusOptions" :key="mod.key" :value="mod.key">
              {{ mod.label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </header>
      <DetailScatterPlot
        v-if="premiumPoints.length > 0"
        :points="premiumPoints"
        :trend="premiumTrend"
        :reference-y="0"
        :format-x="formatModValue"
        :format-y="formatSignedPercent"
        :highlighted="highlighted"
        :label="t('marketAnalytics.detail.chart.premiumTitle')"
        @select="emit('jump', $event)"
      />
      <p
        v-else
        class="m-0 py-[var(--pxd-space-lg)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
      >
        {{ t('marketAnalytics.detail.chart.noPremium') }}
      </p>
    </section>
  </div>
</template>
