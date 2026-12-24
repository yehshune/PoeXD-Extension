<script setup lang="ts">
/** 工具與資訊的「功能介紹」：挑一項功能，直接在頁面上看。 */
import { Compass } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t, type I18nKey } from '@/utils/i18n';
import { usePageGuide } from '../page-guide/usePageGuide';
import type { PageGuideTourId } from '../page-guide/page-guide-tour';
import SettingsSection from '../settings/SettingsSection.vue';

const FEATURE_GUIDES: readonly { id: PageGuideTourId; labelKey: I18nKey }[] = [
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
  </SettingsSection>
</template>
