<script setup lang="ts">
/** 各項頁內功能與資料目前是否正常；有暫停的項目時自動展開。診斷資訊只複製到剪貼簿，不自動上傳。 */
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { Activity, ChevronDown } from '@lucide/vue';
import { Button, buttonVariants } from '@/components/ui/button';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import type { FeatureSwitch } from '@/utils/feature-switches';
import { getActiveDisplayLocale, t, type I18nKey } from '@/utils/i18n';
import {
  formatFeatureDiagnostics,
  type EconomyRatesState,
  type FeatureStatus,
  type FeatureStatusEntry,
  type FeatureStatusGroup,
} from '@/utils/page-feature-status';
import { ISSUES_PAGE_URL } from '@/utils/support-links';
import { getPoeVersion } from '@/utils/trade-context';
import { usePageFeatureStatus } from '../composables/usePageFeatureStatus';
import SettingsSection from './SettingsSection.vue';

const {
  rates,
  active = true,
  revealRequest = 0,
} = defineProps<{
  rates: EconomyRatesState;
  active?: boolean;
  /** 從設定頁「查看功能狀態」過來時遞增：捲到這一區並展開 */
  revealRequest?: number;
}>();

const emit = defineEmits<{
  'open-setting': [setting: FeatureSwitch];
}>();

/** 很少用到，按下才載入，免得側邊欄帶進整套搜尋網址解碼 */
async function sendToConsole() {
  try {
    const { sendCurrentSearchToConsole } =
      await import('@/entrypoints/content/logic/send-to-console');
    await sendCurrentSearchToConsole(getPoeVersion());
  } catch (error) {
    console.error('[PoeXD] 從功能狀態送入主控台失敗:', error);
  }
}

/** 頁內按鈕掛不上時，改從這裡執行同一個功能 */
const FALLBACK_ACTIONS: Partial<
  Record<FeatureStatusEntry['id'], { label: I18nKey; run: () => void }>
> = {
  'send-to-console': {
    label: 'injectedControls.sendToConsole',
    run: () => void sendToConsole(),
  },
  'filter-affix-button': {
    label: 'pageHealth.openAffixTable',
    run: () => dispatchPoeEvent('poexd-open-affix-modal', { groupIndex: 0 }),
  },
};

const STATUS_LABEL_KEYS: Readonly<Record<FeatureStatus, I18nKey>> = {
  paused: 'featureStatus.status.paused',
  working: 'featureStatus.status.working',
  unchecked: 'featureStatus.status.unchecked',
  off: 'featureStatus.status.off',
  'not-applicable': 'featureStatus.status.notApplicable',
};
const STATUS_DOT_CLASSES: Readonly<Record<FeatureStatus, string>> = {
  paused: 'bg-destructive',
  working: 'bg-status-success',
  unchecked: 'bg-muted-foreground/50',
  off: 'border border-muted-foreground/60',
  'not-applicable': 'bg-muted-foreground/25',
};
const GROUPS: readonly { id: FeatureStatusGroup; labelKey: I18nKey }[] = [
  { id: 'filters', labelKey: 'featureStatus.group.filters' },
  { id: 'results', labelKey: 'featureStatus.group.results' },
  { id: 'layout', labelKey: 'featureStatus.group.layout' },
  { id: 'data', labelKey: 'featureStatus.group.data' },
];

const entries = usePageFeatureStatus({ rates: () => rates, active: () => active });

const countOf = (status: FeatureStatus) =>
  entries.value.filter((entry) => entry.status === status).length;
const pausedCount = computed(() => countOf('paused'));

const summary = computed(() =>
  (
    [
      ['paused', 'featureStatus.summary.paused'],
      ['working', 'featureStatus.summary.working'],
      ['unchecked', 'featureStatus.summary.unchecked'],
      ['off', 'featureStatus.summary.off'],
    ] as const
  )
    .map(([status, key]) => ({ key, count: countOf(status) }))
    .filter(({ count }) => count > 0)
    .map(({ key, count }) => t(key, { count }))
    .join(' · '),
);

/** 暫停的排最前、此頁不適用的收在最後，中間依位置分組 */
const sections = computed(() => {
  const pick = (test: (entry: FeatureStatusEntry) => boolean) => entries.value.filter(test);
  const isGrouped = ({ status }: FeatureStatusEntry) =>
    status !== 'paused' && status !== 'not-applicable';
  return [
    {
      id: 'paused',
      label: t('featureStatus.status.paused'),
      items: pick(({ status }) => status === 'paused'),
    },
    ...GROUPS.map(({ id, labelKey }) => ({
      id,
      label: t(labelKey),
      items: pick((entry) => entry.group === id && isGrouped(entry)),
    })),
  ].filter(({ items }) => items.length > 0);
});
const notApplicableNames = computed(() =>
  entries.value
    .filter(({ status }) => status === 'not-applicable')
    .map(({ labelKey }) => t(labelKey))
    .join(t('common.listSeparator')),
);

/** 使用者自己展開或收合過就照他的；之前依有沒有暫停的項目決定 */
const userExpanded = shallowRef<boolean | null>(null);
const expanded = computed(() => userExpanded.value ?? pausedCount.value > 0);

