<script setup lang="ts">
import { computed, ref, watch, type PropType } from 'vue';
import { X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
  ScrollAreaCorner,
  ScrollAreaRoot,
  ScrollAreaViewport,
  ScrollBar,
} from '@/components/ui/scroll-area';
import { t, type I18nKey } from '@/utils/i18n';
import {
  SIMILAR_SORT_MODES,
  type SimilarSearchDraft,
  type SimilarSortMode,
} from '@/utils/similar-item-search';
import type { PoeVersion } from '@/utils/trade-context';
import type { SimilarSessionState } from '@/entrypoints/content/logic/similar-search-session';
import SimilarDraftEditor from './SimilarDraftEditor.vue';
import {
  droppedStatLabels,
  tabsOf,
  type DraftLineTranslator,
  type SimilarTabView,
} from './draft-rows';

/**
 * 找相似面板（ADR-0020）：草稿編輯、開始、進度、批次分頁、回到我的搜尋。
 * 狀態都來自工作階段；這裡只把使用者的操作轉成事件。
 */
const props = defineProps({
  state: { type: Object as PropType<SimilarSessionState>, required: true },
  version: { type: String as PropType<PoeVersion>, default: 'poe1' },
  homeKey: { type: String, required: true },
  /** 依擺放位置算出的可用高度；內容超過時在面板內捲動 */
  maxHeight: { type: Number, default: 640 },
  /** 共用詞綴行翻譯器；未載入或英文語系時為 undefined，保留原文 */
  translateLine: {
    type: Function as PropType<DraftLineTranslator>,
    default: undefined,
  },
});

const emit = defineEmits<{
  'update-draft': [update: (draft: SimilarSearchDraft) => SimilarSearchDraft];
  start: [];
  activate: [key: string];
  'set-sort-mode': [mode: SimilarSortMode];
  back: [];
  close: [];
}>();

const running = computed(() => props.state.phase === 'running');
const hasResults = computed(() => props.state.batches.length > 0);
const hasSimilarityBatch = computed(() =>
  props.state.batches.some((batch) => batch.kind === 'similarity'),
);
const canCollapseEditor = computed(
  () => hasResults.value || running.value || props.state.phase === 'done',
);
/** 開始後收起成單行摘要，使用者可以展開調整或再次收起 */
const editorOpen = ref(true);
watch(
  () => [props.state.phase, props.state.sourceName] as const,
  ([phase], [prevPhase, prevSource]) => {
    if (phase === 'running') {
      editorOpen.value = false;
    } else if (
      phase === 'editing' &&
      (prevPhase !== 'editing' || props.state.sourceName !== prevSource)
    ) {
      editorOpen.value = true;
    }
  },
);

const tabs = computed(() => tabsOf(props.state.batches, props.homeKey));
const droppedLabels = computed(() =>
  droppedStatLabels(props.state.dropped, props.state.draft, props.translateLine),
);

const draftSummary = computed(() => {
  const draft = props.state.draft;
  if (!draft) return '';
  const required = draft.stats.filter((stat) => stat.role === 'required').length;
  const reference = draft.stats.filter((stat) => stat.role === 'reference').length;
  const properties = draft.properties.filter((property) => property.enabled).length;
  const parts = [
    t(`similarSearch.goal.${draft.goal}` as I18nKey),
    t(`similarSearch.scope.${draft.scope}`),
    `${t('similarSearch.tolerance')} ${draft.tolerance}%`,
    ...(required > 0 ? [t('similarSearch.summaryRequired', { count: String(required) })] : []),
    ...(reference > 0 ? [t('similarSearch.summaryStats', { count: String(reference) })] : []),
    ...(properties > 0
      ? [t('similarSearch.summaryProperties', { count: String(properties) })]
      : []),
  ];
  return parts.join(' · ');
});

function tabLabel(tab: SimilarTabView): string {
  if (tab.kind === 'relaxed') return t('similarSearch.tab.relaxed', { n: String(tab.index ?? 1) });
  return t(`similarSearch.tab.${tab.kind}` as I18nKey);
}

const statusText = computed(() => {
  const { progress, phase, reason, replaced } = props.state;
  if (replaced) return t('similarSearch.replaced');
  if (phase === 'running' && progress) {
    return t(`similarSearch.progress.${progress.phase}` as I18nKey, {
      search: String(progress.search),
    });
  }
  if (phase !== 'done' || !reason) return '';
  if (!hasResults.value && reason !== 'rate-limited' && reason !== 'error')
    return t('similarSearch.noResults');
  return t(`similarSearch.reason.${reason}` as I18nKey);
});

const statusTone = computed(() =>
  props.state.reason === 'rate-limited' || props.state.reason === 'error'
    ? 'text-destructive'
    : 'text-muted-foreground',
);
</script>

