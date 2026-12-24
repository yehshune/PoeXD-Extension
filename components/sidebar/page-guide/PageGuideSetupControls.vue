<script setup lang="ts">
import { RotateCcw } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  RESULT_MOD_HIGHLIGHT_COLOR_OPTIONS,
  RESULT_MOD_HIGHLIGHT_STYLE_OPTIONS,
} from '@/components/sidebar/settings/settings-ui-metadata';
import { t } from '@/utils/i18n';
import { RESULT_MOD_HIGHLIGHT_PALETTES } from '@/utils/result-mod-highlight';
import type { PageGuideDemoFocus, PageGuideSetupKind } from './page-guide-tour';
import { RESULT_FEATURE_TOGGLES } from './page-guide-setup';
import { usePageGuide, type PageGuideSession } from './usePageGuide';

const props = defineProps<{
  kind: PageGuideSetupKind;
  /** 測試可注入隔離的 PageGuideSession；正式環境預設使用共用單例 */
  guide?: PageGuideSession;
  /** 目前步驟 ID（供 demo-replay 重播對應步驟示範） */
  stepId?: string;
  /** result-features 步驟要列出哪一組開關 */
  focus?: PageGuideDemoFocus;
  /** 導覽氣泡處於寬版模式時啟用橫向分欄排版（避免垂直過高） */
  wide?: boolean;
}>();

const guide = props.guide ?? usePageGuide();
const setup = computed(() => guide.setup);
const isWideGrid = computed(() => Boolean(props.wide));

const featureToggles = computed(() => (props.focus ? RESULT_FEATURE_TOGGLES[props.focus] : []));
const isDemoPlaying = computed(() =>
  Boolean(setup.value.demoPlaying || setup.value.demoCursor !== null),
);

const rowLabelClass = 'text-[length:var(--pxd-font-secondary)] font-medium text-foreground';
const switchRowClass =
  '-mx-[var(--pxd-space-md)] flex min-h-[var(--control-height-default)] items-center justify-between gap-[var(--pxd-space-lg)] px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] transition-colors duration-150 hover:bg-muted';
const gridSwitchRowClass =
  'flex min-h-[var(--control-height-default)] items-center justify-between gap-[var(--pxd-space-md)] px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] transition-colors duration-150 hover:bg-muted';
</script>

<template>
  <div
    data-page-guide-setup
    :data-setup-kind="kind"
    class="flex flex-col gap-[var(--pxd-space-lg)]"
  >
    <div v-if="kind === 'filter-shortcuts'" data-setup-row :class="switchRowClass">
      <label
        for="page-guide-filter-shortcuts"
        :class="[rowLabelClass, 'flex-1 cursor-pointer select-none']"
      >
        {{ t('settings.filterShortcuts.label') }}
      </label>
      <Switch
        id="page-guide-filter-shortcuts"
        :model-value="setup.enableFilterShortcuts"
        data-setup-action="filter-shortcuts"
        @update:model-value="(value: boolean) => void guide.setEnableFilterShortcuts(value)"
      />
    </div>

    <Button
      v-else-if="kind === 'demo-replay'"
      type="button"
      size="sm"
      variant="outline"
      class="self-start"
      data-setup-action="replay-step-demo"
      :disabled="isDemoPlaying"
      @click="void guide.replayStepDemo(stepId ?? '')"
    >
      <RotateCcw :class="isDemoPlaying ? 'motion-safe:animate-spin' : ''" />
      {{ isDemoPlaying ? t('pageGuide.setup.demo.playing') : t('pageGuide.setup.collapse.replay') }}
    </Button>

    <ul
      v-else-if="kind === 'result-features'"
      :class="[
        'm-0 list-none p-0',
        focus === 'actions' && isWideGrid
          ? '-mx-[var(--pxd-space-md)] grid grid-cols-2 gap-x-[var(--pxd-space-md)] gap-y-[var(--pxd-space-xs)]'
          : 'flex flex-col gap-[var(--pxd-space-xs)]',
      ]"
    >
      <li
        v-for="toggle in featureToggles"
        :key="toggle.key"
        class="flex flex-col gap-[var(--pxd-space-xs)]"
      >
        <div
          data-setup-row
          :class="focus === 'actions' && isWideGrid ? gridSwitchRowClass : switchRowClass"
        >
          <label
            :for="`page-guide-feature-${toggle.key}`"
            :class="[rowLabelClass, 'flex-1 cursor-pointer select-none']"
          >
            {{ t(toggle.labelKey) }}
          </label>
          <Switch
            :id="`page-guide-feature-${toggle.key}`"
            :model-value="setup.resultFeatures[toggle.key]"
            :data-setup-feature="toggle.key"
            @update:model-value="(value: boolean) => void guide.setResultFeature(toggle.key, value)"
          />
        </div>
        <div
          v-if="
            toggle.key === 'enableResultModHighlight' &&
            setup.resultFeatures.enableResultModHighlight
          "
          data-setup-group="result-mod-highlight-appearance"
          class="mb-[var(--pxd-space-xs)] ml-[var(--pxd-space-xs)] flex flex-col gap-[var(--pxd-space-md)] border-l-2 border-border pl-[var(--pxd-space-lg)]"
        >
          <div
            role="group"
            :aria-label="t('settings.resultModHighlight.style.label')"
            :class="['grid gap-[var(--pxd-space-xs)]', isWideGrid ? 'grid-cols-4' : 'grid-cols-2']"
          >
            <Button
              v-for="opt in RESULT_MOD_HIGHLIGHT_STYLE_OPTIONS"
              :key="opt.value"
              type="button"
              size="sm"
              :variant="setup.resultModHighlightStyle === opt.value ? 'default' : 'outline'"
              :aria-pressed="setup.resultModHighlightStyle === opt.value"
              :data-setup-highlight-style="opt.value"
              class="w-full"
              @click="void guide.setResultModHighlightStyle(opt.value)"
            >
              {{ opt.label }}
            </Button>
          </div>
          <div class="flex items-center justify-between gap-[var(--pxd-space-lg)]">
            <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
              {{ t('settings.resultModHighlight.color.label') }}
            </span>
            <div
              role="group"
              :aria-label="t('settings.resultModHighlight.color.label')"
              class="flex items-center gap-[var(--pxd-space-md)]"
            >
              <button
                v-for="opt in RESULT_MOD_HIGHLIGHT_COLOR_OPTIONS"
                :key="opt.value"
                type="button"
                :title="opt.label"
                :aria-label="opt.label"
                :aria-pressed="setup.resultModHighlightColor === opt.value"
                :data-setup-highlight-color="opt.value"
                :class="[
                  'inline-flex size-[24px] cursor-pointer items-center justify-center rounded-sm border p-[2px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                  setup.resultModHighlightColor === opt.value
                    ? 'border-primary bg-accent'
                    : 'border-border bg-card hover:border-foreground/50',
                ]"
                @click="void guide.setResultModHighlightColor(opt.value)"
              >
                <span
                  class="size-[14px] rounded-sm"
                  :style="{ backgroundColor: RESULT_MOD_HIGHLIGHT_PALETTES[opt.value].swatch }"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
