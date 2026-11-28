<script setup lang="ts">
import { computed, ref, watch, type PropType } from 'vue';
import {
  ArrowLeft,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  Loader2,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Search,
  Square,
  Trash2,
  X,
  ZoomIn,
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
  ScrollAreaCorner,
  ScrollAreaRoot,
  ScrollAreaViewport,
  ScrollBar,
} from '@/components/ui/scroll-area';
import { PREVIEW_TAG_CLASS } from '@/components/sidebar/item-preview/preview-classes';
import { t, type I18nKey } from '@/utils/i18n';
import {
  SIMILAR_RUN_LIMITS,
  SIMILAR_SORT_MODES,
  type SimilarBaseCurrency,
  type SimilarSearchDraft,
  type SimilarSortMode,
} from '@/utils/similar-item-search';
import type { PoeVersion } from '@/utils/trade-context';
import { resolveFilterOptionLabel } from '@/utils/trade-label-resolver';
import type { SimilarSessionState } from '@/entrypoints/content/logic/similar-search-session';
import type { SimilarSidebarPosition } from '@/entrypoints/content/logic/similar-search-panel-host';
import SimilarDraftEditor from './SimilarDraftEditor.vue';
import SimilarDroppedNotice from './SimilarDroppedNotice.vue';
import SimilarParetoChart from './SimilarParetoChart.vue';
import {
  droppedStatLabels,
  tabsOf,
  type DraftLineTranslator,
  type SimilarTabView,
} from './draft-rows';

/**
 * 找相似面板（ADR-0020）：可拖曳／貼靠浮動視窗，涵蓋來源摘要、草稿編輯、進度、批次分頁、彙整排序與清除結果。
 * 狀態都來自工作階段；這裡只把使用者的操作轉成事件。
 */
const props = defineProps({
  state: { type: Object as PropType<SimilarSessionState>, required: true },
  version: { type: String as PropType<PoeVersion>, default: 'poe1' },
  homeKey: { type: String, required: true },
  /** 依擺放位置算出的可用高度；內容超過時在面板內捲動 */
  maxHeight: { type: Number, default: 640 },
  /** 是否已由使用者拖離預設側邊欄停靠位置 */
  detached: { type: Boolean, default: false },
  /** 是否正在拖曳中 */
  dragging: { type: Boolean, default: false },
  /** 目前側邊欄停靠方向，用於決定歸位圖示方向 */
  sidebarPosition: {
    type: String as PropType<SimilarSidebarPosition>,
    default: 'right',
  },
  /** 共用詞綴行翻譯器；未載入或英文語系時為 undefined，保留原文 */
  translateLine: {
    type: Function as PropType<DraftLineTranslator>,
    default: undefined,
  },
});

const emit = defineEmits<{
  'update-draft': [update: (draft: SimilarSearchDraft) => SimilarSearchDraft];
  'reset-draft': [];
  start: [];
  'search-deeper': [];
  stop: [];
  activate: [key: string];
  'set-sort-mode': [mode: SimilarSortMode];
  'locate-result': [id: string];
  back: [];
  close: [];
  'drag-start': [event: PointerEvent];
  redock: [];
}>();

const running = computed(() => props.state.phase === 'running');
const hasResults = computed(() => props.state.batches.length > 0);
const hasSimilarityBatch = computed(() =>
  props.state.batches.some((batch) => batch.kind === 'similarity'),
);
const isViewingSimilarity = computed(() => props.state.activeKey === 'similarity');
const canCollapseEditor = computed(
  () => hasResults.value || running.value || props.state.phase === 'done',
);
/** 開始後收起成精簡模式，使用者可以在同一個位置展開調整或再次收起 */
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
const homeTab = computed(() => tabs.value.find((tab) => tab.kind === 'home'));
const batchTabs = computed(() => tabs.value.filter((tab) => tab.kind !== 'home'));
const droppedLabels = computed(() =>
  droppedStatLabels(props.state.dropped, props.state.draft, props.translateLine),
);

const scopeTagText = computed(() => {
  const draft = props.state.draft;
  if (!draft) return '';
  if (draft.scope === 'base' && draft.baseType) return draft.baseType;
  return resolveFilterOptionLabel(draft.category, 'category', props.version);
});

const statusTagText = computed(() => {
  const status = props.state.draft?.status;
  if (!status) return '';
  return resolveFilterOptionLabel(status, 'status', props.version);
});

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

const progressPercent = computed(() => {
  if (!running.value) return 0;
  const step = props.state.progress?.search ?? 0;
  const max = props.state.progress?.maxSearches ?? SIMILAR_RUN_LIMITS.searches;
  return Math.min(100, Math.max(15, Math.round((step / Math.max(1, max)) * 100)));
});

