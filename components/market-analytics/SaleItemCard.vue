<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import { readTradeItemModLines } from '@/utils/trade-item-mods';

/** 展開的物品內容：依官方物品 JSON 列出名稱、物品等級與各類詞綴（依顯示語言翻譯） */
const props = defineProps<{ record: SaleRecord; localizer: SaleTextLocalizer }>();

const CATEGORY_LABELS = {
  enchant: 'marketAnalytics.item.category.enchant',
  scourge: 'marketAnalytics.item.category.scourge',
  rune: 'marketAnalytics.item.category.rune',
  implicit: 'marketAnalytics.item.category.implicit',
  fractured: 'marketAnalytics.item.category.fractured',
  explicit: 'marketAnalytics.item.category.explicit',
  crafted: 'marketAnalytics.item.category.crafted',
  crucible: 'marketAnalytics.item.category.crucible',
  desecrated: 'marketAnalytics.item.category.desecrated',
  mutated: 'marketAnalytics.item.category.mutated',
  utility: 'marketAnalytics.item.category.utility',
  sanctum: 'marketAnalytics.item.category.sanctum',
  veiled: 'marketAnalytics.item.category.veiled',
} as const;
const categoryLabel = (category: string) =>
  t(
    Object.hasOwn(CATEGORY_LABELS, category)
      ? CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS]
      : 'marketAnalytics.item.category.other',
  );

const title = computed(() => props.localizer.itemTitle(props.record.item));
const itemLevel = computed(() =>
  typeof props.record.item.ilvl === 'number' ? props.record.item.ilvl : undefined,
);
const groups = computed(() => {
  const lines = readTradeItemModLines(props.record.item as Record<string, unknown>);
  const byCategory = new Map<string, string[]>();
  for (const line of lines) {
    const list = byCategory.get(line.category) ?? [];
    list.push(props.localizer.modLine(line.text));
    byCategory.set(line.category, list);
  }
  return [...byCategory].map(([category, texts]) => ({
    category,
    label: categoryLabel(category),
    lines: texts,
  }));
});
</script>

<template>
  <div
    data-ma-item-card
    class="flex min-w-0 flex-col gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-secondary)]"
  >
    <div class="flex flex-wrap items-baseline gap-x-[var(--pxd-space-md)]">
      <span v-if="title.name" class="font-semibold">{{ title.name }}</span>
      <span class="text-muted-foreground">{{ title.typeLine }}</span>
      <span v-if="itemLevel !== undefined" class="tabular-nums text-muted-foreground">{{
        t('marketAnalytics.item.itemLevel', { level: itemLevel })
      }}</span>
      <span v-if="record.item.corrupted === true" class="text-destructive">{{
        t('marketAnalytics.item.corrupted')
      }}</span>
    </div>
    <dl
      class="m-0 grid grid-cols-[64px_minmax(0,1fr)] gap-x-[var(--pxd-space-md)] gap-y-[var(--pxd-space-xs)]"
    >
      <template v-for="group in groups" :key="group.category">
        <dt class="text-muted-foreground">{{ group.label }}</dt>
        <dd class="m-0">
          <div v-for="(line, index) in group.lines" :key="index">{{ line }}</div>
        </dd>
      </template>
    </dl>
  </div>
</template>
