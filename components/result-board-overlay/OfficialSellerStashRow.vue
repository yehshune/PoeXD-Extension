<script setup lang="ts">
/**
 * 官方頁內嵌賣家工作帶中的單一倉庫分頁列：
 * 預設單行顯示（分頁全選勾選、分頁名與件數、展開挑選物品按鈕、一鍵複製 Regex），
 * 點選「挑選物品」後於內嵌帶內展開輕量勾選清單（零侵入官方結果卡）。
 */
import { computed, shallowRef } from 'vue';
import { ChevronDown, ChevronUp, Copy, Crosshair, TriangleAlert } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import BoardCurrencyAmount from '@/components/sidebar/result-board/BoardCurrencyAmount.vue';
import { entryTitle, rarityColour } from '@/components/sidebar/result-board/result-board-format';
import type { StashSection } from '@/components/sidebar/result-board/stash-section';
import { t } from '@/utils/i18n';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import type { BoardMark, CurrencyDisplay } from '@/utils/result-board/board-session';

const { group, currencies, marks, isPicked } = defineProps<{
  group: StashSection;
  currencies: Readonly<Record<string, CurrencyDisplay>>;
  marks: Readonly<Record<string, BoardMark>>;
  isPicked: (entry: BoardEntry) => boolean;
}>();

const emit = defineEmits<{
  pick: [entry: BoardEntry];
  pickGroup: [entries: readonly BoardEntry[]];
  locate: [id: string];
  copyRegex: [text: string];
}>();

const isItemsOpen = shallowRef(false);
const isRegexOpen = shallowRef(false);

const parts = computed(() => group.regex?.parts ?? []);

const pickedCount = computed(
  () =>
    group.entries.filter(
      (entry) => entry.instantBuyout && marks[entry.id] !== 'sold' && isPicked(entry),
    ).length,
);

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
    class="flex flex-col gap-[var(--pxd-space-xs)] rounded-sm border border-border/70 bg-background/50 px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)]"
    data-board-strip-stash-group
    :data-board-stash-name="group.stashName ?? ''"
  >
    <div class="flex flex-wrap items-center gap-[var(--pxd-space-sm)]">
      <Checkbox
        v-if="group.instantBuyoutCount > 0"
        :model-value="group.pickState"
        :aria-label="t('resultBoard.stash.toggleAll')"
        data-board-strip-stash-pick
        @update:model-value="emit('pickGroup', group.entries)"
      />
      <span
        class="min-w-0 flex-1 truncate text-[length:var(--pxd-font-caption)] font-medium text-foreground"
      >
        {{
          group.stashName
            ? t('resultBoard.stash.tab', { name: group.stashName })
            : t('resultBoard.stash.unknown')
        }}
        <span class="font-normal tabular-nums text-muted-foreground">
          ({{ pickedCount }}/{{ group.instantBuyoutCount }})
        </span>
      </span>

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
            @click="emit('copyRegex', parts[0])"
          >
            <Copy />
            {{ t('resultBoard.regex.copyShort') }}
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
              @click="emit('copyRegex', part)"
            >
              <Copy />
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
        @click="emit('copyRegex', part)"
      >
        {{ part }}
      </button>
    </div>

    <ul
      v-if="warnings.length > 0"
      class="m-0 flex list-none flex-col gap-0.5 p-0 text-[length:var(--pxd-font-micro)] text-warning"
      data-board-strip-regex-warnings
    >
      <li v-for="(warning, index) in warnings" :key="index" class="flex items-center gap-1">
        <TriangleAlert class="size-3.5 shrink-0" />
        <span>{{ warning }}</span>
      </li>
    </ul>

    <ul
      v-if="isItemsOpen"
      class="m-0 flex list-none flex-col gap-[var(--pxd-space-xs)] border-t border-border/60 pt-[var(--pxd-space-xs)] p-0"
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
          :style="{ color: rarityColour(entry) }"
          :title="entryTitle(entry)"
        >
          {{ entryTitle(entry) }}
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
