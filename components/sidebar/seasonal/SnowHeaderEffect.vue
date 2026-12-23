<script setup lang="ts">
import { onBeforeUnmount, watch, type CSSProperties } from 'vue';

const { playing } = defineProps<{ playing: boolean }>();
const emit = defineEmits<{ finished: [] }>();

const FLAKE_COUNT = 12;
const SNOWFALL_SECONDS = 10;

const randomBetween = (min: number, max: number) => min + Math.random() * (max - min);

/** 每片雪各自循環，並在下雪結束前播完整數次，不會停在半空中 */
function createFlakeStyle(index: number): CSSProperties {
  const size = `${randomBetween(2, 4.2).toFixed(1)}px`;
  const duration = randomBetween(2.6, 4.4);
  const delay = randomBetween(0, 2.6);
  return {
    left: `${(((index + randomBetween(0.1, 0.9)) / FLAKE_COUNT) * 100).toFixed(1)}%`,
    width: size,
    height: size,
    animationDuration: `${duration.toFixed(2)}s`,
    animationDelay: `${delay.toFixed(2)}s`,
    animationIterationCount: Math.floor((SNOWFALL_SECONDS - delay) / duration),
    '--snow-drift': `${randomBetween(-14, 14).toFixed(0)}px`,
    '--snow-opacity': randomBetween(0.6, 1).toFixed(2),
  };
}

const flakeStyles = Array.from({ length: FLAKE_COUNT }, (_, index) => createFlakeStyle(index));

let finishTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  () => playing,
  (isPlaying) => {
    clearTimeout(finishTimer);
    if (isPlaying) finishTimer = setTimeout(() => emit('finished'), SNOWFALL_SECONDS * 1000);
  },
  { immediate: true },
);

onBeforeUnmount(() => clearTimeout(finishTimer));
</script>

<template>
  <!-- 飄雪與底部積雪在標題文字後方（標題列需有 isolate），雪停後移除；只有圖示積雪會留下 -->
  <div
    class="snow-effect pointer-events-none absolute inset-0"
    data-seasonal-effect="snow"
    aria-hidden="true"
  >
    <div v-if="playing" class="absolute inset-0 -z-1 overflow-hidden">
      <span
        v-for="(style, index) in flakeStyles"
        :key="index"
        class="snow-flake"
        :style="style"
        data-snowflake
      ></span>
      <svg class="snow-bank" data-snow-bank viewBox="0 0 400 9" preserveAspectRatio="none">
        <path
          class="snow-shape"
          d="M0 9V4C22 1 40 3 62 5S104 6 128 3S176 1 202 4S248 7 274 4S318 0 344 3S384 5 400 2V9Z"
        />
      </svg>
    </div>
    <!-- 座標與 ToolboxIcon 的 viewBox 相同，蓋在齒輪頂端 -->
    <svg class="snow-cap" viewBox="0 0 512 512">
      <path
        class="snow-shape"
        d="M70 150C62 118 104 66 142 44C160 32 176 44 192 24C222 4 292 4 320 24C336 44 354 32 372 44C410 66 452 118 444 150C436 174 412 168 400 146C388 122 366 118 352 132C336 152 316 146 306 122C294 98 266 96 252 114C238 136 214 134 204 114C192 98 168 106 158 128C146 154 128 142 116 146C102 172 78 176 70 150Z"
      />
    </svg>
  </div>
</template>

<style scoped>
.snow-effect {
  --snow-flake: #ffffff;
  --snow-edge: transparent;
}

/* 白雪在淺底上看不見：雪花改淡藍，積雪加描邊 */
:host([data-poexd-color-scheme='light']) .snow-effect {
  --snow-flake: #7fa5cc;
  --snow-edge: #7f9fc0;
}

.snow-flake {
  position: absolute;
  top: 0;
  border-radius: 50%;
  background: var(--snow-flake);
  opacity: 0;
  animation: snow-fall linear backwards;
}

.snow-shape {
  fill: #ffffff;
  stroke: var(--snow-edge);
  vector-effect: non-scaling-stroke;
}

.snow-bank {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 5px;
  overflow: visible;
  opacity: 0;
  transform-origin: bottom;
  animation: snow-pile-and-melt 10s ease-in-out;
}

.snow-cap {
  position: absolute;
  top: 50%;
  left: var(--pxd-pane-padding);
  width: var(--pxd-brand-icon-expanded-size);
  height: var(--pxd-brand-icon-expanded-size);
  overflow: visible;
  transform: translateY(-50%);
}

/* 只動 transform 與 opacity，不觸發排版與重繪 */
@keyframes snow-fall {
  0% {
    transform: translate3d(0, -6px, 0);
    opacity: 0;
  }
  12%,
  80% {
    opacity: var(--snow-opacity);
  }
  100% {
    transform: translate3d(var(--snow-drift), calc(var(--pxd-sidebar-header-height) - 4px), 0);
    opacity: 0;
  }
}

@keyframes snow-pile-and-melt {
  0%,
  10% {
    transform: scaleY(0);
    opacity: 0.4;
  }
  65%,
  75% {
    transform: scaleY(1);
    opacity: 0.4;
  }
  100% {
    transform: scaleY(0.3);
    opacity: 0;
  }
}
</style>
