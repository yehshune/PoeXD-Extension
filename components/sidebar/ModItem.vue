<script setup lang="ts">
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import type { ModGroup, ModTier } from './types';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { ChevronRight, Lock, Plus, Search } from '@lucide/vue';
import { t } from '@/utils/i18n';
import { formatAffixDisplayText } from '@/utils/affix-lexicon';
import {
  dispatchModTagClick,
  formatMatchedModTagsKey,
  getModTagLabel,
  getModTagTone,
  omitImpliedModTags,
  orderDisplayModTags,
} from '@/utils/mod-tag-catalog';
import { formatMutexConflictList } from '@/utils/mod-mutex';
import {
  formatTierValueLines,
  getFirstOfficialId,
  hasAnyOfficialId,
  omitLeadingValuePlaceholder,
  isPartialCompoundIds,
  isTierLockedByItemLevelMax,
} from './utils';
import { useSharedResizeObserver } from './composables/useSharedResizeObserver';
import { useFilterAffixListContext } from './filter-affix-context';

/** +N 尚未渲染時的預估寬度（px），渲染後改用實際寬度校正 */
const OVERFLOW_CHIP_ESTIMATED_WIDTH = 26;
/** 子像素寬度誤差容忍（px） */
const SUBPIXEL_TOLERANCE = 0.5;

interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileHighlightRegex(rawQuery: string | undefined): RegExp | null {
  const query = rawQuery?.trim() ?? '';
  if (!query) return null;
  const tokens = query
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;
  const pattern = tokens.map(escapeRegExp).join('|');
  if (!pattern) return null;
  try {
    return new RegExp(pattern, 'gi');
  } catch {
    return null;
  }
}

function splitHighlightSegments(rawText: string, regex: RegExp | null): HighlightSegment[] {
  const text = formatAffixDisplayText(rawText);
  if (!text) return [];
  if (!regex) return [{ text, highlighted: false }];

  const segments: HighlightSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(regex)) {
    if (match[0].length === 0) continue;
    const matchIndex = match.index ?? 0;
    if (matchIndex > lastIndex) {
      segments.push({
        text: text.slice(lastIndex, matchIndex),
        highlighted: false,
      });
    }
    segments.push({
      text: match[0],
      highlighted: true,
    });
    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({
      text: text.slice(lastIndex),
      highlighted: false,
    });
  }

  return segments.length > 0 ? segments : [{ text, highlighted: false }];
}

const {
  mod,
  affinity,
  isExpanded = false,
  isSelected = false,
  demoHighlighted = false,
  mutexConflictLabels,
} = defineProps<{
  mod: ModGroup;
  affinity: string;
  isExpanded?: boolean;
  isSelected?: boolean;
  demoHighlighted?: boolean;
  /** 與目前已加入的哪些前後綴互斥（只做提示，不影響加入） */
  mutexConflictLabels?: readonly string[];
}>();

const affixContext = useFilterAffixListContext();
const effectiveSearchQuery = affixContext.searchQuery;
const effectiveItemLevelMax = affixContext.itemLevelMax;
const effectiveShowModTags = affixContext.showModTags;
const highlightRegex = computed(() => compileHighlightRegex(effectiveSearchQuery.value));

const isPartialIds = computed(() => isPartialCompoundIds(mod.ids));

/** 數值已在右側獨立一欄，名稱不重複顯示句首的 `#` */
const affixName = computed(() => omitLeadingValuePlaceholder(mod.displayTemplate || mod.key));

const modNameSegments = computed(() =>
  isPartialIds.value ? [] : splitHighlightSegments(affixName.value, highlightRegex.value),
);

const modSubLines = computed(() => {
  if (!isPartialIds.value) return [];
  const raw = affixName.value;
  return raw.split('|||||').map((part, idx) => ({
    segments: splitHighlightSegments(part.trim(), highlightRegex.value),
    hasId: Boolean(mod.ids?.[idx]),
  }));
});

/** 階級資料由弱到強排列；畫面上最高階在最上面，index 保留原始位置供選取使用 */
const tierRows = computed(() =>
  isExpanded && mod.tiers
    ? mod.tiers
        .map((tier, index) => ({
          tier,
          index,
          segments: splitHighlightSegments(tier.displayKey || tier.key, highlightRegex.value),
        }))
        .reverse()
    : [],
);

const primaryOfficialId = computed(() => getFirstOfficialId(mod));

