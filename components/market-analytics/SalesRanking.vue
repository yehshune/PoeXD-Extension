<script setup lang="ts">
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { t } from '@/utils/i18n';
import type { RankingRow, TargetKind } from './sales-workspace/sales-projections';
import CurrencyAmount from './CurrencyAmount.vue';

defineProps<{ rows: readonly RankingRow[]; kind: 'all' | TargetKind; selected: string | null }>();
const emit = defineEmits<{
  'update:kind': [kind: 'all' | TargetKind];
  select: [key: string | null];
}>();

const KINDS = ['all', 'unique', 'base'] as const;
const onKind = (value: unknown) => {
  if (value === 'all' || value === 'unique' || value === 'base') emit('update:kind', value);
};
</script>

<template>
  <section data-ma-ranking class="flex min-w-0 flex-col">
    <header
      class="flex items-center justify-between gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    >
      <h2 class="m-0 text-[length:var(--pxd-font-section-title)] font-semibold">
        {{ t('marketAnalytics.ranking.title') }}
      </h2>
      <ToggleGroup
        :model-value="kind"
        type="single"
        variant="outline"
        size="sm"
        @update:model-value="onKind"
      >
        <ToggleGroupItem
          v-for="value in KINDS"
          :key="value"
          :value="value"
          class="data-[state=on]:font-semibold"
        >
          {{ t(`marketAnalytics.ranking.${value}`) }}
        </ToggleGroupItem>
      </ToggleGroup>
    </header>
    <p
      v-if="rows.length > 0"
      class="m-0 border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
    >
      {{ t('marketAnalytics.ranking.hint') }}
    </p>
    <p
      v-if="rows.length === 0"
      class="m-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)] text-muted-foreground"
    >
      {{ t('marketAnalytics.ranking.empty') }}
    </p>
    <ol v-else class="m-0 list-none p-0">
      <li v-for="(row, index) in rows" :key="row.key">
        <button
          type="button"
          :data-ma-target="row.key"
          :aria-pressed="selected === row.key"
          class="grid w-full cursor-pointer grid-cols-[20px_32px_minmax(0,1fr)_48px_96px] items-center gap-[var(--pxd-space-md)] border-0 border-b border-border/60 bg-transparent px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] text-left text-[length:var(--pxd-font-body)] text-foreground hover:bg-muted/40 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
          @click="emit('select', selected === row.key ? null : row.key)"
        >
          <span class="text-right tabular-nums text-muted-foreground">{{ index + 1 }}</span>
          <span
            aria-hidden="true"
            class="flex size-[32px] items-center justify-center rounded-sm bg-muted/40"
          >
            <img
              v-if="row.icon"
              :src="row.icon"
              alt=""
              data-ma-target-icon
              class="max-h-full max-w-full object-contain"
              loading="lazy"
              referrerpolicy="no-referrer"
              draggable="false"
            />
          </span>
          <span class="min-w-0">
            <span
              class="block truncate font-medium"
              :style="row.kind === 'unique' ? { color: 'var(--pxd-rarity-unique)' } : undefined"
            >
              {{ row.name }}
            </span>
            <span
              v-if="row.kind === 'unique'"
              class="block truncate text-[length:var(--pxd-font-caption)] text-muted-foreground"
            >
              {{ row.baseType }}
            </span>
          </span>
          <span class="text-right tabular-nums text-muted-foreground">
            {{ t('marketAnalytics.ranking.count', { count: row.count }) }}
          </span>
          <span class="flex flex-col items-end">
            <span class="font-semibold">
              <CurrencyAmount :amount="row.revenue" currency="divine" converted />
            </span>
            <span
              class="flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
              :title="t('marketAnalytics.compare.medianLabel')"
            >
              {{ t('marketAnalytics.compare.medianLabel') }}
              <CurrencyAmount :amount="row.median" currency="divine" converted />
            </span>
          </span>
        </button>
      </li>
    </ol>
  </section>
</template>
