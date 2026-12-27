<script setup lang="ts">
/**
 * 賣家面板裡的一個倉庫分頁：名稱與件數、複製搜尋字串、前往都在同一行；
 * 按名稱往下展開物品清單與搜尋字串，不蓋住其他倉庫。
 */
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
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
import BoardCurrencyAmount from '@/components/result-board/BoardCurrencyAmount.vue';
import {
  entryNameLines,
  entryTitle,
  rarityColour,
  rarityHeaderClass,
} from '@/components/result-board/result-board-format';
import { useStashSectionView, type StashSection } from '@/components/result-board/stash-section';
import { t } from '@/utils/i18n';
import { requestResultTranslation } from '@/utils/market-result-translation-request';
import type { BoardEntry } from '@/utils/result-board/board-entry';
import type { OfficialSellerStripView } from '@/components/result-board/workspace/views';
import { useResultBoardWorkspace } from './overlay-context';

const props = defineProps<{
  group: StashSection;
  view: OfficialSellerStripView;
  isPicked: (entry: BoardEntry) => boolean;
}>();

const { items } = useResultBoardWorkspace();
const isOpen = shallowRef(false);
const itemsListRef = useTemplateRef<HTMLElement>('itemsList');

watch(
  [itemsListRef, () => props.group.entries],
  ([list]) => {
    if (list) requestResultTranslation(list);
  },
  { flush: 'post' },
);

const { copiedKey, handleCopy, parts, pickedCount, tabBusy, tabVisited, warnings } =
  useStashSectionView({
    group: () => props.group,
    marks: () => props.view.marks,
    isPicked: () => props.isPicked,
    travelStates: () => props.view.travelStates,
    stashCopy: items.stashCopy,
  });

/** 倉庫常直接用數字命名，加引號才不會和件數連在一起看 */
const label = computed(() =>
  props.group.stashName
    ? t('resultBoard.stash.quoted', { name: props.group.stashName })
    : t('resultBoard.stash.unknown'),
);

const countLabel = computed(() => {
  const { allSold, instantBuyoutCount: count } = props.group;
  if (allSold) return t('common.sold');
  return pickedCount.value === count
    ? t('resultBoard.seller.countCompact', { count })
    : t('resultBoard.sellerRank.pickedCount', { picked: pickedCount.value, count });
});

const copyLabel = computed(() =>
  copiedKey.value === 'single'
    ? t('resultBoard.regex.copiedShort')
    : t('resultBoard.regex.copyShort'),
);

function pickGroup(): void {
  items.togglePickedGroup(
    props.group.entries
      .filter((entry) => entry.instantBuyout && !isSold(entry))
      .map((entry) => entry.id),
  );
}

function isSold(entry: BoardEntry): boolean {
  return props.view.marks[entry.id] === 'sold';
}

function coordsText({ stash }: BoardEntry): string {
  return stash?.x === undefined || stash.y === undefined ? '' : `(${stash.x + 1}, ${stash.y + 1})`;
}
</script>