const hasOfficialId = computed(() => hasAnyOfficialId(mod));

const tierHasOfficialId = (tier: ModTier) => hasAnyOfficialId(tier) || hasOfficialId.value;

const isTierItemLevelLocked = (tier: ModTier) => {
  return isTierLockedByItemLevelMax(tier.level, effectiveItemLevelMax.value);
};

const isTierSelectable = (tier: ModTier) => {
  return tierHasOfficialId(tier) && !isTierItemLevelLocked(tier);
};

const isTierRowSelected = (tier: ModTier, idx: number) => {
  if (isTierItemLevelLocked(tier)) return false;
  return affixContext.isTierSelected(idx, mod, affinity);
};

/** 目前選定的最低門檻：在範圍內，且弱一階不在範圍內 */
const isTierThreshold = (tier: ModTier, idx: number) =>
  isTierRowSelected(tier, idx) &&
  (idx === 0 || !affixContext.isTierSelected(idx - 1, mod, affinity));

/** 物品等級上限內最高階的數值，不展開就能比較詞綴 */
const bestTier = computed(() => {
  const index = mod.tiers?.findLastIndex((tier) => !isTierItemLevelLocked(tier)) ?? -1;
  if (index === -1) return null;
  const tier = mod.tiers[index];
  const lines = formatTierValueLines(mod.key, tier);
  if (!lines.some(Boolean)) return null;
  return {
    lines,
    title: t('modItem.bestTierTitle', {
      tier: affixContext.getTierNumber(tier, index, mod),
      count: mod.tiers.length,
    }),
  };
});

const getTierSelectTitle = (tier: ModTier) => {
  if (isTierItemLevelLocked(tier)) {
    return t('modItem.selectTier.itemLevelTooHigh', {
      level: tier.level,
      max: effectiveItemLevelMax.value ?? '',
    });
  }
  return tierHasOfficialId(tier) ? t('modItem.selectTier.title') : t('modItem.select.unsupported');
};

const handleToggleExpand = () => {
  affixContext.toggleExpand(mod.id);
};

const handleToggleSelect = () => {
  if (!hasOfficialId.value) return;
  affixContext.toggleSelect(mod, affinity);
};

const handleToggleTierSelect = (tier: ModTier, idx: number) => {
  if (!isTierSelectable(tier)) return;
  affixContext.toggleTierSelect(mod, tier, idx, affinity);
};

/** 整條或部分子行沒有官方 ID，無法靠勾選完整加入 */
const needsSearchBox = computed(() => !hasOfficialId.value || isPartialIds.value);

// 分成兩個字串 computed：內容沒變時不觸發這一列重繪
const existingNoteText = computed(() => affixContext.getExistingNote(mod.id, affinity)?.text ?? '');
const existingNoteTitle = computed(
  () => affixContext.getExistingNote(mod.id, affinity)?.title ?? '',
);

const handleToggleTag = (tag: string) => {
  affixContext.toggleTag(tag);
};

const handleToggleExcludeTag = (tag: string) => {
  affixContext.toggleExcludeTag(tag);
};

const resolveTierNumber = (tier: ModTier, idx: number): number => {
  return affixContext.getTierNumber(tier, idx, mod);
};

const allDisplayTags = computed(() => orderDisplayModTags(mod.tags));
const selectedTagSet = affixContext.selectedTagSet;
const excludedTagSet = affixContext.excludedTagSet;
const relevantSelectedTagsKey = computed(() =>
  formatMatchedModTagsKey(allDisplayTags.value, selectedTagSet.value),
);
const relevantExcludedTagsKey = computed(() =>
  formatMatchedModTagsKey(allDisplayTags.value, excludedTagSet.value),
);
/** 內容不變時沿用同一個陣列，避免切換不相干的標籤也觸發重新量測 */
const inlineDisplayTags = computed<string[]>((previous) => {
  const tags = omitImpliedModTags(
    allDisplayTags.value,
    (tag) => isTagActive(tag) || isTagExcluded(tag),
  );
  return previous?.join() === tags.join() ? previous : tags;
});
const isTagActive = (tag: string) => selectedTagSet.value.has(tag);
const isTagExcluded = (tag: string) => excludedTagSet.value.has(tag);
const handleTagClick = (event: MouseEvent, tag: string) => {
  dispatchModTagClick(event, tag, handleToggleTag, handleToggleExcludeTag);
};

