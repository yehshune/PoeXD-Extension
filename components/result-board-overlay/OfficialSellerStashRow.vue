<script setup lang="ts">
/**
 * 官方頁內嵌賣家工作帶中的單一倉庫分頁列：
 * 採細線分隔、件數與狀態清晰對齊，提供「挑選物品」「複製搜尋字串（含本地已複製回饋）」「前往此分頁（官方 API 自動切頁）」連貫動線。
 */
import { computed, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  Home,
  Loader2,
  TriangleAlert,
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import BoardCurrencyAmount from '@/components/sidebar/result-board/BoardCurrencyAmount.vue';
import {
  entryNameLines,
  entryTitle,
  rarityColour,
  rarityHeaderClass,
} from '@/components/sidebar/result-board/result-board-format';
import type { StashSection } from '@/components/sidebar/result-board/stash-section';
import type { TravelStateMap } from '@/entrypoints/content/logic/result-board-runtime';
import { t } from '@/utils/i18n';
import { requestResultTranslation } from '@/utils/market-result-translation-request';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import type { BoardMark, CurrencyDisplay } from '@/utils/result-board/board-session';

const COPY_FEEDBACK_MS = 1_500;

const { group, currencies, marks, isPicked, travelStates, multiTab } = defineProps<{
  group: StashSection;
  currencies: Readonly<Record<string, CurrencyDisplay>>;
  marks: Readonly<Record<string, BoardMark>>;
  isPicked: (entry: BoardEntry) => boolean;
  travelStates: TravelStateMap;
  /** 同賣家有多個倉庫分頁時顯示「前往分頁」，單分頁顯示「前往藏身處」 */
  multiTab: boolean;
}>();

const emit = defineEmits<{
  pick: [entry: BoardEntry];
  pickGroup: [entries: readonly BoardEntry[]];
  locate: [id: string];
  copyRegex: [text: string];
  travelGroup: [entries: readonly BoardEntry[]];
}>();

const isItemsOpen = shallowRef(false);
const isRegexOpen = shallowRef(false);
const copiedKey = shallowRef<string | null>(null);
const itemsListRef = useTemplateRef<HTMLElement>('itemsList');
let copyTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  [itemsListRef, () => group.entries],
  ([list]) => {
    if (list) requestResultTranslation(list);
  },
  { flush: 'post' },
);

onUnmounted(() => {
  if (copyTimer) clearTimeout(copyTimer);
});

function handleCopy(text: string, key: string): void {
  emit('copyRegex', text);
  copiedKey.value = key;
  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copiedKey.value = null;
  }, COPY_FEEDBACK_MS);
}

const parts = computed(() => group.regex?.parts ?? []);

const pickedCount = computed(
  () =>
    group.entries.filter(
      (entry) => entry.instantBuyout && marks[entry.id] !== 'sold' && isPicked(entry),
    ).length,
);

const tabBusy = computed(() => group.entries.some((entry) => Boolean(travelStates[entry.id])));
const tabVisited = computed(() => group.entries.some((entry) => marks[entry.id] === 'visited'));

const warnings = computed(() => {
  const regex = group.regex;
  if (!regex) return [];
  return [
    regex.ambiguousIds.length > 0
      ? t('resultBoard.regex.ambiguous', { count: regex.ambiguousIds.length })
      : '',
    regex.unpricedIds.length > 0
      ? t('resultBoard.regex.unpriced', { count: regex.unpricedIds.length })
      : '',
    regex.tooLongIds.length > 0
      ? t('resultBoard.regex.tooLong', { count: regex.tooLongIds.length })
      : '',
  ].filter(Boolean);
});

function coordsText(entry: BoardEntry): string {
  const stash = entry.stash;
  if (stash?.x === undefined || stash.y === undefined) return '';
  return `(${stash.x + 1}, ${stash.y + 1})`;
}
</script>

