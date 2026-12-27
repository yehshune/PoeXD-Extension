<script lang="ts">
/** at-least：至少此階；exact：只找此階；extend：從已選階級延伸成範圍（Shift） */
export type TierPickIntent = 'at-least' | 'exact' | 'extend';
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { Check } from '@lucide/vue';
import { t } from '@/utils/i18n';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import {
  getTierLadderBound,
  getTierParts,
  getTierValues,
  parseTierTagParts,
  type TierDropdownItemSpec,
} from '@/utils/tier-slot-registry';
import { getAtLeastBound, type TierBound } from '@/utils/tier-bound';

type TierScrollRow =
  | {
      kind: 'header';
      id: string;
      label: string;
    }
  | {
      kind: 'tier';
      id: string;
      item: TierDropdownItemSpec;
      tierCode: string;
      tierLevel: string;
      min: string;
      max: string;
      hasValues: boolean;
      /** 點這一列會填入的那一側 */
      bound: TierBound;
      separator: string;
      title: string;
    };

const { items, selectedIds } = defineProps<{
  items: readonly TierDropdownItemSpec[];
  selectedIds: ReadonlySet<string>;
}>();

const emit = defineEmits<{
  pick: [item: TierDropdownItemSpec, intent: TierPickIntent];
}>();

const rows = computed<readonly TierScrollRow[]>(() => {
  const result: TierScrollRow[] = [];
  const ladderBound = getTierLadderBound(items);
  for (const item of items) {
    if (item.type === 'header') {
      result.push({ kind: 'header', id: item.id, label: item.label });
    } else if (item.type === 'tier') {
      const { tag } = getTierParts(item);
      const { tier, level } = tag ? parseTierTagParts(tag) : { tier: item.label, level: '' };
      const { min, max } = getTierValues(item);
      const hasValues = Boolean(min || max);
      const bound = getAtLeastBound({ min, max }, ladderBound);
      let title = t('tierDropdown.tierSelectTitle');
      if (hasValues) {
        title =
          bound === 'max'
            ? t('tierDropdown.atLeastMaxTitle', { max })
            : t('tierDropdown.atLeastMinTitle', { min });
      }
      result.push({
        kind: 'tier',
        id: item.id,
        item,
        tierCode: tier,
        tierLevel: level.replace(/[()]/g, ''),
        min,
        max,
        hasValues,
        bound,
        separator: min.startsWith('-') ? '~' : '–',
        title,
      });
    }
  }
  return result;
});

/**
 * 選單項目以鍵盤選取時，會在 keydown 期間另外觸發一次不帶 shiftKey 的 click，
 * 因此先記下按鍵當下的 Shift。
 */
let isShiftKeydown = false;
let isExtending = false;

function onKeydownCapture(event: KeyboardEvent) {
  isShiftKeydown = event.shiftKey;
}

function onKeydownEnd() {
  isShiftKeydown = false;
}

function onClickCapture(event: MouseEvent) {
  isExtending = event.shiftKey || isShiftKeydown;
}

function onRowSelect(event: Event, item: TierDropdownItemSpec) {
  // 選單開關由上層決定：Shift 選第一階後要留著等第二階
  event.preventDefault();
  emit('pick', item, isExtending ? 'extend' : 'at-least');
}
</script>

<template>
  <div
    class="flex-1 min-h-0 overflow-y-auto pxd-scrollbar flex flex-col p-0.5 pr-1.5"
    @keydown.capture="onKeydownCapture"
    @keydown="onKeydownEnd"
    @click.capture="onClickCapture"
  >
    <template v-for="row in rows" :key="row.id">
      <!-- 一般靜態狀態列 (例如無可用類別提示，繼承一般 menu item 尺寸) -->
      <DropdownMenuItem
        v-if="row.kind === 'header'"
        size="sm"
        disabled
        class="shrink-0 justify-center cursor-default text-muted-foreground data-[disabled]:opacity-90 font-normal select-none"
      >
        {{ row.label }}
      </DropdownMenuItem>

      <!-- 階級列：整列只有一個主要動作（至少此階），重點色標出會填入的數字 -->
      <DropdownMenuItem
        v-else
        size="sm"
        data-slot="tier-row"
        :data-tier-selected="selectedIds.has(row.id) ? 'true' : undefined"
        class="group shrink-0 gap-[var(--pxd-space-xs)] whitespace-nowrap tabular-nums focus:text-foreground"
        :class="
          selectedIds.has(row.id)
            ? 'bg-primary/15 hover:bg-primary/20 focus:bg-primary/20'
            : 'hover:bg-accent/50 focus:bg-accent/50'
        "
        :title="row.title"
        :aria-label="`${row.tierCode} ${row.tierLevel} ${row.title}`"
        @select="onRowSelect($event, row.item)"
      >
        <span class="min-w-[28px] shrink-0 font-medium">{{ row.tierCode }}</span>
        <span
          v-if="row.tierLevel"
          class="min-w-[36px] shrink-0 text-[length:var(--pxd-font-caption)] text-muted-foreground"
          >{{ row.tierLevel }}</span
        >

        <template v-if="row.hasValues">
          <!-- 次要動作：平時隱藏但保留寬度，避免滑過時版面跳動；鍵盤以 Shift+Enter 選已選的階級達成 -->
          <button
            type="button"
            tabindex="-1"
            data-tier-action="exact"
            class="ml-auto shrink-0 cursor-pointer rounded-sm border border-border/60 bg-transparent px-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-accent-foreground group-hover:opacity-100 group-focus:opacity-100"
            :title="t('tierDropdown.exactTitle', { min: row.min, max: row.max })"
            @click.stop="emit('pick', row.item, 'exact')"
          >
            {{ t('tierDropdown.exact') }}
          </button>
          <span
            data-slot="tier-range"
            class="min-w-[72px] shrink-0 text-right text-muted-foreground"
          >
            <template v-if="row.min === row.max">
              <span data-slot="tier-threshold" class="font-medium text-primary">{{ row.min }}</span>
            </template>
            <template v-else>
              <span
                :data-slot="row.bound === 'min' ? 'tier-threshold' : undefined"
                :class="row.bound === 'min' && 'font-medium text-primary'"
                >{{ row.min }}</span
              >
              {{ row.separator }}
              <span
                :data-slot="row.bound === 'max' ? 'tier-threshold' : undefined"
                :class="row.bound === 'max' && 'font-medium text-primary'"
                >{{ row.max }}</span
              >
            </template>
          </span>
        </template>
        <Check
          class="size-3.5 shrink-0 text-primary"
          :class="[selectedIds.has(row.id) ? '' : 'invisible', !row.hasValues && 'ml-auto']"
          aria-hidden="true"
        />
      </DropdownMenuItem>
    </template>
  </div>
</template>