function formatPriceCap(priceMax: number, currency?: SimilarBaseCurrency): string {
  const unit = currency === 'exalted' ? 'e' : 'c';
  return `${priceMax}${unit}`;
}

function tabLabel(tab: SimilarTabView): string {
  if (tab.kind === 'relaxed') return t('similarSearch.tab.relaxed', { n: String(tab.index ?? 1) });
  if (tab.kind === 'staircase') {
    return tab.priceMax !== undefined
      ? t('similarSearch.tab.staircaseCap', {
          cap: formatPriceCap(tab.priceMax, tab.priceCurrency),
        })
      : t('similarSearch.tab.staircase', { n: String(tab.index ?? 1) });
  }
  if (tab.kind === 'deeper') {
    if (tab.priceMax !== undefined) {
      return t('similarSearch.tab.deeperCap', {
        cap: formatPriceCap(tab.priceMax, tab.priceCurrency),
      });
    }
    if (tab.priceMin !== undefined) {
      return t('similarSearch.tab.deeperMin', {
        min: formatPriceCap(tab.priceMin, tab.priceCurrency),
      });
    }
    return t('similarSearch.tab.deeper', { n: String(tab.index ?? 1) });
  }
  return t(`similarSearch.tab.${tab.kind}` as I18nKey);
}

const statusText = computed(() => {
  const { progress, phase, reason, replaced } = props.state;
  if (replaced) return t('similarSearch.replaced');
  if (phase === 'running') {
    if (progress) {
      return t(`similarSearch.progress.${progress.phase}` as I18nKey, {
        search: String(progress.search),
        max: String(progress.maxSearches),
      });
    }
    return t('similarSearch.progress.preparing');
  }
  if (phase !== 'done' || !reason) return '';
  if (!hasResults.value && reason !== 'rate-limited' && reason !== 'error' && reason !== 'aborted')
    return t('similarSearch.noResults');
  return t(`similarSearch.reason.${reason}` as I18nKey);
});

const statusTone = computed(() =>
  props.state.phase === 'done' &&
  (props.state.reason === 'rate-limited' || props.state.reason === 'error')
    ? 'text-destructive'
    : 'text-muted-foreground',
);

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('button, input, a'));
}

function handleHeaderPointerDown(event: PointerEvent): void {
  if (isInteractiveTarget(event.target)) return;
  emit('drag-start', event);
}

function handleHeaderDblClick(event: MouseEvent): void {
  if (!props.detached || isInteractiveTarget(event.target)) return;
  emit('redock');
}
</script>

