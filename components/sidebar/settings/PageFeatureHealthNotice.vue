<script setup lang="ts">
/** 有頁內功能暫停時的一句提醒；清單、備用入口與診斷資訊在「工具與資訊」的功能狀態 */
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import { usePageFeatureIssues } from '../composables/usePageFeatureIssues';

const emit = defineEmits<{
  'open-feature-status': [];
}>();

const issues = usePageFeatureIssues();
</script>

<template>
  <div
    v-if="issues.length > 0"
    role="status"
    data-test="page-feature-health"
    class="flex flex-wrap items-center justify-between gap-x-[var(--pxd-space-md)] gap-y-[var(--pxd-space-xs)] rounded-md border border-border bg-muted/40 px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-foreground"
  >
    <span>{{ t('pageHealth.title') }}</span>
    <Button
      type="button"
      variant="link"
      size="sm"
      class="h-auto px-0 py-0 text-[length:var(--pxd-font-caption)]"
      data-test="open-feature-status"
      @click="emit('open-feature-status')"
    >
      {{ t('featureStatus.open') }}
    </Button>
  </div>
</template>
