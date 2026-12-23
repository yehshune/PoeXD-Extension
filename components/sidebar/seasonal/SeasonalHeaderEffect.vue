<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, watch, type Component } from 'vue';
import { findActiveSeasonalEvent, type SeasonalEffectId } from '@/utils/seasonal-events';
import { claimDailySeasonalPlayback } from '@/utils/seasonal-playback';
import SnowHeaderEffect from './SnowHeaderEffect.vue';

const { visible } = defineProps<{
  /** 側邊欄是否展開 */
  visible: boolean;
}>();

/** 特效元件以 `playing` 決定是否播放動畫；沒在播放時只顯示靜態裝飾 */
const EFFECT_COMPONENTS: Record<SeasonalEffectId, Component> = {
  snow: SnowHeaderEffect,
};

const isPageVisible = () => document.visibilityState === 'visible';

const activeEvent = shallowRef(findActiveSeasonalEvent(new Date()));
const pageVisible = shallowRef(isPageVisible());
const playing = shallowRef(false);
let playbackRequested = false;

// 官方分頁常一開好幾天，切回來時重新確認節日是否已開始或結束
const handleVisibilityChange = () => {
  pageVisible.value = isPageVisible();
  activeEvent.value = findActiveSeasonalEvent(new Date());
};

/** 使用者真的看得到側邊欄時才取用今天的播放權，在背景開啟的分頁不會白白用掉 */
async function requestPlayback() {
  const event = activeEvent.value;
  if (!event || playbackRequested) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  playbackRequested = true;
  const claimed = await claimDailySeasonalPlayback(event, new Date());
  playing.value = claimed && visible;
}

watch(
  [() => visible, pageVisible],
  () => {
    if (!visible) playing.value = false;
    else if (pageVisible.value) void requestPlayback();
  },
  { immediate: true },
);

onMounted(() => document.addEventListener('visibilitychange', handleVisibilityChange));
onBeforeUnmount(() => document.removeEventListener('visibilitychange', handleVisibilityChange));
</script>

<template>
  <component
    :is="EFFECT_COMPONENTS[activeEvent.effect]"
    v-if="activeEvent"
    :key="activeEvent.id"
    :playing="playing"
    @finished="playing = false"
  />
</template>