<template>
  <div
    class="flex w-[var(--pxd-similar-panel-width,440px)] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-md border border-border/80 bg-background text-foreground shadow-2xl transition-[border-color,box-shadow] duration-150"
    :class="dragging ? 'border-primary/60 ring-1 ring-primary/30' : ''"
    data-similar-panel
    :data-phase="state.phase"
    :data-detached="detached ? 'true' : 'false'"
    :data-compact="!editorOpen && canCollapseEditor ? 'true' : 'false'"
    :style="{ maxHeight: `${maxHeight}px` }"
  >
    <!-- 可拖曳標題列：來源名稱、目前範圍／販售狀態標籤、一鍵歸位與關閉 -->
    <header
      data-similar-drag-handle
      class="flex shrink-0 select-none touch-none items-center gap-[var(--pxd-space-sm)] border-b border-border/60 bg-muted/30 px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
      :class="dragging ? 'cursor-grabbing' : 'cursor-grab'"
      :title="
        detached ? t('similarSearch.dragHandleDetachedTitle') : t('similarSearch.dragHandleTitle')
      "
      @pointerdown="handleHeaderPointerDown"
      @dblclick="handleHeaderDblClick"
    >
      <GripHorizontal
        class="size-[var(--control-icon-sm)] shrink-0 text-muted-foreground/60"
        aria-hidden="true"
      />
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <div class="flex min-w-0 items-center gap-[var(--pxd-space-xs)]">
          <strong
            class="shrink-0 text-[length:var(--pxd-font-section-title)] font-bold tracking-[0.5px]"
            >{{ t('similarSearch.title') }}</strong
          >
          <span
            v-if="scopeTagText"
            data-similar-scope-tag
            :class="PREVIEW_TAG_CLASS.secondary"
            :title="scopeTagText"
            >{{ scopeTagText }}</span
          >
          <span
            v-if="statusTagText"
            data-similar-status-tag
            :class="PREVIEW_TAG_CLASS.muted"
            :title="statusTagText"
            >{{ statusTagText }}</span
          >
        </div>
        <span
          v-if="state.sourceName"
          class="truncate text-[length:var(--pxd-font-caption)] text-muted-foreground"
          :title="state.sourceName"
          >{{ t('similarSearch.source', { name: state.sourceName }) }}</span
        >
      </div>
      <div class="flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
        <Button
          v-if="detached"
          size="icon-sm"
          variant="ghost"
          class="opacity-75 hover:opacity-100"
          data-similar-redock
          :aria-label="t('similarSearch.redock')"
          :title="t('similarSearch.redock')"
          @click="emit('redock')"
        >
          <PanelLeft v-if="sidebarPosition === 'left'" aria-hidden="true" />
          <PanelRight v-else aria-hidden="true" />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          class="opacity-75 hover:opacity-100"
          data-similar-close
          :aria-label="t('similarSearch.close')"
          :title="t('similarSearch.close')"
          @click="emit('close')"
          ><X aria-hidden="true"
        /></Button>
      </div>
    </header>

    <!-- 固定同位摘要與展開／收起條件列（避免展開在上方、收起跳到底部） -->
    <div
      v-if="state.draft && canCollapseEditor"
      class="flex shrink-0 items-center gap-[var(--pxd-space-sm)] border-b border-border/60 bg-muted/20 px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)]"
      data-similar-summary
    >
      <span
        class="min-w-0 flex-1 truncate text-[length:var(--pxd-font-caption)] text-muted-foreground"
        :title="draftSummary"
        >{{ draftSummary }}</span
      >
      <Button
        v-if="!editorOpen"
        size="sm"
        variant="ghost"
        class="shrink-0"
        data-similar-edit
        @click="editorOpen = true"
      >
        <ChevronDown aria-hidden="true" />
        {{ t('similarSearch.editDraft') }}
      </Button>
      <Button
        v-else
        size="sm"
        variant="ghost"
        class="shrink-0"
        data-similar-collapse
        @click="editorOpen = false"
      >
        <ChevronUp aria-hidden="true" />
        {{ t('similarSearch.collapseDraft') }}
      </Button>
    </div>

    <!-- 與側邊欄相同的捲軸；Root 本身是 flex 欄，Viewport 才拿得到被壓縮後的高度 -->
    <ScrollAreaRoot
      v-if="(state.draft && editorOpen) || (!editorOpen && droppedLabels.length > 0)"
      class="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      data-similar-scroll
    >
      <ScrollAreaViewport class="min-h-0 w-full flex-1">
        <div class="p-[var(--pxd-space-md)]">
          <SimilarDraftEditor
            v-if="state.draft && editorOpen"
            :draft="state.draft"
            :version="version"
            :disabled="running"
            :can-reset="state.draftModified"
            :tier-drop-suggestions="state.tierDropSuggestions"
            :translate-line="translateLine"
            @update="(update) => emit('update-draft', update)"
            @reset="emit('reset-draft')"
          />
          <SimilarDroppedNotice
            v-if="!editorOpen && droppedLabels.length > 0"
            data-similar-dropped
            :title="t('similarSearch.dropped', { count: String(droppedLabels.length) })"
            :labels="droppedLabels"
          />
        </div>
      </ScrollAreaViewport>
      <ScrollBar />
      <ScrollAreaCorner />
    </ScrollAreaRoot>

    <!-- 結果批次切換與彙整排序（明確分層，消除作用域混淆） -->
    <section v-if="tabs.length > 0" class="flex shrink-0 flex-col border-t border-border/60">
      <nav
        class="flex flex-wrap items-center gap-[var(--pxd-space-xs)] px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
        data-similar-tabs
      >
        <Button
          v-if="homeTab"
          size="sm"
          :variant="state.activeKey === homeTab.key ? 'default' : 'secondary'"
          :data-similar-tab="homeTab.key"
          :aria-pressed="state.activeKey === homeTab.key"
          :title="t('similarSearch.tab.homeTitle')"
          @click="emit('activate', homeTab.key)"
        >
          <ArrowLeft aria-hidden="true" />
          {{ tabLabel(homeTab) }}
        </Button>
        <span
          v-if="homeTab && batchTabs.length > 0"
          class="mx-[var(--pxd-space-xs)] h-[var(--control-icon-default)] w-px shrink-0 bg-border/60"
          aria-hidden="true"
        />
        <Button
          v-for="tab in batchTabs"
          :key="tab.key"
          size="sm"
          :variant="state.activeKey === tab.key ? 'default' : 'secondary'"
          :data-similar-tab="tab.key"
          :aria-pressed="state.activeKey === tab.key"
          @click="emit('activate', tab.key)"
        >
          {{ tabLabel(tab) }}
          <span v-if="tab.total !== undefined" class="opacity-75 tabular-nums">{{
            t('similarSearch.total', { total: `${tab.total}${tab.inexact ? '+' : ''}` })
          }}</span>
        </Button>
      </nav>

      <!-- 2D 價格 vs 相似度 Pareto 前緣散佈圖 -->
      <SimilarParetoChart
        v-if="state.paretoChart && hasSimilarityBatch"
        :chart="state.paretoChart"
        @locate="(id) => emit('locate-result', id)"
      />

      <!-- 彙整批次專屬排序列 -->
      <div
        v-if="state.priceOrderAvailable && hasSimilarityBatch"
        class="flex flex-wrap items-center justify-between gap-[var(--pxd-space-xs)] border-t border-border/40 bg-muted/20 px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] transition-opacity"
        :class="isViewingSimilarity ? '' : 'opacity-75'"
        :data-sort-scoped="isViewingSimilarity ? 'active' : 'inactive'"
        data-similar-sort
      >
        <span class="inline-flex items-center gap-[var(--pxd-space-xs)] text-muted-foreground">
          <ArrowUpDown class="size-[var(--control-icon-sm)] shrink-0" aria-hidden="true" />
          <span>{{ t('similarSearch.sortAggregated') }}</span>
        </span>
        <div
          class="inline-flex items-center gap-[var(--pxd-space-xs)] rounded-md border border-border/60 bg-background/60 p-[var(--pxd-space-xs)]"
        >
          <Button
            v-for="mode in SIMILAR_SORT_MODES"
            :key="mode"
            size="sm"
            variant="ghost"
            :data-similar-sort-mode="mode"
            :title="
              isViewingSimilarity
                ? t(`similarSearch.sort.${mode}Title` as I18nKey)
                : t('similarSearch.sortSwitchHint')
            "
            :aria-pressed="state.sortMode === mode"
            :disabled="running"
            @click="emit('set-sort-mode', mode)"
            >{{ t(`similarSearch.sort.${mode}` as I18nKey) }}</Button
          >
        </div>
      </div>
    </section>

    <!-- 底部狀態列與動作鈕 -->
    <footer class="relative flex shrink-0 flex-col border-t border-border/60 bg-muted/15">
      <!-- 搜尋中步驟進度條 -->
      <div
        v-if="running"
        class="h-0.5 w-full overflow-hidden bg-muted"
        data-similar-progress-bar
        aria-hidden="true"
      >
        <div
          class="h-full bg-primary transition-[width] duration-200 ease-out"
          :style="{ width: `${progressPercent}%` }"
        />
      </div>

      <div
        class="flex flex-wrap items-center gap-[var(--pxd-space-sm)] px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
      >
        <span
          class="inline-flex min-w-0 flex-1 items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
          :class="statusTone"
          data-similar-status
        >
          <Loader2
            v-if="running"
            class="size-[var(--control-icon-sm)] shrink-0 animate-spin text-primary"
            aria-hidden="true"
          />
          <span class="truncate" :title="statusText">{{ statusText }}</span>
        </span>

        <Button
          v-if="running"
          size="sm"
          variant="outline"
          data-similar-stop
          :title="t('similarSearch.stopTitle')"
          @click="emit('stop')"
        >
          <Square class="fill-current" aria-hidden="true" />
          {{ t('similarSearch.stop') }}
        </Button>

        <Button
          v-else-if="hasResults"
          size="sm"
          variant="outline"
          data-similar-back
          :title="t('similarSearch.clearResultsTitle')"
          @click="emit('back')"
        >
          <Trash2 aria-hidden="true" />
          {{ t('similarSearch.clearResults') }}
        </Button>

        <Button
          v-if="!running && state.phase === 'done' && state.canSearchDeeper"
          size="sm"
          variant="secondary"
          data-similar-deeper
          :title="t('similarSearch.searchDeeperTitle')"
          @click="emit('search-deeper')"
        >
          <ZoomIn aria-hidden="true" />
          {{ t('similarSearch.searchDeeper') }}
        </Button>

        <Button
          size="sm"
          data-similar-start
          :disabled="running || !state.draft"
          @click="emit('start')"
        >
          <RefreshCw v-if="hasResults || state.phase === 'done'" aria-hidden="true" />
          <Search v-else aria-hidden="true" />
          {{
            hasResults || state.phase === 'done'
              ? t('similarSearch.restart')
              : t('similarSearch.start')
          }}
        </Button>
      </div>
    </footer>
  </div>
</template>