// 未展開時同行標籤的 +N 計數：依實際寬度推算放得下幾顆，其餘交由 CSS 換行裁切
const showInlineTags = computed(
  () => effectiveShowModTags.value && !isExpanded && allDisplayTags.value.length > 0,
);
const mainZoneRef = useTemplateRef<HTMLElement>('mainZoneRef');
const inlineTagsRef = useTemplateRef<HTMLElement>('inlineTagsRef');
const overflowChipRef = useTemplateRef<HTMLElement>('overflowChipRef');
const hiddenTagCount = shallowRef(0);

let lastObservedWidth = -1;
let measureToken = 0;

const measureHiddenTags = () => {
  const token = ++measureToken;
  const container = inlineTagsRef.value;
  const chips = container
    ? Array.from(container.querySelectorAll<HTMLElement>('[data-mod-tag]'))
    : [];
  if (!container || chips.length === 0) {
    hiddenTagCount.value = 0;
    return;
  }
  const firstChipRect = chips[0].getBoundingClientRect();
  // 元件仍在 display: none（例如彈窗尚未顯示）時略過，等顯示觸發 ResizeObserver 再算
  if (firstChipRect.width === 0 && firstChipRect.height === 0) {
    hiddenTagCount.value = 0;
    return;
  }

  const gap = parseFloat(getComputedStyle(chips[0]).marginLeft) || 0;
  const chipWidths = chips.map((chip) => chip.getBoundingClientRect().width + gap);
  const overflowChip = overflowChipRef.value;
  const overflowGap = overflowChip
    ? parseFloat(getComputedStyle(overflowChip).marginLeft) || gap
    : gap;
  const overflowWidth = overflowChip
    ? overflowChip.getBoundingClientRect().width + overflowGap
    : OVERFLOW_CHIP_ESTIMATED_WIDTH + overflowGap;
  // 可用寬度 = 標籤區 + 目前已顯示的 +N（以不含 +N 為基準重新計算，避免放大視窗後卡在舊狀態）
  const available = container.getBoundingClientRect().width + (overflowChip ? overflowWidth : 0);
  const total = chipWidths.reduce((sum, w) => sum + w, 0);
  if (total <= available + SUBPIXEL_TOLERANCE) {
    hiddenTagCount.value = 0;
    return;
  }
  const limit = available - overflowWidth;
  let used = 0;
  let fitCount = 0;
  for (const width of chipWidths) {
    if (used + width > limit) break;
    used += width;
    fitCount++;
  }
  const nextHidden = chips.length - fitCount;
  hiddenTagCount.value = nextHidden;

  // 單次校正：+N 渲染後對齊實際被 CSS 換行裁切的顆數，避免誤差且絕不遞迴
  if (nextHidden > 0) {
    void nextTick(() => {
      if (token !== measureToken) return;
      const el = inlineTagsRef.value;
      if (!el) return;
      const box = el.getBoundingClientRect();
      if (box.height === 0) return;
      const currentChips = Array.from(el.querySelectorAll<HTMLElement>('[data-mod-tag]'));
      const clipped = currentChips.filter(
        (chip) => chip.getBoundingClientRect().top >= box.bottom - 1,
      ).length;
      if (clipped > 0) {
        hiddenTagCount.value = clipped;
      }
    });
  }
};

// 僅在顯示行內標籤且寬度實際變動時重算：無標籤／展開／關閉標籤時自動解除觀察，且忽略長詞綴折行造成的高度變化
const observedMainZoneRef = computed(() => (showInlineTags.value ? mainZoneRef.value : null));
useSharedResizeObserver(observedMainZoneRef, (entry) => {
  const width = entry.contentRect.width;
  if (Math.abs(width - lastObservedWidth) < SUBPIXEL_TOLERANCE) return;
  lastObservedWidth = width;
  measureHiddenTags();
});
watch(
  () =>
    [
      showInlineTags.value,
      inlineDisplayTags.value,
      relevantSelectedTagsKey.value,
      relevantExcludedTagsKey.value,
    ] as const,
  ([inline], prev) => {
    if (!inline) {
      lastObservedWidth = -1;
      hiddenTagCount.value = 0;
      return;
    }
    // 首次顯示或由隱藏轉顯示時交由 useSharedResizeObserver 的首次回呼量測，避免同步 reflow 重複觸發
    if (!prev?.[0] && typeof ResizeObserver !== 'undefined') return;
    measureHiddenTags();
  },
  { immediate: true, flush: 'post' },
);

