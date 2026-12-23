<script setup lang="ts">
import { X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { RELEASES_PAGE_URL } from '@/utils/support-links';
import { t } from '@/utils/i18n';
import type { ReleaseHighlight } from '@/utils/release-highlights';
import type { SettingsSectionId } from '@/utils/sidebar-modules';

defineProps<{
  version: string;
  highlights: readonly ReleaseHighlight[];
}>();

const emit = defineEmits<{
  dismiss: [];
  openSection: [section: SettingsSectionId, rowId: string | undefined];
}>();
</script>

<template>
  <section
    data-onboarding-update
    class="flex flex-col gap-[var(--pxd-space-sm)] rounded-md border border-border bg-muted/30 p-[var(--pxd-space-md)] text-[length:var(--pxd-font-secondary)]"
    :aria-label="t('onboarding.update.title', { version })"
  >
    <div class="flex items-center justify-between gap-[var(--pxd-space-sm)]">
      <span class="font-medium text-foreground">
        {{ t('onboarding.update.title', { version }) }}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        class="shrink-0"
        :title="t('onboarding.update.dismiss')"
        :aria-label="t('onboarding.update.dismiss')"
        data-onboarding-action="dismiss-update"
        @click="emit('dismiss')"
      >
        <X />
      </Button>
    </div>

    <ul class="m-0 flex list-none flex-col divide-y divide-border border-y border-border p-0">
      <li
        v-for="highlight in highlights"
        :key="highlight.id"
        class="flex items-center justify-between gap-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
      >
        <div class="flex min-w-0 flex-col gap-[2px]">
          <span class="text-foreground">{{ t(highlight.labelKey) }}</span>
          <span class="text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground">
            {{ t(highlight.descriptionKey) }}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="shrink-0"
          :aria-label="t('onboarding.update.openAria', { feature: t(highlight.labelKey) })"
          :data-onboarding-highlight="highlight.id"
          @click="emit('openSection', highlight.section, highlight.rowId)"
        >
          {{ t('onboarding.update.open') }}
        </Button>
      </li>
    </ul>

    <a
      :href="RELEASES_PAGE_URL"
      data-onboarding-action="release-notes"
      target="_blank"
      rel="noopener noreferrer"
      class="self-start text-primary underline underline-offset-4 hover:opacity-80"
    >
      {{ t('onboarding.update.releaseNotes') }}
    </a>
  </section>
</template>
