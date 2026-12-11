<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import type { ModFilters, ModSummary, ModValueFilter } from '../sales-workspace/item-detail';
import InfoHint from '../InfoHint.vue';
import { formatModValue } from './detail-format';

/**
 * 數值篩選：每條詞綴可以輸入實際數值的下限與上限（例如 80 到 95），或只要求有這條詞綴。
 * 非傳奇有推算階級時，點階級把範圍設成那一階實際出現的數值。
 */
const props = defineProps<{
  mods: readonly ModSummary[];
  filters: ModFilters;
  matched: number;
  total: number;
}>();
const emit = defineEmits<{
  set: [key: string, filter: ModValueFilter | undefined];
  clear: [];
}>();

const COLLAPSED_ROWS = 12;
const expanded = shallowRef(false);
/** 有篩選的詞綴排在前面，其他依出現次數 */
const ordered = computed(() => [
  ...props.mods.filter((mod) => props.filters.has(mod.key)),
  ...props.mods.filter((mod) => !props.filters.has(mod.key)),
]);
const visible = computed(() =>
  expanded.value ? ordered.value : ordered.value.slice(0, COLLAPSED_ROWS),
);

const hasRange = (mod: ModSummary) =>
  mod.valued > 0 && mod.min !== undefined && mod.max !== undefined && mod.min !== mod.max;

const parseBound = (raw: string): number | undefined => {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
};

const onBound = (mod: ModSummary, edge: 'min' | 'max', event: Event) => {
  const current = props.filters.get(mod.key) ?? {};
  let min = edge === 'min' ? parseBound((event.target as HTMLInputElement).value) : current.min;
  let max = edge === 'max' ? parseBound((event.target as HTMLInputElement).value) : current.max;
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
  // 兩格都清空就移除這條篩選（要「只看有這條詞綴」請點詞綴名稱），不留下看不出來的有無篩選
  emit(
    'set',
    mod.key,
    min === undefined && max === undefined
      ? undefined
      : { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) },
  );
};

const togglePresence = (mod: ModSummary) =>
  emit('set', mod.key, props.filters.has(mod.key) ? undefined : {});

const INPUT =
  'h-[var(--control-height-sm)] w-[72px] rounded-md border border-input bg-background px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-control)] tabular-nums text-foreground focus:outline-none focus:ring-1 focus:ring-ring';
</script>

<template>
  <section class="flex min-w-0 flex-col gap-[var(--pxd-space-xs)]" data-ma-detail-filters>
    <header class="flex items-center justify-between gap-[var(--pxd-space-md)]">
      <h3
        class="m-0 flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] font-semibold"
      >
        {{ t('marketAnalytics.detail.filter.title') }}
        <InfoHint
          :text="t('marketAnalytics.detail.filter.caption')"
          :label="t('marketAnalytics.detail.filter.hintLabel')"
        />
      </h3>
      <span class="flex items-center gap-[var(--pxd-space-sm)]">
        <span
          class="text-[length:var(--pxd-font-caption)] tabular-nums text-muted-foreground"
          data-ma-detail-filter-count
          >{{ t('marketAnalytics.detail.filter.matched', { matched, total }) }}</span
        >
        <Button
          v-if="filters.size > 0"
          variant="ghost"
          size="sm"
          data-ma-detail-filter-clear
          @click="emit('clear')"
          >{{ t('marketAnalytics.detail.filter.clear') }}</Button
        >
      </span>
    </header>
    <ul class="m-0 flex list-none flex-col p-0">
      <li
        v-for="mod in visible"
        :key="mod.key"
        :data-ma-detail-filter="mod.key"
        class="flex flex-col gap-[var(--pxd-space-xs)] border-b border-border/60 py-[var(--pxd-space-xs)]"
        :class="filters.has(mod.key) ? 'bg-accent/30' : ''"
      >
        <div class="flex items-center gap-[var(--pxd-space-sm)]">
          <button
            type="button"
            :aria-pressed="filters.has(mod.key)"
            class="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[length:var(--pxd-font-secondary)] text-inherit hover:text-primary aria-pressed:font-medium aria-pressed:text-primary"
            :class="mod.corruption ? 'text-[var(--pxd-corrupted)]' : ''"
            data-ma-detail-filter-require
            @click="togglePresence(mod)"
          >
            {{ mod.label }}
          </button>
          <span
            class="shrink-0 text-[length:var(--pxd-font-caption)] tabular-nums text-muted-foreground"
          >
            <template v-if="mod.min !== undefined && mod.max !== undefined">
              {{
                mod.min === mod.max
                  ? formatModValue(mod.min)
                  : `${formatModValue(mod.min)}–${formatModValue(mod.max)}`
              }}
              ·
            </template>
            {{ t('marketAnalytics.detail.salesCount', { count: mod.count }) }}
          </span>
        </div>
        <div
          v-if="hasRange(mod)"
          class="flex flex-wrap items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
        >
          <input
            type="number"
            inputmode="decimal"
            step="any"
            :class="INPUT"
            :value="filters.get(mod.key)?.min ?? ''"
            :placeholder="formatModValue(mod.min)"
            :aria-label="t('marketAnalytics.detail.filter.min', { mod: mod.label })"
            data-ma-detail-filter-min
            @change="onBound(mod, 'min', $event)"
          />
          <span class="text-muted-foreground">–</span>
          <input
            type="number"
            inputmode="decimal"
            step="any"
            :class="INPUT"
            :value="filters.get(mod.key)?.max ?? ''"
            :placeholder="formatModValue(mod.max)"
            :aria-label="t('marketAnalytics.detail.filter.max', { mod: mod.label })"
            data-ma-detail-filter-max
            @change="onBound(mod, 'max', $event)"
          />
          <button
            v-for="span in mod.tiers ?? []"
            :key="span.tier"
            type="button"
            :title="
              t('marketAnalytics.detail.filter.tierTitle', {
                tier: span.tier,
                min: formatModValue(span.min),
                max: formatModValue(span.max),
              })
            "
            class="cursor-pointer rounded-sm border border-border bg-transparent px-[var(--pxd-space-xs)] tabular-nums text-inherit hover:border-primary"
            :data-ma-detail-filter-tier="span.tier"
            @click="emit('set', mod.key, { min: span.min, max: span.max })"
          >
            <span class="font-semibold">T{{ span.tier }}</span>
            <span class="text-muted-foreground"> · {{ span.count }}</span>
          </button>
        </div>
      </li>
    </ul>
    <Button
      v-if="ordered.length > COLLAPSED_ROWS"
      variant="ghost"
      size="sm"
      class="self-start"
      @click="expanded = !expanded"
    >
      {{
        expanded
          ? t('marketAnalytics.detail.filter.showLess')
          : t('marketAnalytics.detail.filter.showAll', { count: ordered.length })
      }}
    </Button>
  </section>
</template>
