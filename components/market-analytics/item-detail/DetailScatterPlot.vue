<script setup lang="ts">
import { computed, shallowRef } from 'vue';

/**
 * 詳細檢視共用的散點圖：純 SVG、單一 y 軸、顏色只用主題變數。每個點至少 9px、外圈一圈背景色，
 * 滑過顯示提示框、點擊選取（跳到表格那一筆）。可另外畫一條折線（當時行情）、一條趨勢線與一條參考線。
 * 點的鍵盤操作由同一頁的表格提供（每個點都對應表格的一列）。
 */
export interface ScatterPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** 點的填色（CSS 顏色）；省略時用主色 */
  readonly color?: string;
  /** 不符合篩選：淡化 */
  readonly faded?: boolean;
  /** 提示框每一行 */
  readonly lines: readonly string[];
}

const props = defineProps<{
  points: readonly ScatterPoint[];
  path?: ReadonlyArray<{ x: number; y: number }>;
  /** 趨勢線（主色虛線） */
  trend?: ReadonlyArray<{ x: number; y: number }>;
  referenceY?: number;
  formatX: (x: number) => string;
  formatY: (y: number) => string;
  /** 自訂 x 軸刻度（例如時間軸）；省略時用一般的整齊刻度與 `formatX` */
  xTicks?: (min: number, max: number) => Array<{ value: number; label: string }>;
  highlighted?: string | null;
  label: string;
  /** y 軸從 0 開始（價格）；溢價等可正可負的量省略 */
  zeroBased?: boolean;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const WIDTH = 720;
const HEIGHT = 240;
const PAD = { top: 12, right: 16, bottom: 26, left: 56 };
const plotWidth = WIDTH - PAD.left - PAD.right;
const plotHeight = HEIGHT - PAD.top - PAD.bottom;

function niceTicks(min: number, max: number, count: number): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) {
    ticks.push(Number(v.toPrecision(12)));
  }
  return ticks;
}

const layout = computed(() => {
  const xs = props.points.map((p) => p.x);
  const ys = [
    ...props.points.map((p) => p.y),
    ...(props.path ?? []).map((p) => p.y),
    ...(props.trend ?? []).map((p) => p.y),
    ...(props.referenceY !== undefined ? [props.referenceY] : []),
  ];
  let xMin = xs.length > 0 ? Math.min(...xs) : 0;
  let xMax = xs.length > 0 ? Math.max(...xs) : 1;
  if (xMin === xMax) {
    xMin -= 1;
    xMax += 1;
  }
  const xPad = (xMax - xMin) * 0.03;
  xMin -= xPad;
  xMax += xPad;
  let yMin = ys.length > 0 ? Math.min(...ys) : 0;
  let yMax = ys.length > 0 ? Math.max(...ys) : 1;
  if (props.zeroBased) yMin = Math.min(0, yMin);
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  }
  const yPad = (yMax - yMin) * 0.06;
  if (!props.zeroBased || yMin < 0) yMin -= yPad;
  yMax += yPad;
  const sx = (x: number) => PAD.left + ((x - xMin) / (xMax - xMin)) * plotWidth;
  const sy = (y: number) => PAD.top + plotHeight - ((y - yMin) / (yMax - yMin)) * plotHeight;
  const yTicks = niceTicks(yMin, yMax, 4).map((v) => ({ v, y: sy(v), label: props.formatY(v) }));
  const xTicks = (
    props.xTicks?.(xMin, xMax) ??
    niceTicks(xMin, xMax, 5).map((value) => ({ value, label: props.formatX(value) }))
  ).map(({ value, label }) => ({ v: value, x: sx(value), label }));
  const path = (props.path ?? []).map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ');
  const trend = (props.trend ?? []).map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ');
  // 淡化的點先畫，符合篩選的點疊在上面
  const dots = [...props.points]
    .sort((a, b) => Number(Boolean(b.faded)) - Number(Boolean(a.faded)))
    .map((p) => ({ point: p, cx: sx(p.x), cy: sy(p.y) }));
  return {
    yTicks,
    xTicks,
    path,
    trend,
    dots,
    refY: props.referenceY !== undefined ? sy(props.referenceY) : undefined,
  };
});

const hovered = shallowRef<{ point: ScatterPoint; cx: number; cy: number } | null>(null);
</script>

<template>
  <div class="relative">
    <svg
      :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
      class="block h-auto w-full"
      role="group"
      :aria-label="label"
      @mouseleave="hovered = null"
    >
      <g class="text-[11px]" fill="var(--muted-foreground)">
        <template v-for="tick in layout.yTicks" :key="`y${tick.v}`">
          <line
            :x1="PAD.left"
            :x2="WIDTH - PAD.right"
            :y1="tick.y"
            :y2="tick.y"
            stroke="var(--border)"
            stroke-width="1"
          />
          <text :x="PAD.left - 6" :y="tick.y" text-anchor="end" dominant-baseline="middle">
            {{ tick.label }}
          </text>
        </template>
        <text
          v-for="tick in layout.xTicks"
          :key="`x${tick.v}`"
          :x="tick.x"
          :y="HEIGHT - 8"
          text-anchor="middle"
        >
          {{ tick.label }}
        </text>
      </g>
      <line
        v-if="layout.refY !== undefined"
        :x1="PAD.left"
        :x2="WIDTH - PAD.right"
        :y1="layout.refY"
        :y2="layout.refY"
        stroke="var(--muted-foreground)"
        stroke-width="1"
        stroke-dasharray="4 4"
        data-ma-detail-reference
      />
      <polyline
        v-if="layout.path"
        :points="layout.path"
        fill="none"
        stroke="var(--muted-foreground)"
        stroke-width="2"
        stroke-linejoin="round"
        data-ma-detail-baseline
      />
      <polyline
        v-if="layout.trend"
        :points="layout.trend"
        fill="none"
        stroke="var(--primary)"
        stroke-width="2"
        stroke-dasharray="6 3"
        data-ma-detail-trend
      />
      <g
        v-for="dot in layout.dots"
        :key="dot.point.id"
        class="cursor-pointer"
        :data-ma-detail-point="dot.point.id"
        @mouseenter="hovered = dot"
        @click="emit('select', dot.point.id)"
      >
        <!-- 比點大的透明命中區，小點也好點 -->
        <circle :cx="dot.cx" :cy="dot.cy" r="10" fill="transparent" />
        <circle
          :cx="dot.cx"
          :cy="dot.cy"
          :r="highlighted === dot.point.id ? 7 : 4.5"
          :fill="
            dot.point.faded ? 'var(--muted-foreground)' : (dot.point.color ?? 'var(--primary)')
          "
          :fill-opacity="dot.point.faded ? 0.25 : 1"
          stroke="var(--background)"
          stroke-width="2"
          class="pointer-events-none"
        />
      </g>
    </svg>
    <div
      v-if="hovered"
      role="tooltip"
      class="pointer-events-none absolute z-(--pxd-z-tooltip) -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-border bg-popover px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-popover-foreground shadow-md"
      :style="{
        left: `${(hovered.cx / WIDTH) * 100}%`,
        top: `calc(${(hovered.cy / HEIGHT) * 100}% - 10px)`,
      }"
    >
      <div
        v-for="(line, index) in hovered.point.lines"
        :key="index"
        :class="index === 0 ? 'font-medium' : 'text-muted-foreground'"
      >
        {{ line }}
      </div>
    </div>
  </div>
</template>