<template>
  <div
    class="flex w-[var(--pxd-similar-panel-width,440px)] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-md border border-border bg-background text-foreground shadow-lg"
    data-similar-panel
    :data-phase="state.phase"
    :style="{ maxHeight: `${maxHeight}px` }"
  >
    <header
      class="flex items-center gap-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
    >
      <div class="flex min-w-0 flex-1 flex-col">
        <strong class="text-[length:var(--pxd-font-section-title)]">{{
          t('similarSearch.title')
        }}</strong>
        <span
          v-if="state.sourceName"
          class="truncate text-[length:var(--pxd-font-caption)] text-muted-foreground"
          >{{ t('similarSearch.source', { name: state.sourceName }) }}</span
        >
      </div>
      <Button
        size="icon-sm"
        variant="ghost"
        data-similar-close
        :aria-label="t('similarSearch.close')"
        :title="t('similarSearch.close')"
        @click="emit('close')"
        ><X
      /></Button>
    </header>

    <div
      v-if="state.draft && !editorOpen"
      class="flex items-center gap-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)]"
      data-similar-summary
    >
      <span
        class="min-w-0 flex-1 truncate text-[length:var(--pxd-font-caption)] text-muted-foreground"
        :title="draftSummary"
        >{{ draftSummary }}</span
      >
      <Button size="sm" variant="ghost" data-similar-edit @click="editorOpen = true">{{
        t('similarSearch.editDraft')
      }}</Button>
    </div>

    <!-- 與側邊欄相同的捲軸；Root 本身是 flex 欄，Viewport 才拿得到被壓縮後的高度 -->
    <ScrollAreaRoot
      v-if="(state.draft && editorOpen) || droppedLabels.length > 0"
      class="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      data-similar-scroll
    >
      <ScrollAreaViewport class="min-h-0 w-full flex-1">
        <div class="px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]">
          <SimilarDraftEditor
            v-if="state.draft && editorOpen"
            :draft="state.draft"
            :version="version"
            :disabled="running"
            :translate-line="translateLine"
            @update="(update) => emit('update-draft', update)"
          />
          <div
            v-if="droppedLabels.length > 0"
            class="mt-[var(--pxd-space-sm)] flex flex-col gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
            data-similar-dropped
          >
            <p class="m-0">
              {{ t('similarSearch.dropped', { count: String(droppedLabels.length) }) }}
            </p>
            <ul class="m-0 list-disc pl-4">
              <li
                v-for="(label, index) in droppedLabels"
                :key="index"
                class="truncate"
                :title="label"
              >
                {{ label }}
              </li>
            </ul>
          </div>
        </div>
      </ScrollAreaViewport>
      <ScrollBar />
      <ScrollAreaCorner />
    </ScrollAreaRoot>

    <nav
      v-if="tabs.length > 0"
      class="flex flex-wrap items-center gap-[var(--pxd-space-xs)] border-t border-border px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
      data-similar-tabs
    >
      <Button
        v-for="tab in tabs"
        :key="tab.key"
        size="sm"
        variant="ghost"
        :data-similar-tab="tab.key"
        :aria-pressed="state.activeKey === tab.key"
        @click="emit('activate', tab.key)"
      >
        {{ tabLabel(tab) }}
        <span v-if="tab.total !== undefined" class="ml-1 opacity-70">{{
          t('similarSearch.total', { total: `${tab.total}${tab.inexact ? '+' : ''}` })
        }}</span>
      </Button>
      <div
        v-if="state.priceOrderAvailable && hasSimilarityBatch"
        class="inline-flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
        data-similar-sort
      >
        <span class="text-muted-foreground">{{ t('similarSearch.sort') }}</span>
        <Button
          v-for="mode in SIMILAR_SORT_MODES"
          :key="mode"
          size="sm"
          variant="ghost"
          :data-similar-sort-mode="mode"
          :title="t(`similarSearch.sort.${mode}Title` as I18nKey)"
          :aria-pressed="state.sortMode === mode"
          :disabled="running"
          @click="emit('set-sort-mode', mode)"
          >{{ t(`similarSearch.sort.${mode}` as I18nKey) }}</Button
        >
      </div>
    </nav>

    <footer
      class="flex flex-wrap items-center gap-[var(--pxd-space-sm)] border-t border-border px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
    >
      <span
        class="min-w-0 flex-1 text-[length:var(--pxd-font-caption)]"
        :class="statusTone"
        data-similar-status
        >{{ statusText }}</span
      >
      <Button
        v-if="state.draft && editorOpen && canCollapseEditor"
        size="sm"
        variant="ghost"
        data-similar-collapse
        @click="editorOpen = false"
        >{{ t('similarSearch.collapseDraft') }}</Button
      >
      <Button
        v-if="hasResults || running"
        size="sm"
        variant="outline"
        data-similar-back
        @click="emit('back')"
        >{{ t('similarSearch.backToMySearch') }}</Button
      >
      <Button
        size="sm"
        data-similar-start
        :disabled="running || !state.draft"
        @click="emit('start')"
        >{{
          hasResults || state.phase === 'done'
            ? t('similarSearch.restart')
            : t('similarSearch.start')
        }}</Button
      >
    </footer>
  </div>
</template>
