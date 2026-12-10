<script setup lang="ts">
import { computed } from 'vue';
import {
  readTradeItemModLines,
  resolveTradeItemTypeLine,
  unwrapItemMarkup,
} from '@/utils/trade-item-mods';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';

/** 展開的物品內容：依官方物品 JSON 列出名稱、物品等級與各類詞綴（原始語系） */
const props = defineProps<{ record: SaleRecord }>();

const name = computed(() =>
  typeof props.record.item.name === 'string' ? unwrapItemMarkup(props.record.item.name) : '',
);
const typeLine = computed(() => resolveTradeItemTypeLine(props.record.item));
const itemLevel = computed(() =>
  typeof props.record.item.ilvl === 'number' ? props.record.item.ilvl : undefined,
);
const groups = computed(() => {
  const lines = readTradeItemModLines(props.record.item as Record<string, unknown>);
  const order: string[] = [];
  const byCategory = new Map<string, string[]>();
  for (const line of lines) {
    if (!byCategory.has(line.category)) {
      order.push(line.category);
      byCategory.set(line.category, []);
    }
    byCategory.get(line.category)!.push(line.text);
  }
  return order.map((category) => ({ category, lines: byCategory.get(category)! }));
});
</script>

<template>
  <div
    data-ma-item-card
    class="flex flex-col gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)]"
  >
    <div class="flex items-baseline gap-[var(--pxd-space-md)]">
      <span v-if="name" class="font-semibold">{{ name }}</span>
      <span class="text-muted-foreground">{{ typeLine }}</span>
      <span v-if="itemLevel !== undefined" class="tabular-nums text-muted-foreground"
        >iLvl {{ itemLevel }}</span
      >
      <span v-if="record.item.corrupted === true" class="text-destructive">Corrupted</span>
    </div>
    <dl class="m-0 grid grid-cols-[96px_minmax(0,1fr)] gap-x-[var(--pxd-space-md)] gap-y-[2px]">
      <template v-for="group in groups" :key="group.category">
        <dt class="text-muted-foreground">{{ group.category }}</dt>
        <dd class="m-0">
          <div v-for="(line, index) in group.lines" :key="index">{{ line }}</div>
        </dd>
      </template>
    </dl>
  </div>
</template>