const rootRef = useTemplateRef<HTMLElement>('root');
watch(
  () => revealRequest,
  (request) => {
    if (request === 0) return;
    userExpanded.value = true;
    // 分頁剛切過來，等版面排好再捲
    requestAnimationFrame(() => {
      rootRef.value?.scrollIntoView({ block: 'start' });
      rootRef.value?.querySelector('button')?.focus({ preventScroll: true });
    });
  },
  { immediate: true, flush: 'post' },
);

async function copyDiagnostics() {
  try {
    // 擴充更新後，舊頁面讀版本會拋出錯誤
    const text = formatFeatureDiagnostics(entries.value, {
      extensionVersion: chrome.runtime.getManifest().version,
      gameVersion: getPoeVersion(),
      hostname: window.location.hostname,
      locale: getActiveDisplayLocale(),
      userAgent: navigator.userAgent,
    });
    await navigator.clipboard.writeText(text);
    dispatchPoeEvent('poexd-toast', { message: t('pageHealth.copied'), tone: 'success' });
  } catch (error) {
    console.error('[PoeXD] 複製診斷資訊失敗:', error);
    dispatchPoeEvent('poexd-toast', { message: t('pageHealth.copyFailed'), tone: 'error' });
  }
}
</script>

<template>
  <div ref="root" data-test="feature-status">
    <SettingsSection
      section-id="tools-feature-status"
      :title="t('featureStatus.title')"
      :icon="Activity"
      :collapsible="false"
      :divided="false"
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="-mx-[var(--pxd-space-sm)] h-auto min-h-8 justify-between gap-[var(--pxd-space-sm)] px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-left whitespace-normal"
        data-test="feature-status-toggle"
        :aria-expanded="expanded"
        aria-controls="pxd-feature-status-details"
        @click="userExpanded = !expanded"
      >
        <span
          class="min-w-0 tabular-nums"
          :class="pausedCount > 0 ? 'text-foreground' : 'text-muted-foreground'"
          data-test="feature-status-summary"
          >{{ summary }}</span
        >
        <ChevronDown
          class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground transition-transform duration-200"
          :class="expanded ? '' : '-rotate-90'"
          aria-hidden="true"
        />
      </Button>

      <div
        v-if="expanded"
        id="pxd-feature-status-details"
        class="flex flex-col gap-[var(--pxd-space-lg)] text-[length:var(--pxd-font-caption)] leading-[1.45]"
      >
        <p v-if="pausedCount > 0" class="m-0 text-muted-foreground">
          {{ t('featureStatus.pausedDescription') }}
        </p>
        <section v-for="section in sections" :key="section.id" :data-status-group="section.id">
          <h4
            class="m-0 mb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground"
          >
            {{ section.label }}
          </h4>
          <ul class="m-0 flex list-none flex-col p-0" role="list">
            <li
              v-for="item in section.items"
              :key="item.id"
              class="py-[var(--pxd-space-xs)]"
              :data-feature="item.id"
              :data-status="item.status"
            >
              <div class="flex min-w-0 items-baseline gap-[var(--pxd-space-sm)]">
                <span class="min-w-0 flex-1 text-foreground">{{ t(item.labelKey) }}</span>
                <span
                  class="inline-flex shrink-0 items-center gap-1.5"
                  :class="item.status === 'paused' ? 'text-destructive' : 'text-muted-foreground'"
                >
                  <span
                    class="size-2 shrink-0 rounded-full"
                    :class="STATUS_DOT_CLASSES[item.status]"
                    aria-hidden="true"
                  ></span>
                  {{ t(STATUS_LABEL_KEYS[item.status]) }}
                </span>
              </div>
              <p v-if="item.noteKey" class="m-0 text-muted-foreground">{{ t(item.noteKey) }}</p>
              <Button
                v-if="item.status === 'off' && item.setting"
                type="button"
                variant="link"
                size="sm"
                class="h-auto px-0 py-0 text-[length:var(--pxd-font-caption)]"
                :aria-label="t('featureStatus.openSettingFor', { name: t(item.labelKey) })"
                :data-open-setting="item.setting.id"
                @click="emit('open-setting', item.setting)"
              >
                {{ t('featureStatus.openSetting') }}
              </Button>
              <Button
                v-else-if="item.status === 'paused' && FALLBACK_ACTIONS[item.id]"
                type="button"
                variant="link"
                size="sm"
                class="h-auto px-0 py-0 text-[length:var(--pxd-font-caption)]"
                :data-fallback-action="item.id"
                @click="FALLBACK_ACTIONS[item.id]!.run()"
              >
                {{ t(FALLBACK_ACTIONS[item.id]!.label) }}
              </Button>
            </li>
          </ul>
        </section>
        <section v-if="notApplicableNames" data-status-group="not-applicable">
          <h4
            class="m-0 mb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground"
          >
            {{ t('featureStatus.status.notApplicable') }}
          </h4>
          <p class="m-0 text-muted-foreground">{{ notApplicableNames }}</p>
        </section>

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
          <a
            :href="ISSUES_PAGE_URL"
            target="_blank"
            rel="noopener noreferrer"
            data-slot="button"
            data-variant="ghost"
            data-test="page-feature-health-report"
            :class="buttonVariants({ variant: 'ghost', size: 'sm' })"
          >
            {{ t('pageHealth.report') }}
          </a>
        </div>
        <p class="m-0 text-muted-foreground">{{ t('featureStatus.privacy') }}</p>
      </div>
    </SettingsSection>
  </div>
</template>
