<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { t } from '@/utils/i18n';
import type { PriceSeries } from '../price-watch-workspace/projections';
import ChartTooltip from '../ChartTooltip.vue';
import { useSaleCurrency } from '../currency-context';
import { formatAmount, formatDateTime } from '../format';

/**
 * 一個查詢（一種通貨）的價格走勢，純 SVG、顏色只用主題變數：
 * 中位數實線、P25 虛線、可選的最低價細線，底下以淡色長條疊上刊登數（右側另一個刻度）。
 * 橫軸依取樣時間；滑過時顯示最接近的取樣。
 */
const { series, showMin } = defineProps<{
  series: PriceSeries;
  showMin: boolean;
}>();

const WIDTH = 960;
const HEIGHT = 180;
const PAD_X = 8;
const PAD_TOP = 14;
const PAD_BOTTOM = 6;
const plotWidth = WIDTH - PAD_X * 2;
const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;

const currencyOf = useSaleCurrency();
const title = computed(() =>
  series.key === 'as-is'
    ? t('marketAnalytics.priceWatch.chart.asIs') +
      (series.currency ? ` · ${currencyOf(series.currency).name}` : '')
    : currencyOf(series.key).name,
);

const layout = computed(() => {
  const points = series.points;
  const first = points[0]?.sampledAt ?? 0;
  const last = points.at(-1)?.sampledAt ?? first;
  const span = Math.max(1, last - first);
  const priced = points.flatMap((point) =>
    [point.median, point.p25, showMin ? point.min : null].filter(
      (value): value is number => value !== null,
    ),
  );
  const maxPrice = Math.max(0, ...priced) * 1.08 || 1;
  const maxTotal = Math.max(0, ...points.map((point) => point.total)) || 1;
  const xOf = (at: number) =>
    points.length === 1 ? PAD_X + plotWidth / 2 : PAD_X + ((at - first) / span) * plotWidth;
  const yOf = (value: number) => PAD_TOP + plotHeight - (value / maxPrice) * plotHeight;
  const barWidth = Math.max(2, Math.min(18, (plotWidth / Math.max(1, points.length)) * 0.6));

  // 沒有刊登（統計為 null）的取樣讓線條斷開，不連到下一個點
  const path = (pick: (index: number) => number | null) => {
    let d = '';
    let pen = false;
    points.forEach((point, index) => {
      const value = pick(index);
      if (value === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${xOf(point.sampledAt).toFixed(1)},${yOf(value).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  return {
    maxPrice,
    maxTotal,
    bars: points.map((point) => {
      const height = (point.total / maxTotal) * plotHeight * 0.45;
      return {
        point,
        cx: xOf(point.sampledAt),
        x: xOf(point.sampledAt) - barWidth / 2,
        y: PAD_TOP + plotHeight - height,
        width: barWidth,
        height,
        priceY: point.median === null ? PAD_TOP + plotHeight : yOf(point.median),
      };
    }),
    median: path((index) => points[index].median),
    p25: path((index) => points[index].p25),
    min: showMin ? path((index) => points[index].min) : '',
  };
});

const hoveredAt = shallowRef<number | null>(null);
const hovered = computed(
  () => layout.value.bars.find((bar) => bar.point.sampledAt === hoveredAt.value) ?? null,
);
const onMove = (event: MouseEvent) => {
  const svg = event.currentTarget as SVGSVGElement;
  const rect = svg.getBoundingClientRect();
  if (rect.width === 0) return;
  const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
  let best: (typeof layout.value.bars)[number] | null = null;
  for (const bar of layout.value.bars) {
    if (!best || Math.abs(bar.cx - x) < Math.abs(best.cx - x)) best = bar;
  }
  hoveredAt.value = best?.point.sampledAt ?? null;
};

const priceText = (value: number | null) => (value === null ? '—' : formatAmount(value));
const tooltipLines = computed(() => {
  const bar = hovered.value;
  if (!bar) return [];
  const { point } = bar;
  const lines = [
    formatDateTime(point.sampledAt),
    t('marketAnalytics.priceWatch.chart.supply', {
      total: point.total,
      count: point.sampleCount,
    }),
  ];
  if (point.sampleCount === 0) return [...lines, t('marketAnalytics.priceWatch.chart.noListings')];
  const unit = point.currency ? ` ${currencyOf(point.currency).name}` : '';
  const entry = (key: 'median' | 'p25' | 'min', value: number | null) =>
    t('marketAnalytics.priceWatch.chart.price', {
      label: t(`marketAnalytics.priceWatch.chart.${key}`),
      value: `${priceText(value)}${unit}`,
    });
  return [
    ...lines,
    entry('median', point.median),
    entry('p25', point.p25),
    ...(showMin ? [entry('min', point.min)] : []),
  ];
});
</script>

<template>
  <figure class="m-0" data-ma-pw-chart :data-ma-pw-series="series.key">
    <figcaption
      class="flex flex-wrap items-baseline justify-between gap-[var(--pxd-space-sm)] pb-[var(--pxd-space-xs)]"
    >
      <span class="font-medium">
        {{ title }}
        <span
          v-if="!series.active"
          class="ml-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] font-normal text-muted-foreground"
          >· {{ t('marketAnalytics.priceWatch.chart.inactive') }}</span
        >
      </span>
      <span
        v-if="series.points.length > 0"
        class="flex gap-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
      >
        <span>
          <span class="inline-block h-[2px] w-3 bg-primary align-middle" />
          {{ t('marketAnalytics.priceWatch.chart.median') }}
        </span>
        <span>
          <span class="inline-block w-3 border-t-2 border-dashed border-primary align-middle" />
          {{ t('marketAnalytics.priceWatch.chart.p25') }}
        </span>
        <span v-if="showMin">
          <span class="inline-block h-px w-3 bg-foreground align-middle" />
          {{ t('marketAnalytics.priceWatch.chart.min') }}
        </span>
        <span>
          <span class="inline-block size-2 bg-muted-foreground/40 align-middle" />
          {{ t('marketAnalytics.priceWatch.chart.total') }}
        </span>
      </span>
    </figcaption>
    <p
      v-if="series.points.length === 0"
      class="m-0 py-[var(--pxd-space-md)] text-muted-foreground"
      data-ma-pw-chart-empty
    >
      {{ t('marketAnalytics.priceWatch.chart.empty') }}
    </p>
    <div v-else class="relative">
      <div
        class="flex justify-between text-[length:var(--pxd-font-micro)] text-muted-foreground"
        aria-hidden="true"
      >
        <span>{{ formatAmount(layout.maxPrice) }}</span>
        <span>{{ layout.maxTotal }}</span>
      </div>
      <div class="relative">
        <svg
          :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
          preserveAspectRatio="none"
          class="block h-[180px] w-full"
          role="img"
          :aria-label="title"
          @mousemove="onMove"
          @mouseleave="hoveredAt = null"
        >
          <line
            :x1="0"
            :x2="WIDTH"
            :y1="PAD_TOP + plotHeight"
            :y2="PAD_TOP + plotHeight"
            stroke="var(--border)"
            stroke-width="1"
            vector-effect="non-scaling-stroke"
          />
          <rect
            v-for="bar in layout.bars"
            :key="bar.point.sampledAt"
            :x="bar.x"
            :y="bar.y"
            :width="bar.width"
            :height="bar.height"
            fill="var(--muted-foreground)"
            :opacity="hoveredAt === bar.point.sampledAt ? 0.45 : 0.22"
          />
          <path
            v-if="layout.min"
            :d="layout.min"
            fill="none"
            stroke="var(--foreground)"
            stroke-width="1"
            opacity="0.7"
            vector-effect="non-scaling-stroke"
          />
          <path
            :d="layout.p25"
            fill="none"
            stroke="var(--primary)"
            stroke-width="1.5"
            stroke-dasharray="5 4"
            vector-effect="non-scaling-stroke"
          />
          <path
            :d="layout.median"
            fill="none"
            stroke="var(--primary)"
            stroke-width="2"
            vector-effect="non-scaling-stroke"
          />
          <line
            v-if="hovered"
            :x1="hovered.cx"
            :x2="hovered.cx"
            :y1="PAD_TOP"
            :y2="PAD_TOP + plotHeight"
            stroke="var(--border)"
            stroke-width="1"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <ChartTooltip
          v-if="hovered"
          :x="hovered.cx / WIDTH"
          :y="hovered.priceY / HEIGHT"
          :lines="tooltipLines"
        />
      </div>
      <div
        class="flex justify-between pt-[var(--pxd-space-xs)] text-[length:var(--pxd-font-micro)] text-muted-foreground"
        aria-hidden="true"
      >
        <span>{{ formatDateTime(series.points[0].sampledAt) }}</span>
        <span v-if="series.points.length > 1">{{
          formatDateTime(series.points.at(-1)!.sampledAt)
        }}</span>
      </div>
    </div>
  </figure>
</template>
