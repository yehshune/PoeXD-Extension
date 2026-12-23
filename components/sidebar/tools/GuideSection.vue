<script setup lang="ts">
/** 工具與資訊的「導覽」：重跑設定導覽，或挑一項功能看介紹。 */
import { Compass, Play } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t, type I18nKey } from '@/utils/i18n';
import { usePageGuide } from '../page-guide/usePageGuide';
import type { PageGuideTourId } from '../page-guide/page-guide-tour';
import SettingsSection from '../settings/SettingsSection.vue';

const FEATURE_GUIDES: readonly { id: Exclude<PageGuideTourId, 'setup'>; labelKey: I18nKey }[] = [
  { id: 'sidebar', labelKey: 'tools.tour.feature.sidebar' },
  { id: 'affixes', labelKey: 'tools.tour.feature.affixes' },
  { id: 'filter-shortcuts', labelKey: 'tools.tour.feature.filterShortcuts' },
  { id: 'results', labelKey: 'tools.tour.feature.results' },
];

const startTour = (id: PageGuideTourId) => void usePageGuide().startTour(id);
</script>

<template>
  <SettingsSection
    section-id="tools-tour"
    :title="t('tools.tour.title')"
    :icon="Compass"
    :collapsible="false"
    :divided="false"
  >
    <p class="m-0 text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground">
      {{ t('tools.tour.description') }}
    </p>
    <Button
      type="button"
      variant="outline"
      data-tools-action="start-tour"
      class="w-full"
      @click="startTour('setup')"
    >
      <Play aria-hidden="true" />
      {{ t('tools.tour.start') }}
    </Button>

    <div
      role="group"
      :aria-label="t('tools.tour.features')"
      class="flex flex-col gap-[var(--pxd-space-sm)]"
    >
      <span class="text-[length:var(--pxd-font-secondary)] font-medium text-foreground">
        {{ t('tools.tour.features') }}
      </span>
      <div class="grid grid-cols-2 gap-[var(--pxd-space-sm)]">
        <Button
          v-for="guide in FEATURE_GUIDES"
          :key="guide.id"
          type="button"
          variant="outline"
          size="sm"
          :data-tools-guide="guide.id"
          @click="startTour(guide.id)"
        >
          {{ t(guide.labelKey) }}
        </Button>
      </div>
    </div>
  </SettingsSection>
</template>
