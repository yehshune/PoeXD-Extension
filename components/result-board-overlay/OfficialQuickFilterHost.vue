<script setup lang="ts">
/**
 * 官方結果數列快速篩選浮動面板的薄殼宿主 SFC：
 * 承載 Reka `ConfigProvider`、定位容器與兩種浮動面板切換，取代手寫 `h()` render function，
 * 讓模板編譯器快取事件處理函式並由 `vue-tsc` 完整檢查契約。
 */
import { computed, useTemplateRef } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { ConfigProvider } from 'reka-ui';
import OfficialSecondaryFilterPopover from './OfficialSecondaryFilterPopover.vue';
import OfficialSellerCountPopover from './OfficialSellerCountPopover.vue';
import { useQuickFilterPopoverFrame, useResultBoardWorkspace } from './overlay-context';

const { openPanel, closePanel, secondary, sellers } = useResultBoardWorkspace();
const { portal, placement, reportPanelWidth } = useQuickFilterPopoverFrame();
const { view: secondaryView } = secondary;
const { thresholdView } = sellers;

const wrapper = useTemplateRef<HTMLElement>('wrapper');
useResizeObserver(wrapper, () => {
  if (wrapper.value) reportPanelWidth(wrapper.value.offsetWidth);
});

const wrapperStyle = computed(() => {
  const rect = placement.value;
  if (!rect) return undefined;
  return {
    position: 'fixed' as const,
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    // 寬度只由內容決定；否則會隨 left 伸縮，與依寬度定位互相牽動
    width: 'max-content',
    pointerEvents: 'auto' as const,
  };
});
</script>

<template>
  <ConfigProvider
    v-if="openPanel && placement"
    :teleport-to="portal ?? undefined"
    :scroll-body="false"
  >
    <div ref="wrapper" :style="wrapperStyle">
      <OfficialSecondaryFilterPopover
        v-if="openPanel === 'secondary' && secondaryView"
        :view="secondaryView"
        :max-height="placement.maxHeight"
      />
      <OfficialSellerCountPopover
        v-else-if="openPanel === 'seller-count' && thresholdView"
        :min-count="thresholdView.minCount"
        :active="thresholdView.active"
        :seller-count="thresholdView.sellerCount"
        :matched-count="thresholdView.matchedCount"
        :total-count="thresholdView.totalCount"
        @update:min-count="sellers.setThreshold"
        @close="closePanel"
      />
    </div>
  </ConfigProvider>
</template>
