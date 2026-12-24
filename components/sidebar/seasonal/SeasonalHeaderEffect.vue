<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';
import { onBeforeUnmount, onMounted, shallowRef, watch, type Component } from 'vue';
import { t, type I18nKey } from '@/utils/i18n';
import {
  findActiveSeasonalEvent,
  findSeasonalGreeting,
  isSeasonalEventNear,
  msUntilNextLocalDay,
  type SeasonalEffectId,
  type SeasonalEvent,
} from '@/utils/seasonal-events';
import { claimDailySeasonalPlayback, toDailyPlaybackId } from '@/utils/seasonal-playback';
import SeasonalGreeting from './SeasonalGreeting.vue';
import SnowHeaderEffect from './SnowHeaderEffect.vue';

const { visible, besidePin } = defineProps<{
  /** 側邊欄是否展開 */
  visible: boolean;
  /** 標題列右側有釘選按鈕，祝賀要放在它左邊 */
  besidePin: boolean;
}>();

/** 特效元件以 `playing` 決定是否播放動畫；沒在播放時只顯示靜態裝飾。`replayLabel` 是點圖示重播的提示 */
const EFFECTS: Record<SeasonalEffectId, { component: Component; replayLabel: I18nKey }> = {
  snow: { component: SnowHeaderEffect, replayLabel: 'sidebar.seasonal.replaySnow' },
};

/** 減少動態效果時不播動畫，圖示也不能點；頁面開著時改系統設定會立即生效 */
const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');

const isPageVisible = () => document.visibilityState === 'visible';

const activeEvent = shallowRef(findActiveSeasonalEvent(new Date()));
const pageVisible = shallowRef(isPageVisible());
const playing = shallowRef(false);
/** 這一場要一起顯示的祝賀；在取得播放權時決定，播放途中跨過午夜也不會變 */
const greeting = shallowRef<I18nKey | null>(null);
/** 本分頁已要求過的場次；隔天或換節日時會不同，一直開著的分頁才能再播 */
let requestedPlaybackId: string | null = null;

// 官方分頁常一開好幾天，切回來時重新確認節日是否已開始或結束
const refreshActiveEvent = () => {
  activeEvent.value = findActiveSeasonalEvent(new Date());
};
const handleVisibilityChange = () => {
  pageVisible.value = isPageVisible();
  refreshActiveEvent();
};

/** 使用者真的看得到側邊欄時才取用今天的播放權，在背景開啟的分頁不會白白用掉 */
async function requestPlayback() {
  const event = activeEvent.value;
  if (!event) return;
  const now = new Date();
  const playbackId = toDailyPlaybackId(event, now);
  if (playbackId === requestedPlaybackId) return;
  if (prefersReducedMotion.value) return;
  requestedPlaybackId = playbackId;
  const claimed = await claimDailySeasonalPlayback(event, now);
  if (claimed && visible) play(event, now);
}

function play(event: SeasonalEvent, now: Date) {
  greeting.value = findSeasonalGreeting(event, now);
  playing.value = true;
}

/** 使用者點圖示重播：不受一天一場限制，也不佔用當天的場次；播放中再點不會打斷 */
function replay() {
  refreshActiveEvent();
  if (activeEvent.value && !playing.value) play(activeEvent.value, new Date());
}

let midnightTimer: ReturnType<typeof setTimeout> | undefined;
/**
 * 側邊欄開著、分頁在前景時跨過午夜（例如跨年），換日後也要能播當天那一場。
 * 收合或切到背景時不排：展開與切回前景本來就會重新要求。
 */
function armMidnightRecheck(armed: boolean) {
  clearTimeout(midnightTimer);
  const now = new Date();
  // 今天與明天都沒有節日時不必排，節日結束後就不再每天喚醒
  if (!armed || !isSeasonalEventNear(now)) return;
  midnightTimer = setTimeout(() => {
    refreshActiveEvent();
    void requestPlayback();
    armMidnightRecheck(true);
  }, msUntilNextLocalDay(now));
}

watch(
  [() => visible, pageVisible],
  () => {
    if (!visible) playing.value = false;
    else if (pageVisible.value) void requestPlayback();
    armMidnightRecheck(visible && pageVisible.value);
  },
  { immediate: true },
);

watch(prefersReducedMotion, (reduced) => {
  if (reduced) playing.value = false;
});

onMounted(() => document.addEventListener('visibilitychange', handleVisibilityChange));
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  armMidnightRecheck(false);
});
</script>

<template>
  <template v-if="activeEvent">
    <component
      :is="EFFECTS[activeEvent.effect].component"
      :key="activeEvent.id"
      :playing="playing"
      @finished="playing = false"
    />
    <!-- 蓋在標題列圖示上的透明按鈕：只有節日期間圖示才能點 -->
    <button
      v-if="!prefersReducedMotion"
      type="button"
      class="seasonal-replay absolute top-1/2 z-(--pxd-z-raised) -translate-y-1/2 cursor-pointer rounded-full border-0 bg-transparent p-0 outline-none transition-colors duration-150 hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-ring"
      :title="t(EFFECTS[activeEvent.effect].replayLabel)"
      :aria-label="t(EFFECTS[activeEvent.effect].replayLabel)"
      data-seasonal-replay
      @click="replay"
    ></button>
  </template>
  <SeasonalGreeting v-if="greeting" :show="playing" :text="t(greeting)" :beside-pin="besidePin" />
</template>

<style scoped>
.seasonal-replay {
  left: var(--pxd-pane-padding);
  width: var(--pxd-brand-icon-expanded-size);
  height: var(--pxd-brand-icon-expanded-size);
}
</style>