const hiddenTagsTitle = computed(() => {
  const count = hiddenTagCount.value;
  if (count <= 0) return '';
  const labels = inlineDisplayTags.value.slice(-count).map((tag) => getModTagLabel(tag));
  return t('modItem.hiddenTagsTitle', {
    count,
    tags: labels.join(t('common.listSeparator')),
  });
});

const hasMutexConflict = computed(
  () => Array.isArray(mutexConflictLabels) && mutexConflictLabels.length > 0,
);
const selectTitle = computed(() => {
  if (!hasOfficialId.value) return t('modItem.select.unsupported');
  if (!hasMutexConflict.value) return t('modItem.select.title');
  return t('modItem.badge.mutexTitle', { mods: formatMutexConflictList(mutexConflictLabels!) });
});
</script>

<template>
  <div
    class="mod-item-container border-b border-border/60 bg-transparent"
    :id="'mod_container_' + mod.id"
    :data-mod-id="mod.id"
    :data-mod-official-id="primaryOfficialId"
  >
    <!-- 最上層詞綴行 -->
    <div
      class="mod-row group/mod-row relative flex items-stretch justify-between p-0 box-border transition-colors duration-100"
      :data-mutex-conflict="hasMutexConflict ? 'true' : undefined"
      :class="
        demoHighlighted
          ? 'bg-accent'
          : isSelected
            ? 'bg-muted hover:bg-accent'
            : 'bg-transparent hover:bg-accent'
      "
    >
      <!-- 左側選取區 -->
      <div
        class="mod-select-zone flex items-center justify-center py-[var(--pxd-space-xs)] px-[var(--pxd-space-sm)] shrink-0"
        :class="hasOfficialId ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'"
        :title="selectTitle"
        @click="handleToggleSelect"
      >
        <Checkbox
          :model-value="isSelected"
          :disabled="!hasOfficialId"
          :aria-label="hasOfficialId ? t('modItem.select.aria') : t('modItem.select.unsupported')"
          :title="selectTitle"
          @click.stop
          @update:model-value="handleToggleSelect"
        />
      </div>

      <!-- 中央詞綴標題展開區 + 同行標籤：未展開時單列裁切並以 +N 提示隱藏數量；展開時空間夠就同行，不夠才靠右換行 -->
      <div
        ref="mainZoneRef"
        class="mod-main-zone flex flex-1 items-center min-w-0 pr-[var(--pxd-space-xs)] cursor-pointer"
        :class="isExpanded ? 'flex-wrap' : ''"
        @click.stop="handleToggleExpand"
      >
        <!-- 單行列高（含底線）等於 --control-height-default，隨介面縮放與密度變動；多行詞綴沿用同樣的上下留白 -->
        <button
          type="button"
          class="mod-content-action mod-name-section appearance-none box-border border-0 bg-transparent m-0 p-0 [font:inherit] text-inherit cursor-pointer flex flex-[0_1_auto] items-center min-w-0 text-left gap-[var(--pxd-space-sm)] py-[calc((var(--control-height-default,32px)-1px-var(--pxd-font-body)*1.25)/2)] pl-[var(--pxd-space-sm)] pr-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          data-mod-action="toggle-expand"
          :aria-expanded="isExpanded"
          @click.stop="handleToggleExpand"
        >
          <span
            class="expand-arrow inline-flex text-muted-foreground group-hover/mod-row:text-accent-foreground transition-transform duration-150 shrink-0"
            :class="isExpanded ? 'rotate-90' : ''"
            aria-hidden="true"
          >
            <ChevronRight class="size-[var(--control-icon-sm,14px)]" />
          </span>
          <span
            v-if="isPartialIds"
            class="mod-name text-[length:var(--pxd-font-body)] text-foreground group-hover/mod-row:text-accent-foreground break-all leading-[1.25]"
          >
            <span
              v-for="(line, lineIdx) in modSubLines"
              :key="lineIdx"
              class="block"
              :data-subline-index="lineIdx"
              :data-subline-has-id="line.hasId ? 'true' : 'false'"
            >
              <template v-for="(segment, idx) in line.segments" :key="idx"
                ><mark v-if="segment.highlighted" class="mod-search-highlight">{{
                  segment.text
                }}</mark
                ><template v-else>{{ segment.text }}</template></template
              >
              <span
                v-if="!line.hasId"
                class="no-official-id-badge ml-[var(--pxd-space-xs)] inline-flex items-center px-1.5 py-0.5 rounded-[var(--radius-sm)] text-[length:var(--pxd-font-micro)] text-status-warning bg-status-warning/10 border border-status-warning/25 shrink-0 select-none align-middle"
                :title="t('modItem.badge.noOfficialIdTitle')"
                data-badge="no-official-id"
              >
                {{ t('modItem.badge.noOfficialId') }}
              </span>
            </span>
          </span>
          <span
            v-else
            class="mod-name text-[length:var(--pxd-font-body)] text-foreground group-hover/mod-row:text-accent-foreground break-all whitespace-pre-line leading-[1.25]"
            ><template v-for="(segment, idx) in modNameSegments" :key="idx"
              ><mark v-if="segment.highlighted" class="mod-search-highlight">{{
                segment.text
              }}</mark
              ><template v-else>{{ segment.text }}</template></template
            ></span
          >
          <span
            v-if="!hasOfficialId"
            class="no-official-id-badge ml-[var(--pxd-space-xs)] inline-flex items-center px-1.5 py-0.5 rounded-[var(--radius-sm)] text-[length:var(--pxd-font-micro)] text-status-warning bg-status-warning/10 border border-status-warning/25 shrink-0 select-none align-middle"
            :title="t('modItem.badge.noOfficialIdTitle')"
            data-badge="no-official-id"
          >
            {{ t('modItem.badge.noOfficialId') }}
          </span>
        </button>
        <span
          v-if="existingNoteText"
          data-existing-note
          class="shrink-0 whitespace-nowrap px-1 text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground group-hover/mod-row:text-accent-foreground"
          :title="existingNoteTitle"
          >{{ existingNoteText }}</span
        >

        <!-- 未展開時在同行剩餘空間顯示放得下的標籤；w-0 哨兵確保連第一顆放不下也不會半截裁切，tabindex=-1 避免鍵盤聚焦到被裁切隱藏的按鈕 -->
        <div
          v-if="showInlineTags"
          ref="inlineTagsRef"
          class="mod-tags-inline flex @max-[54em]:hidden flex-[1_1_0%] min-w-0 h-[calc(var(--pxd-font-micro)+7px)] overflow-hidden flex-wrap justify-end items-start content-start gap-y-2"
          data-mod-tags
          data-mod-tags-inline
        >
          <span class="w-0 h-[calc(var(--pxd-font-micro)+7px)] shrink-0" aria-hidden="true" />
          <button
            v-for="tag in inlineDisplayTags"
            :key="tag"
            type="button"
            tabindex="-1"
            class="pxd-mod-tag-chip is-plain ml-1 inline-flex h-[calc(var(--pxd-font-micro)+7px)] shrink-0 items-center whitespace-nowrap rounded-sm border px-1 text-[length:var(--pxd-font-micro)] leading-none transition-colors select-none cursor-pointer"
            :data-mod-tag="tag"
            :data-mod-tag-tone="getModTagTone(tag)"
            :data-active="isTagActive(tag) ? 'true' : undefined"
            :data-excluded="isTagExcluded(tag) ? 'true' : undefined"
            :title="t('modItem.tagFilterTitle', { tag: getModTagLabel(tag) })"
            @click.stop="handleTagClick($event, tag)"
            @contextmenu.stop.prevent="handleToggleExcludeTag(tag)"
          >
            <span v-if="isTagExcluded(tag)" class="mr-0.5 leading-none">−</span
            >{{ getModTagLabel(tag) }}
          </button>
        </div>
        <!-- 有標籤被裁切時固定顯示 +N（即使一顆都放不下也會出現），點擊展開完整顯示 -->
        <button
          v-if="showInlineTags && hiddenTagCount > 0"
          ref="overflowChipRef"
          type="button"
          class="pxd-mod-tag-chip is-plain mod-tags-overflow ml-1 inline-flex @max-[54em]:hidden h-[calc(var(--pxd-font-micro)+7px)] shrink-0 items-center whitespace-nowrap rounded-sm border px-1.5 text-[length:var(--pxd-font-micro)] leading-none tabular-nums transition-colors select-none cursor-pointer"
          data-mod-tags-overflow
          :aria-label="hiddenTagsTitle"
          :title="hiddenTagsTitle"
          @click.stop="handleToggleExpand"
        >
          +{{ hiddenTagCount }}
        </button>

        <!-- 展開時完整顯示標籤：與詞綴同行放得下就同行，放不下整組換到下一行並靠右 -->
        <div
          v-if="effectiveShowModTags && isExpanded && allDisplayTags.length > 0"
          class="mod-tags-expanded flex flex-[1_1_auto] max-w-full flex-wrap justify-end items-center gap-1 py-[var(--pxd-space-xs)] pl-[var(--pxd-space-sm)]"
          data-mod-tags
          data-mod-tags-expanded
        >
          <button
            v-for="tag in allDisplayTags"
            :key="tag"
            type="button"
            class="pxd-mod-tag-chip is-plain inline-flex h-[calc(var(--pxd-font-micro)+7px)] items-center whitespace-nowrap rounded-sm border px-1.5 text-[length:var(--pxd-font-micro)] leading-none transition-colors select-none cursor-pointer"
            :data-mod-tag="tag"
            :data-mod-tag-tone="getModTagTone(tag)"
            :data-active="isTagActive(tag) ? 'true' : undefined"
            :data-excluded="isTagExcluded(tag) ? 'true' : undefined"
            :title="t('modItem.tagFilterTitle', { tag: getModTagLabel(tag) })"
            @click.stop="handleTagClick($event, tag)"
            @contextmenu.stop.prevent="handleToggleExcludeTag(tag)"
          >
            <span v-if="isTagExcluded(tag)" class="mr-0.5 leading-none">−</span
            >{{ getModTagLabel(tag) }}
          </button>
        </div>
      </div>

      <!-- 最高階數值：固定欄寬，與欄位標題對齊 -->
      <div
        class="mod-best-tier flex w-[7em] shrink-0 flex-col justify-center py-[var(--pxd-space-xs)] text-right text-[length:var(--pxd-font-secondary)] leading-[1.35] tabular-nums text-foreground group-hover/mod-row:text-accent-foreground"
        :title="bestTier?.title"
      >
        <span v-for="(line, lineIdx) in bestTier?.lines" :key="lineIdx" class="min-h-[1.35em]">{{
          line
        }}</span>
      </div>

      <!-- 右側固定留白，與欄位標題對齊；沒有官方 ID 時放「填入搜尋」 -->
      <div class="mod-row-trailing relative w-[var(--control-height-default,32px)] shrink-0">
        <Button
          v-if="needsSearchBox"
          type="button"
          variant="ghost"
          size="icon-sm"
          data-mod-action="fill-search"
          class="absolute right-0 top-1/2 -translate-y-1/2 text-muted-foreground hover:bg-primary/15 hover:text-primary group-hover/mod-row:text-accent-foreground"
          :aria-label="t('modItem.actions.fillSearchTitle')"
          :title="t('modItem.actions.fillSearchTitle')"
          @click.stop="affixContext.fillSearchBox(mod)"
        >
          <Search class="size-[var(--control-icon-sm,14px)]" />
        </Button>
      </div>
    </div>

    <!-- 展開的 Tier 清單 -->
    <div
      v-if="isExpanded"
      class="mod-tiers-list pb-[var(--pxd-space-sm)] pl-[calc(var(--checkbox-size,18px)+var(--pxd-space-sm)*2)] bg-transparent"
    >
      <!-- 點一階就是「至少此階」：門檻以上以同一條主色邊線連起來 -->
      <div
        v-for="{ tier, index, segments } in tierRows"
        :key="index"
        class="tier-row group/tier-row relative flex min-h-[var(--control-height-sm,28px)] items-stretch justify-between gap-[var(--pxd-space-sm)] border-l-2 pr-[var(--pxd-space-sm)] transition-colors duration-100"
        :data-item-level-locked="isTierItemLevelLocked(tier) ? 'true' : undefined"
        :data-tier-in-range="isTierRowSelected(tier, index) ? 'true' : undefined"
        :data-tier-threshold="isTierThreshold(tier, index) ? 'true' : undefined"
        :title="getTierSelectTitle(tier)"
        :class="[
          isTierSelectable(tier) ? 'cursor-pointer' : 'cursor-not-allowed opacity-60',
          isTierRowSelected(tier, index) ? 'border-l-primary' : 'border-l-border',
          isTierThreshold(tier, index)
            ? 'bg-primary/15 hover:bg-accent'
            : 'bg-transparent hover:bg-accent',
        ]"
        @click="handleToggleTierSelect(tier, index)"
      >
        <!-- 不另外綁 click：滑鼠與鍵盤觸發都冒泡到 .tier-row，只處理一次 -->
        <button
          type="button"
          class="tier-content-section appearance-none m-0 border-0 bg-transparent p-0 [font:inherit] text-inherit text-left flex min-w-0 flex-1 cursor-[inherit] items-center py-[var(--pxd-space-xs)] pl-[var(--pxd-space-sm)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          data-mod-action="select-tier"
          :disabled="!isTierSelectable(tier)"
          :aria-pressed="isTierThreshold(tier, index)"
          :aria-label="
            isTierSelectable(tier)
              ? `${t('modItem.selectTier.aria', { tier: resolveTierNumber(tier, index) })} ${formatAffixDisplayText(tier.displayKey || tier.key)}`
              : getTierSelectTitle(tier)
          "
        >
          <span
            class="tier-rank inline-flex items-center min-w-[30px] pr-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] tabular-nums shrink-0"
            :class="
              isTierRowSelected(tier, index)
                ? 'text-primary group-hover/tier-row:text-accent-foreground'
                : 'text-muted-foreground group-hover/tier-row:text-accent-foreground'
            "
            >T{{ resolveTierNumber(tier, index) }}</span
          >
          <span
            class="tier-level text-[length:var(--pxd-font-caption)] tabular-nums text-muted-foreground group-hover/tier-row:text-accent-foreground w-[var(--pxd-mod-tier-level-width)] shrink-0"
            >Lv.{{ tier.level }}</span
          >
          <span
            class="tier-desc text-[length:var(--pxd-font-secondary)] group-hover/tier-row:text-accent-foreground flex-1 break-all whitespace-pre-line leading-[1.25]"
            :class="isTierRowSelected(tier, index) ? 'text-foreground' : 'text-muted-foreground'"
            ><template v-for="(segment, segIdx) in segments" :key="segIdx"
              ><mark v-if="segment.highlighted" class="mod-search-highlight">{{
                segment.text
              }}</mark
              ><template v-else>{{ segment.text }}</template></template
            ></span
          >
          <span
            v-if="isTierThreshold(tier, index)"
            class="tier-threshold-label shrink-0 pl-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-primary group-hover/tier-row:text-accent-foreground"
            >{{ t('modItem.tierThreshold') }}</span
          >
        </button>
        <Button
          v-if="!isTierItemLevelLocked(tier) && !tierHasOfficialId(tier)"
          type="button"
          variant="link"
          size="sm"
          data-mod-action="fill-search-tier"
          class="h-full shrink-0 border-0 p-0 text-[length:var(--pxd-font-micro)] font-medium text-accent-foreground opacity-0 shadow-none hover:text-accent-foreground/85 focus-visible:opacity-100 group-hover/tier-row:opacity-100"
          :title="t('modItem.actions.fillSearchTitle')"
          @click.stop="affixContext.fillSearchBox(mod, tier)"
        >
          <Search class="size-[var(--control-icon-sm,12px)]" />
          <span>{{ t('modItem.actions.fillSearch') }}</span>
        </Button>
        <span
          v-else-if="isTierItemLevelLocked(tier)"
          class="tier-locked-indicator flex items-center text-muted-foreground group-hover/tier-row:text-accent-foreground shrink-0"
          data-tier-lock-icon="item-level"
          :title="getTierSelectTitle(tier)"
        >
          <Lock class="size-[var(--control-icon-sm,12px)]" />
        </span>
      </div>
      <Button
        v-if="isSelected"
        type="button"
        variant="ghost"
        size="sm"
        data-mod-action="add-again"
        class="mt-[var(--pxd-space-xs)] font-normal text-muted-foreground"
        :title="t('modItem.actions.addAgainTitle')"
        @click.stop="affixContext.addAgain(mod, affinity)"
      >
        <Plus class="size-[var(--control-icon-sm,14px)]" />
        {{ t('modItem.actions.addAgain') }}
      </Button>
    </div>
  </div>
</template>

<style scoped>
:deep(.mod-search-highlight) {
  background-color: color-mix(in srgb, var(--primary) 22%, transparent);
  color: inherit !important;
  font-weight: 600;
  padding: 0 2px;
  border-radius: var(--radius-sm);
}
</style>
