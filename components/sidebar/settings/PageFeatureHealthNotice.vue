<script setup lang="ts">
/** 官方改版或出錯而暫停的頁內功能；沒有問題時不顯示。診斷資訊只複製到剪貼簿，不自動上傳。 */
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t, type I18nKey } from '@/utils/i18n';
import {
  PAGE_FEATURE_LABEL_KEYS,
  formatPageHealthDiagnostics,
  type PageFeatureId,
} from '@/utils/page-feature-health';
import { ISSUES_PAGE_URL } from '@/utils/support-links';
import { getPoeVersion } from '@/utils/trade-context';
import { usePageFeatureIssues } from '../composables/usePageFeatureIssues';

/** 很少用到，按下才載入，免得設定頁帶進整套搜尋網址解碼 */
async function sendToConsole() {
  const { sendCurrentSearchToConsole } =
    await import('@/entrypoints/content/logic/send-to-console');
  await sendCurrentSearchToConsole(getPoeVersion());
}

/** 頁內按鈕掛不上時，改從這裡執行同一個功能 */
const FALLBACK_ACTIONS: Partial<Record<PageFeatureId, { label: I18nKey; run: () => void }>> = {
  'send-to-console': {
    label: 'injectedControls.sendToConsole',
    run: () => void sendToConsole(),
  },
  'filter-affix-button': {
    label: 'pageHealth.openAffixTable',
    run: () => dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 }),
  },
  'result-quick-filter': {
    label: 'pageHealth.openResultBoard',
    run: () => dispatchPoeEvent('poexd-open-result-board'),
  },
};

const issues = usePageFeatureIssues();

const labels = computed(() =>
  issues.value.map(({ feature }) => ({
    feature,
    label: t(PAGE_FEATURE_LABEL_KEYS[feature]),
    action: FALLBACK_ACTIONS[feature],
  })),
);

async function copyDiagnostics() {
  const text = formatPageHealthDiagnostics(issues.value, {
    extensionVersion: chrome.runtime.getManifest().version,
    gameVersion: getPoeVersion(),
    hostname: window.location.hostname,
    userAgent: navigator.userAgent,
  });
  try {
    await navigator.clipboard.writeText(text);
    dispatchPoeEvent('poexd-toast', { message: t('pageHealth.copied'), tone: 'success' });
  } catch (error) {
    console.error('[PoeXD] 複製診斷資訊失敗:', error);
    dispatchPoeEvent('poexd-toast', { message: t('pageHealth.copyFailed'), tone: 'error' });
  }
}
</script>

<template>
  <div
    v-if="issues.length > 0"
    role="status"
    data-test="page-feature-health"
    class="flex flex-col gap-[var(--pxd-space-sm)] rounded-md border border-border bg-muted/40 px-[var(--pxd-space-md)] py-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
  >
    <p class="m-0 font-medium text-foreground">{{ t('pageHealth.title') }}</p>
    <p class="m-0">{{ t('pageHealth.description') }}</p>
    <ul class="m-0 list-disc pl-[var(--pxd-space-lg)] text-foreground">
      <li v-for="item in labels" :key="item.feature" :data-feature="item.feature">
        {{ item.label }}
        <Button
          v-if="item.action"
          type="button"
          variant="link"
          size="sm"
          :data-fallback-action="item.feature"
          @click="item.action.run()"
        >
          {{ t(item.action.label) }}
        </Button>
      </li>
    </ul>
    <div class="flex flex-wrap gap-[var(--pxd-space-sm)]">
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-test="page-feature-health-copy"
        @click="copyDiagnostics"
      >
        {{ t('pageHealth.copy') }}
      </Button>
      <Button
        as="a"
        variant="ghost"
        size="sm"
        :href="ISSUES_PAGE_URL"
        target="_blank"
        rel="noopener"
      >
        {{ t('pageHealth.report') }}
      </Button>
    </div>
  </div>
</template>
