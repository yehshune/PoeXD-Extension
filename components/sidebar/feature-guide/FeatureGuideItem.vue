<script setup lang="ts">
import { computed } from 'vue';
import { ChevronDown, Crosshair } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { t } from '@/utils/i18n';
import type { FeatureSetting, FeatureStatusEntry } from '@/utils/page-feature-status';
import { usePageGuide } from '../page-guide/usePageGuide';
import FeatureGuideFigure from './FeatureGuideFigure.vue';
import type { FeatureGuide, FeatureGuideDestination } from './feature-guides';

const {
  guide,
  enabled,
  expanded,
  ready,
  status = undefined,
} = defineProps<{
  guide: FeatureGuide;
  enabled: boolean;
  expanded: boolean;
  /** 偏好讀到之前不讓使用者切換 */
  ready: boolean;
  status?: FeatureStatusEntry;
}>();

const emit = defineEmits<{
  toggleExpanded: [];
  updateEnabled: [value: boolean];
  openSetting: [setting: FeatureSetting];
  openDestination: [destination: FeatureGuideDestination];
  openFeatureStatus: [];
}>();

const label = computed(() => t(guide.labelKey));
const panelId = computed(() => `pxd-feature-guide-${guide.id}`);
const isPaused = computed(() => status?.status === 'paused');
const isNotApplicable = computed(() => status?.status === 'not-applicable');

/** 展開後說明目前為什麼看不到這項功能 */
const availabilityNote = computed(() => {
  if (!enabled || !status || isPaused.value) return '';
  if (isNotApplicable.value) return t('featureStatus.status.notApplicable');
  return status.status === 'unchecked' && status.noteKey ? t(status.noteKey) : '';
});

const pointOnPage = () => {
  if (guide.pointTarget) void usePageGuide().pointAt(guide.pointTarget, label.value);
};
</script>

<template>
  <li :data-guide-item="guide.id" class="border-t border-border/60 first:border-t-0">
    <button
      type="button"
      class="flex min-h-10 w-full min-w-0 cursor-pointer items-center gap-[var(--pxd-space-md)] border-0 bg-transparent p-0 text-left text-[length:var(--pxd-font-body)] text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
      :aria-expanded="expanded"
      :aria-controls="panelId"
      data-guide-toggle
      @click="emit('toggleExpanded')"
    >
      <component
        :is="guide.icon"
        class="size-[var(--control-icon-default,16px)] shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <span class="min-w-0 flex-1 leading-snug">{{ label }}</span>
      <span
        v-if="isPaused"
        data-guide-status="paused"
        class="shrink-0 text-[length:var(--pxd-font-caption)] text-destructive"
        >{{ t('featureStatus.status.paused') }}</span
      >
      <span
        v-else-if="ready && !enabled"
        data-guide-status="off"
        class="shrink-0 text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >{{ t('featureStatus.status.off') }}</span
      >
      <ChevronDown
        class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground transition-transform duration-200"
        :class="expanded ? '' : '-rotate-90'"
        aria-hidden="true"
      />
    </button>

    <div
      v-if="expanded"
      :id="panelId"
      class="flex flex-col gap-[var(--pxd-space-md)] pb-[var(--pxd-space-lg)] text-[length:var(--pxd-font-secondary)] leading-normal"
    >
      <div class="flex items-start justify-between gap-[var(--pxd-space-lg)]">
        <p class="m-0 min-w-0 text-foreground">{{ t(guide.summaryKey) }}</p>
        <Switch
          :model-value="enabled"
          :disabled="!ready"
          :aria-label="label"
          class="mt-0.5"
          data-guide-switch
          @update:model-value="emit('updateEnabled', $event === true)"
        />
      </div>

      <FeatureGuideFigure v-if="guide.figure" :rows="guide.figure" />

      <ol class="m-0 flex list-none flex-col gap-[var(--pxd-space-xs)] p-0">
        <li
          v-for="(stepKey, index) in guide.stepKeys"
          :key="stepKey"
          class="flex gap-[var(--pxd-space-sm)] text-muted-foreground"
        >
          <span
            v-if="guide.stepKeys.length > 1"
            class="shrink-0 font-medium text-primary tabular-nums"
            >{{ index + 1 }}</span
          >
          <span class="min-w-0">{{ t(stepKey) }}</span>
        </li>
      </ol>

      <p
        v-if="availabilityNote"
        data-guide-note
        class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground"
      >
        {{ availabilityNote }}
      </p>

      <div class="flex flex-wrap items-center gap-[var(--pxd-space-sm)]">
        <Button
          v-if="isPaused"
          type="button"
          variant="outline"
          size="sm"
          data-guide-action="status"
          @click="emit('openFeatureStatus')"
        >
          {{ t('featureStatus.open') }}
        </Button>
        <template v-else-if="enabled">
          <Button
            v-if="guide.pointTarget && !isNotApplicable"
            type="button"
            variant="outline"
            size="sm"
            data-guide-action="point"
            @click="pointOnPage"
          >
            <Crosshair aria-hidden="true" />
            {{ t('pageGuide.point.action') }}
          </Button>
          <Button
            v-if="guide.opens"
            type="button"
            variant="outline"
            size="sm"
            data-guide-action="open"
            @click="emit('openDestination', guide.opens)"
          >
            {{ t('guide.action.open') }}
          </Button>
        </template>
        <Button
          v-if="guide.hasMoreSettings && (enabled || isPaused)"
          type="button"
          variant="ghost"
          size="sm"
          data-guide-action="setting"
          @click="emit('openSetting', guide.setting)"
        >
          {{ t('guide.action.moreSettings') }}
        </Button>
      </div>
    </div>
  </li>
</template>