<template>
  <div
    class="flex flex-col gap-[var(--pxd-space-xs)]"
    :class="group.allSold ? 'opacity-60' : ''"
    data-board-strip-stash-group
    :data-board-stash-name="group.stashName ?? ''"
    :data-board-stash-visited="tabVisited ? '' : undefined"
  >
    <div class="flex items-center gap-[var(--pxd-space-xs)]">
      <Checkbox
        :model-value="group.pickState"
        :disabled="group.instantBuyoutCount === 0"
        :aria-label="t('resultBoard.stash.toggleAll')"
        data-board-strip-stash-pick
        @update:model-value="pickGroup()"
      />
      <button
        type="button"
        class="m-0 flex h-[var(--control-height-sm)] min-w-0 flex-1 cursor-pointer items-center gap-[var(--pxd-space-xs)] border-0 bg-transparent px-[var(--pxd-space-xs)] text-left text-[length:inherit] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        :aria-expanded="isOpen"
        :title="`${label}\n${t('resultBoard.officialFilter.pickItems')}`"
        data-board-strip-pick-toggle
        @click="isOpen = !isOpen"
      >
        <span class="min-w-0 truncate font-medium text-foreground">{{ label }}</span>
        <span class="shrink-0 tabular-nums">{{ countLabel }}</span>
        <Check
          v-if="tabVisited && !group.allSold"
          class="size-[var(--control-icon-sm)] shrink-0 text-primary"
          role="img"
          :aria-label="t('resultBoard.mark.visited')"
          data-board-strip-stash-visited
        />
        <component
          :is="isOpen ? ChevronUp : ChevronDown"
          class="ml-auto size-[var(--control-icon-sm)] shrink-0"
        />
      </button>
      <Button
        v-if="parts.length === 1"
        variant="ghost"
        size="icon-sm"
        class="shrink-0"
        :title="`${copyLabel}\n${t('resultBoard.regex.hint')}`"
        :aria-label="copyLabel"
        data-board-strip-copy-regex
        @click="handleCopy(parts[0], 'single')"
      >
        <Check v-if="copiedKey === 'single'" class="text-primary" />
        <Copy v-else />
      </Button>
      <Button
        v-if="group.instantBuyoutCount > 0"
        :variant="tabVisited ? 'secondary' : 'default'"
        size="sm"
        class="shrink-0"
        :disabled="tabBusy"
        :title="t('resultBoard.stash.travelTabTitle')"
        data-board-strip-stash-travel
        @click="items.travelEntries(group.entries)"
      >
        <Loader2 v-if="tabBusy" class="animate-spin" />
        <Home v-else />
        {{ t('resultBoard.stash.travelShort') }}
      </Button>
    </div>

    <!-- 字串太長而分段時，每一段都要複製一次 -->
    <div v-if="parts.length > 1" class="flex flex-wrap gap-[var(--pxd-space-xs)]">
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
    </div>
    <p
      v-if="group.regex && parts.length === 0"
      class="m-0 text-[length:var(--pxd-font-micro)] text-muted-foreground"
      data-board-strip-regex-empty
    >
      {{ t('resultBoard.regex.empty') }}
    </p>
    <ul
      v-if="warnings.length > 0"
      class="m-0 flex list-none flex-col gap-[var(--pxd-space-xs)] p-0 text-[length:var(--pxd-font-micro)] text-status-warning"
      data-board-strip-regex-warnings
    >
      <li
        v-for="(warning, index) in warnings"
        :key="index"
        class="flex items-start gap-[var(--pxd-space-xs)]"
      >
        <TriangleAlert class="size-[var(--control-icon-sm)] shrink-0" />
        <span>{{ warning }}</span>
      </li>
    </ul>

    <template v-if="isOpen">
      <ul
        ref="itemsList"
        class="m-0 flex list-none flex-col gap-[var(--pxd-space-xs)] p-0"
        data-board-strip-items
      >
        <li
          v-for="entry in group.entries"
          :key="entry.id"
          class="flex items-center gap-[var(--pxd-space-sm)]"
          :class="isPicked(entry) ? '' : 'opacity-55'"
          :data-board-strip-item-id="entry.id"
        >
          <Checkbox
            :model-value="isPicked(entry)"
            :disabled="!entry.instantBuyout || isSold(entry)"
            :aria-label="t('resultBoard.seller.pick')"
            data-board-strip-item-pick
            @update:model-value="items.togglePicked(entry)"
          />
          <div class="flex min-w-0 flex-1 flex-col">
            <span
              class="truncate font-medium"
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
              class="flex items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-micro)] tabular-nums text-muted-foreground"
            >
              <BoardCurrencyAmount
                v-if="entry.price"
                :amount="entry.price.amount"
                :currency="entry.price.currency"
                :currencies="view.currencies"
                class="text-foreground"
              />
              <span v-if="coordsText(entry)">{{ coordsText(entry) }}</span>
              <span v-if="isSold(entry)" class="text-destructive">{{ t('common.sold') }}</span>
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            class="shrink-0"
            :title="t('resultBoard.action.locate')"
            :aria-label="t('resultBoard.action.locate')"
            data-board-strip-item-locate
            @click="items.locate(entry.id)"
          >
            <Crosshair />
          </Button>
        </li>
      </ul>
      <button
        v-for="(part, index) in parts"
        :key="index"
        type="button"
        class="m-0 w-full cursor-pointer break-all rounded-sm border border-solid border-border bg-muted/50 px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-left font-mono text-[length:var(--pxd-font-micro)] text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        :title="t('resultBoard.regex.copy')"
        data-board-strip-regex-preview
        @click="handleCopy(part, `preview-${index}`)"
      >
        {{ part }}
      </button>
    </template>
  </div>
</template>
