<script setup lang="ts">
/** 「在頁面上指出」的外框與標籤，以及設定頁的示意結果預覽。 */
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import PageGuideOfficialResult from './PageGuideOfficialResult.vue';
import { usePageGuide, type PageGuideSession } from './usePageGuide';
import { usePageGuideOverlayGeometry } from './usePageGuideOverlayGeometry';

const { portalTarget, guide: injectedGuide } = defineProps<{
  /** 側欄 shadow root 內的唯一 portal；內容區有 container 查詢會困住 fixed 定位 */
  portalTarget: HTMLElement | null;
  /** 測試可注入隔離的 PageGuideSession；正式環境預設使用共用單例 */
  guide?: PageGuideSession;
}>();

const guide = injectedGuide ?? usePageGuide();
const anchor = useTemplateRef<HTMLElement>('anchor');
const label = useTemplateRef<HTMLElement>('label');
const { ringRect, labelPosition, previewRect } = usePageGuideOverlayGeometry({ guide, label });

const isPreview = computed(() => guide.state.mode === 'preview');

const OPEN_FLOATING_SELECTOR =
  '[data-slot="select-content"][data-state="open"], [data-slot="popover-content"][data-state="open"]';

function handleKeydown(event: KeyboardEvent) {
  if (guide.state.mode === 'idle' || event.key !== 'Escape') return;
  // 有展開的選單時，Escape 是給選單用的
  const sidebarRoot = anchor.value?.getRootNode();
  const roots = [portalTarget ?? document, sidebarRoot instanceof ShadowRoot ? sidebarRoot : null];
  if (roots.some((root) => root?.querySelector(OPEN_FLOATING_SELECTOR))) return;
  event.preventDefault();
  void guide.stop();
}

onMounted(() => window.addEventListener('keydown', handleKeydown, true));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown, true);
  void guide.stop();
});

const ringStyle = computed(() => {
  const rect = ringRect.value;
  return rect
    ? {
        top: `${rect.top}px`,
        left: `${rect.left}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      }
    : undefined;
});

const labelStyle = computed(() => {
  const position = labelPosition.value;
  // 第一次量到尺寸前先藏起來，避免閃在左上角
  return position
    ? { top: `${position.top}px`, left: `${position.left}px` }
    : { top: '0px', left: '0px', visibility: 'hidden' as const };
});

const previewBarStyle = computed(() => {
  const rect = previewRect.value;
  return rect
    ? {
        top: `${Math.max(8, rect.top - 42)}px`,
        left: `${rect.left}px`,
        width: `${rect.width}px`,
      }
    : undefined;
});
</script>

<template>
  <span ref="anchor" hidden />
  <Teleport :to="portalTarget" :disabled="!portalTarget">
    <div
      v-if="ringRect"
      data-page-guide-ring
      class="pointer-events-none fixed z-(--pxd-z-guide-ring) rounded-md border-2 border-primary"
      :style="ringStyle"
    >
      <span class="absolute inset-[-4px] rounded-[inherit] border border-primary/55" />
    </div>

    <div
      v-if="guide.state.label"
      ref="label"
      data-page-guide-label
      class="pointer-events-none fixed z-(--pxd-z-guide-overlay) max-w-[min(260px,calc(100vw-16px))] rounded-sm bg-primary px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] font-medium text-primary-foreground shadow-md"
      :style="labelStyle"
    >
      {{ guide.state.label }}
    </div>

    <!-- 示意結果預覽的頂部列：不遮罩頁面、可隨時關閉 -->
    <div
      v-if="isPreview && previewBarStyle"
      data-page-guide-preview-bar
      class="fixed z-(--pxd-z-guide-overlay) flex items-center justify-between gap-[var(--pxd-space-sm)] rounded-sm border border-border bg-popover px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] shadow-md"
      :style="previewBarStyle"
    >
      <span class="text-[length:var(--pxd-font-caption)] font-medium text-popover-foreground">
        {{ t('pageGuide.preview.badge') }}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-page-guide-preview-close
        @click="guide.closeResultPreview()"
      >
        <X />
        {{ t('pageGuide.preview.close') }}
      </Button>
    </div>
  </Teleport>

  <!-- 示意結果列放在官方頁面裡，讓官方樣式套用 -->
  <PageGuideOfficialResult v-if="isPreview" :settings="guide.previewSettings.value" />
</template>