<template>
  <div
    class="flex flex-col gap-[var(--pxd-space-xs)] py-[var(--pxd-space-xs)]"
    :class="group.allSold ? 'opacity-60' : ''"
    data-board-strip-stash-group
    :data-board-stash-name="group.stashName ?? ''"
    :data-board-stash-visited="tabVisited ? '' : undefined"
  >
    <div class="flex flex-wrap items-center gap-[var(--pxd-space-sm)]">
      <Checkbox
        v-if="group.instantBuyoutCount > 0"
        :model-value="group.pickState"
        :aria-label="t('resultBoard.stash.toggleAll')"
        data-board-strip-stash-pick
        @update:model-value="emit('pickGroup', group.entries)"
      />

      <div class="flex min-w-0 flex-1 items-center gap-[var(--pxd-space-xs)]">
        <span
          class="shrink-0 font-semibold tabular-nums text-[length:var(--pxd-font-caption)] text-foreground"
        >
          {{ pickedCount }}/{{ group.instantBuyoutCount }}
        </span>
        <span
          class="min-w-0 truncate text-[length:var(--pxd-font-caption)] font-medium text-foreground/90"
        >
          {{
            group.stashName
              ? t('resultBoard.stash.tab', { name: group.stashName })
              : t('resultBoard.stash.unknown')
          }}
        </span>
        <span
          v-if="group.allSold"
          class="shrink-0 text-[length:var(--pxd-font-micro)] text-destructive"
        >
          {{ t('common.sold') }}
        </span>
        <span
          v-else-if="tabVisited"
          class="shrink-0 text-[length:var(--pxd-font-micro)] text-primary"
          data-board-strip-stash-visited
        >
          {{ t('resultBoard.mark.visited') }}
        </span>
      </div>

      <div class="flex shrink-0 flex-wrap items-center gap-[var(--pxd-space-xs)]">
        <Button
          variant="ghost"
          size="sm"
          class="text-muted-foreground"
          :aria-expanded="isItemsOpen"
          data-board-strip-pick-toggle
          @click="isItemsOpen = !isItemsOpen"
        >
          {{ t('resultBoard.officialFilter.pickItems') }}
          <ChevronUp v-if="isItemsOpen" />
          <ChevronDown v-else />
        </Button>

        <template v-if="group.regex">
          <Button
            v-if="parts.length === 1"
            variant="outline"
            size="sm"
            :title="t('resultBoard.regex.hint')"
            data-board-strip-copy-regex
            @click="handleCopy(parts[0], 'single')"
          >
            <Check v-if="copiedKey === 'single'" class="text-primary" />
            <Copy v-else />
            {{
              copiedKey === 'single'
                ? t('resultBoard.regex.copiedShort')
                : t('resultBoard.regex.copyShort')
            }}
          </Button>
          <template v-else-if="parts.length > 1">
            <Button
              v-for="(part, index) in parts"
              :key="index"
              variant="outline"
              size="sm"
              class="tabular-nums"
              :title="t('resultBoard.regex.hint')"
              :data-board-strip-copy-part="String(index)"
              @click="handleCopy(part, `part-${index}`)"
            >
              <Check v-if="copiedKey === `part-${index}`" class="text-primary" />
              <Copy v-else />
              {{ t('resultBoard.regex.part', { index: index + 1, count: parts.length }) }}
            </Button>
          </template>
          <Button
            v-if="parts.length > 0"
            variant="ghost"
            size="icon-sm"
            class="text-muted-foreground"
            :aria-expanded="isRegexOpen"
            :title="isRegexOpen ? t('resultBoard.regex.hide') : t('resultBoard.regex.show')"
            :aria-label="isRegexOpen ? t('resultBoard.regex.hide') : t('resultBoard.regex.show')"
            data-board-strip-regex-toggle
            @click="isRegexOpen = !isRegexOpen"
          >
            <ChevronUp v-if="isRegexOpen" />
            <ChevronDown v-else />
          </Button>
        </template>

        <Button
          v-if="group.instantBuyoutCount > 0"
          :variant="tabVisited ? 'secondary' : 'default'"
          size="sm"
          :disabled="tabBusy"
          :title="multiTab ? t('resultBoard.stash.travelTabTitle') : t('common.travelToHideout')"
          data-board-strip-stash-travel
          @click="emit('travelGroup', group.entries)"
        >
          <Loader2 v-if="tabBusy" class="animate-spin" />
          <Home v-else />
          {{ multiTab ? t('resultBoard.stash.travelTab') : t('common.travelToHideout') }}
        </Button>
      </div>
    </div>

    <p
      v-if="group.regex && parts.length === 0"
      class="m-0 text-[length:var(--pxd-font-micro)] text-muted-foreground"
      data-board-strip-regex-empty
    >
      {{ t('resultBoard.regex.empty') }}
    </p>

    <div
      v-if="isRegexOpen && parts.length > 0"
      class="flex flex-col gap-[var(--pxd-space-xs)]"
      data-board-strip-regex-preview
    >
      <button
        v-for="(part, index) in parts"
        :key="index"
        type="button"
        class="w-full cursor-pointer break-all rounded-sm border border-border bg-muted/50 px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-left font-mono text-[length:var(--pxd-font-micro)] text-foreground hover:bg-muted"
        :title="t('resultBoard.regex.copy')"
        @click="handleCopy(part, `preview-${index}`)"
      >
        {{ part }}
      </button>
    </div>

    <ul
      v-if="warnings.length > 0"
      class="m-0 flex list-none flex-col gap-[var(--pxd-space-xs)] p-0 text-[length:var(--pxd-font-micro)] text-status-warning"
      data-board-strip-regex-warnings
    >
      <li
        v-for="(warning, index) in warnings"
        :key="index"
        class="flex items-center gap-[var(--pxd-space-xs)]"
      >
        <TriangleAlert class="size-[var(--control-icon-sm)] shrink-0" />
        <span>{{ warning }}</span>
      </li>
    </ul>

    <ul
      v-if="isItemsOpen"
      ref="itemsList"
      class="m-0 flex list-none flex-col gap-[var(--pxd-space-xs)] border-t border-border/50 pt-[var(--pxd-space-xs)] p-0"
      data-board-strip-items
    >
      <li
        v-for="entry in group.entries"
        :key="entry.id"
        class="flex items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)]"
        :class="marks[entry.id] === 'sold' || !isPicked(entry) ? 'opacity-55' : ''"
        :data-board-strip-item-id="entry.id"
      >
        <Checkbox
          :model-value="isPicked(entry)"
          :disabled="!entry.instantBuyout || marks[entry.id] === 'sold'"
          :aria-label="t('resultBoard.seller.pick')"
          data-board-strip-item-pick
          @update:model-value="emit('pick', entry)"
        />
        <span
          class="min-w-0 flex-1 truncate font-medium"
          :class="rarityHeaderClass(entry)"
          :style="{ color: rarityColour(entry) }"
          :title="entryTitle(entry)"
        >
          <span
            v-for="(line, index) in entryNameLines(entry)"
            :key="index"
            class="item-popup__header-line"
            :class="{ 'ml-[0.35em]': index > 0 }"
            >{{ line }}</span
          >
        </span>
        <span
          v-if="coordsText(entry)"
          class="shrink-0 text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
        >
          {{ coordsText(entry) }}
        </span>
        <BoardCurrencyAmount
          v-if="entry.price"
          :amount="entry.price.amount"
          :currency="entry.price.currency"
          :currencies="currencies"
          class="shrink-0 text-[length:var(--pxd-font-micro)] text-foreground"
        />
        <span
          v-if="marks[entry.id] === 'sold'"
          class="shrink-0 text-[length:var(--pxd-font-micro)] text-destructive"
        >
          {{ t('common.sold') }}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          class="shrink-0 text-muted-foreground"
          :title="t('resultBoard.action.locate')"
          :aria-label="t('resultBoard.action.locate')"
          data-board-strip-item-locate
          @click="emit('locate', entry.id)"
        >
          <Crosshair />
        </Button>
      </li>
    </ul>
  </div>
</template>
