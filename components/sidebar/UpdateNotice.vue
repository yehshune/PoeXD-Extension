<script setup lang="ts">
import { shallowRef, useId } from 'vue';
import { ChevronDown, ChevronRight, X } from '@lucide/vue';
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

// 每個分頁上方都會顯示，預設只佔一行，要看新功能時才展開
const expanded = shallowRef(false);
const panelId = useId();

const openHighlight = (highlight: ReleaseHighlight) => {
  // 先收起，不擋住接著要看的設定
  expanded.value = false;
  emit('openSection', highlight.section, highlight.rowId);
};
</script>

<template>
  <section
    data-onboarding-update
    class="rounded-md border border-border bg-muted/30 text-[length:var(--pxd-font-secondary)]"
    :aria-label="t('onboarding.update.title', { version })"
  >
    <div class="flex items-center pr-[var(--pxd-space-xs)]">
      <button
        type="button"
        class="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-[var(--pxd-space-sm)] rounded-sm border-0 bg-transparent px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] text-left text-foreground transition-colors hover:bg-muted/50 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
        :aria-expanded="expanded"
        :aria-controls="panelId"
        data-onboarding-action="toggle-update"
        @click="expanded = !expanded"
      >
        <span class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-[var(--pxd-space-sm)]">
          <span class="font-medium">{{ t('onboarding.update.title', { version }) }}</span>
          <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
            {{ t('onboarding.update.count', { count: highlights.length }) }}
          </span>
        </span>
        <ChevronDown
          class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground transition-transform duration-200"
          :class="expanded ? '' : '-rotate-90'"
          aria-hidden="true"
        />
      </button>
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

    <div v-if="expanded" :id="panelId">
      <ul class="m-0 list-none p-0">
        <li v-for="highlight in highlights" :key="highlight.id" class="border-t border-border/60">
          <button
            type="button"
            class="flex w-full min-w-0 cursor-pointer items-center gap-[var(--pxd-space-md)] border-0 bg-transparent px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)] text-left text-foreground transition-colors hover:bg-muted/50 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
            :aria-label="t('onboarding.update.openAria', { feature: t(highlight.labelKey) })"
            :data-onboarding-highlight="highlight.id"
            @click="openHighlight(highlight)"
          >
            <span class="flex min-w-0 flex-1 flex-col gap-[2px]">
              {{ t(highlight.labelKey) }}
              <span
                class="text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground"
              >
                {{ t(highlight.descriptionKey) }}
              </span>
            </span>
            <ChevronRight
              class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>
      <div class="border-t border-border/60 px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]">
        <a
          :href="RELEASES_PAGE_URL"
          data-onboarding-action="release-notes"
          target="_blank"
          rel="noopener noreferrer"
          class="text-primary underline underline-offset-4 hover:opacity-80"
        >
          {{ t('onboarding.update.releaseNotes') }}
        </a>
      </div>
    </div>
  </section>
</template>
