<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/utils/i18n';
import type { TrendBucket } from './sales-workspace/sales-projections';
import { formatDivine } from './format';

/**
 * 營收（長條）與成交量（折線）的精簡趨勢圖，純 SVG、顏色只用主題變數。
 * 點長條會篩選表格到那一天（週）。
 */
const props = defineProps<{ buckets: readonly TrendBucket[]; selected: string | null }>();
const emit = defineEmits<{ select: [key: string] }>();

const WIDTH = 960;
const HEIGHT = 140;
const PAD_TOP = 12;
const PAD_BOTTOM = 4;
const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;

const layout = computed(() => {
  const list = props.buckets;
  const maxRevenue = Math.max(0, ...list.map((bucket) => bucket.revenue));
  const maxCount = Math.max(0, ...list.map((bucket) => bucket.count));
  const slot = list.length > 0 ? WIDTH / list.length : WIDTH;
  const barWidth = Math.max(2, Math.min(28, slot * 0.6));
  const labelEvery = Math.max(1, Math.ceil(list.length / 10));
  const bars = list.map((bucket, index) => {
    const x = index * slot + (slot - barWidth) / 2;
    const height = maxRevenue > 0 ? (bucket.revenue / maxRevenue) * plotHeight : 0;
    const countY =
      maxCount > 0
        ? PAD_TOP + plotHeight - (bucket.count / maxCount) * plotHeight
        : PAD_TOP + plotHeight;
    return {
      bucket,
      x,
      y: PAD_TOP + plotHeight - height,
      height,
      cx: index * slot + slot / 2,
      countY,
      showLabel: index % labelEvery === 0,
      label: bucket.key.slice(5),
      title: t('marketAnalytics.trend.tooltip', {
        date: bucket.key,
        count: bucket.count,
        revenue: formatDivine(bucket.revenue),
      }),
    };
  });
  const line = bars.map((bar) => `${bar.cx.toFixed(1)},${bar.countY.toFixed(1)}`).join(' ');
  return { bars, line, slot, barWidth };
});
</script>

<template>
  <div class="relative">
    <svg
      data-ma-trend
      :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
      preserveAspectRatio="none"
      class="block h-[140px] w-full"
      role="img"
      :aria-label="t('marketAnalytics.trend.title')"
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
          :fill="selected === bar.bucket.key ? 'var(--accent)' : 'transparent'"
          class="cursor-pointer"
          :data-ma-trend-bucket="bar.bucket.key"
          @click="emit('select', bar.bucket.key)"
        >
          <title>{{ bar.title }}</title>
        </rect>
        <rect
          :x="bar.x"
          :y="bar.y"
          :width="layout.barWidth"
          :height="bar.height"
          :fill="
            selected && selected !== bar.bucket.key ? 'var(--muted-foreground)' : 'var(--primary)'
          "
          :opacity="selected && selected !== bar.bucket.key ? 0.35 : 0.85"
          class="pointer-events-none"
        />
      </g>
      <polyline
        v-if="layout.bars.length > 1"
        :points="layout.line"
        fill="none"
        stroke="var(--foreground)"
        stroke-opacity="0.55"
        stroke-width="1.5"
        vector-effect="non-scaling-stroke"
        class="pointer-events-none"
      />
    </svg>
    <!-- 日期標籤放在 SVG 外，避免 preserveAspectRatio="none" 把文字拉寬 -->
    <div
      class="relative h-[18px] text-[length:var(--pxd-font-micro)] text-muted-foreground tabular-nums"
    >
      <span
        v-for="bar in layout.bars.filter((entry) => entry.showLabel)"
        :key="bar.bucket.key"
        class="absolute top-0.5 -translate-x-1/2 whitespace-nowrap"
        :style="{ left: `${(bar.cx / WIDTH) * 100}%` }"
      >
        {{ bar.label }}
      </span>
    </div>
  </div>
</template>
