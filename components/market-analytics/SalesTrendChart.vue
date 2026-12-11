<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { t } from '@/utils/i18n';
import type { TrendBucket, TrendGranularity } from './sales-workspace/sales-projections';
import ChartTooltip from './ChartTooltip.vue';
import { useSaleCurrency } from './currency-context';
import { formatAmount, formatDivine } from './format';

/**
 * 營收長條圖，純 SVG、顏色只用主題變數。有成交的日子至少畫出一小截，低價成交才看得到；
 * 滑過一根長條立刻顯示那天（週）的筆數、換算營收與實際收到的各通貨，點長條篩選表格到那一天（週）。
 */
const { buckets, selected, granularity, showValue } = defineProps<{
  buckets: readonly TrendBucket[];
  selected: string | null;
  granularity: TrendGranularity;
  /** 有換算時長條高度依營收，否則依筆數 */
  showValue: boolean;
}>();
const emit = defineEmits<{ select: [key: string] }>();

const WIDTH = 960;
const HEIGHT = 140;
const PAD_TOP = 12;
const PAD_BOTTOM = 4;
const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
const MIN_BAR_HEIGHT = 3;

const currencyOf = useSaleCurrency();
const measure = (bucket: TrendBucket) => (showValue ? bucket.revenue : bucket.count);

const layout = computed(() => {
  const maxMeasure = Math.max(0, ...buckets.map(measure));
  const slot = buckets.length > 0 ? WIDTH / buckets.length : WIDTH;
  const barWidth = Math.max(2, Math.min(28, slot * 0.6));
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 10));
  const bars = buckets.map((bucket, index) => {
    const scaled = maxMeasure > 0 ? (measure(bucket) / maxMeasure) * plotHeight : 0;
    const height = bucket.count > 0 ? Math.max(MIN_BAR_HEIGHT, scaled) : 0;
    return {
      bucket,
      x: index * slot + (slot - barWidth) / 2,
      y: PAD_TOP + plotHeight - height,
      height,
      cx: index * slot + slot / 2,
      showLabel: index % labelEvery === 0,
      label: bucket.key.slice(5),
    };
  });
  return { bars, slot, barWidth };
});

const labels = computed(() => layout.value.bars.filter((bar) => bar.showLabel));

// 記住滑過的日期而不是長條本身，資料更新時提示框跟著新的長條
const hoveredKey = shallowRef<string | null>(null);
const hovered = computed(
  () => layout.value.bars.find((bar) => bar.bucket.key === hoveredKey.value) ?? null,
);

const tooltipLines = computed(() => {
  const bar = hovered.value;
  if (!bar) return [];
  const { bucket } = bar;
  const title =
    granularity === 'week' ? t('marketAnalytics.trend.weekOf', { date: bucket.key }) : bucket.key;
  if (bucket.count === 0) return [title, t('marketAnalytics.trend.noSales')];
  return [
    title,
    showValue
      ? t('marketAnalytics.trend.summary', {
          count: bucket.count,
          revenue: formatDivine(bucket.revenue),
        })
      : t('marketAnalytics.trend.countOnly', { count: bucket.count }),
    ...bucket.perCurrency.map(
      (entry) => `${formatAmount(entry.amount)} ${currencyOf(entry.currency).name}`,
    ),
    selected === bucket.key
      ? t('marketAnalytics.trend.clearHint')
      : t('marketAnalytics.trend.clickHint'),
  ];
});
const barFill = (key: string) =>
  selected && selected !== key ? 'var(--muted-foreground)' : 'var(--primary)';
const barOpacity = (key: string) => {
  if (selected && selected !== key) return hoveredKey.value === key ? 0.6 : 0.35;
  return hoveredKey.value === key ? 1 : 0.85;
};
</script>

<template>
  <div>
    <!-- 提示框的比例座標以這層為準，所以只包住 SVG，不含下方日期列 -->
    <div class="relative">
      <svg
        data-ma-trend
        :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
        preserveAspectRatio="none"
        class="block h-[140px] w-full"
        role="img"
        :aria-label="t('marketAnalytics.trend.title')"
        @mouseleave="hoveredKey = null"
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
        <g v-for="bar in layout.bars" :key="bar.bucket.key">
          <rect
            :x="bar.cx - layout.slot / 2"
            :y="PAD_TOP"
            :width="layout.slot"
            :height="plotHeight"
            :fill="
              selected === bar.bucket.key
                ? 'var(--accent)'
                : hoveredKey === bar.bucket.key
                  ? 'var(--muted)'
                  : 'transparent'
            "
            :class="bar.bucket.count > 0 ? 'cursor-pointer' : ''"
            :data-ma-trend-bucket="bar.bucket.key"
            @mouseenter="hoveredKey = bar.bucket.key"
            @click="bar.bucket.count > 0 && emit('select', bar.bucket.key)"
          />
          <rect
            :x="bar.x"
            :y="bar.y"
            :width="layout.barWidth"
            :height="bar.height"
            :fill="barFill(bar.bucket.key)"
            :opacity="barOpacity(bar.bucket.key)"
            class="pointer-events-none"
          />
        </g>
      </svg>
      <ChartTooltip
        v-if="hovered"
        :x="hovered.cx / WIDTH"
        :y="Math.min(hovered.y, PAD_TOP + plotHeight - 24) / HEIGHT"
        :lines="tooltipLines"
      />
    </div>
    <!-- 日期標籤放在 SVG 外，避免 preserveAspectRatio="none" 把文字拉寬 -->
    <div
      class="relative h-[18px] text-[length:var(--pxd-font-micro)] text-muted-foreground tabular-nums"
    >
      <span
        v-for="bar in labels"
        :key="bar.bucket.key"
        class="absolute top-0.5 -translate-x-1/2 whitespace-nowrap"
        :style="{ left: `${(bar.cx / WIDTH) * 100}%` }"
      >
        {{ bar.label }}
      </span>
    </div>
  </div>
</template>
