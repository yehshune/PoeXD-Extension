<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, watch, type Component } from 'vue';
import { t, type I18nKey } from '@/utils/i18n';
import {
  findActiveSeasonalEvent,
  findSeasonalGreeting,
  isSeasonalEventNear,
  msUntilNextLocalDay,
  type SeasonalEffectId,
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

/** 特效元件以 `playing` 決定是否播放動畫；沒在播放時只顯示靜態裝飾 */
const EFFECT_COMPONENTS: Record<SeasonalEffectId, Component> = {
  snow: SnowHeaderEffect,
};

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
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  requestedPlaybackId = playbackId;
  const claimed = await claimDailySeasonalPlayback(event, now);
  greeting.value = findSeasonalGreeting(event, now);
  playing.value = claimed && visible;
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

onMounted(() => document.addEventListener('visibilitychange', handleVisibilityChange));
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  armMidnightRecheck(false);
});
</script>

<template>
  <component
    :is="EFFECT_COMPONENTS[activeEvent.effect]"
    v-if="activeEvent"
    :key="activeEvent.id"
    :playing="playing"
    @finished="playing = false"
  />
  <SeasonalGreeting v-if="greeting" :show="playing" :text="t(greeting)" :beside-pin="besidePin" />
</template>
