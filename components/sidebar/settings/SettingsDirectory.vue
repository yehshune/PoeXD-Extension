<script setup lang="ts">
/** 設定目錄：每一類用一行字說明裡面有什麼，整列都可以點 */
import { useTemplateRef } from 'vue';
import { ChevronRight } from '@lucide/vue';
import { t } from '@/utils/i18n';
import { usePageFeatureIssues } from '../composables/usePageFeatureIssues';
import { SETTINGS_CATEGORIES, type SettingsCategoryId } from './settings-directory';

const { enabledModuleCount, moduleCount } = defineProps<{
  enabledModuleCount: number;
  moduleCount: number;
}>();

const emit = defineEmits<{
  open: [category: SettingsCategoryId];
}>();

const issues = usePageFeatureIssues();
const buttonRefs = useTemplateRef<HTMLButtonElement[]>('buttons');

defineExpose({
  focusCategory(id: SettingsCategoryId) {
    buttonRefs.value?.find((button) => button.dataset.settingsCategory === id)?.focus();
  },
});
</script>

<template>
  <nav data-settings-directory :aria-label="t('settings.directory.ariaLabel')">
    <ul
      class="m-0 flex list-none flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-card p-0"
      role="list"
    >
      <li v-for="category in SETTINGS_CATEGORIES" :key="category.id">
        <button
          ref="buttons"
          type="button"
          :data-settings-category="category.id"
          class="flex w-full cursor-pointer items-center gap-[var(--pxd-space-lg)] border-0 bg-transparent px-[var(--pxd-space-lg)] py-[var(--pxd-space-md)] text-left text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
          @click="emit('open', category.id)"
        >
          <component
            :is="category.icon"
            class="size-[var(--control-icon-lg,18px)] shrink-0 text-primary"
            aria-hidden="true"
          />
          <!-- 側邊欄很窄時，數量換到說明下方，不壓到文字 -->
          <span
            class="flex min-w-0 flex-1 flex-wrap items-center gap-x-[var(--pxd-space-lg)] gap-y-[2px]"
          >
            <span class="flex min-w-min flex-[1_1_8em] flex-col gap-[2px]">
              <span class="text-[length:var(--pxd-font-body)] font-medium leading-snug">
                {{ t(category.titleKey) }}
              </span>
              <span
                class="text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground"
              >
                {{ t(category.summaryKey) }}
              </span>
            </span>
            <span
              v-if="category.id === 'modules'"
              data-settings-modules-count
              class="shrink-0 whitespace-nowrap text-[length:var(--pxd-font-caption)] tabular-nums text-muted-foreground"
            >
              {{
                t('settings.modules.enabledCount', {
                  count: enabledModuleCount,
                  total: moduleCount,
                })
              }}
            </span>
            <span
              v-else-if="category.id === 'systemInfo' && issues.length > 0"
              data-settings-issue-count
              class="shrink-0 whitespace-nowrap text-[length:var(--pxd-font-caption)] tabular-nums text-destructive"
            >
              {{ t('featureStatus.summary.paused', { count: issues.length }) }}
            </span>
          </span>
          <ChevronRight
            class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </button>
      </li>
    </ul>
  </nav>
</template>
