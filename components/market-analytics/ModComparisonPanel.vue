<script setup lang="ts">
import { computed } from 'vue';
import { X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { t } from '@/utils/i18n';
import type {
  ModComparison,
  ModDistribution,
  ModDomainFilter,
  PriceStats,
  RollImpact,
  TierBucket,
} from './sales-workspace/mod-comparison';
import type { RankingRow } from './sales-workspace/sales-projections';
import CurrencyAmount from './CurrencyAmount.vue';
import SaleItemThumb from './SaleItemThumb.vue';
import { SALE_RARITY_COLOR } from './sale-item-view';
import { formatDivine } from './format';

/**
 * Same-Unique / Same-Base 詞綴比價（右側欄）：每條詞綴兩行，第一行是詞綴與筆數，第二行以共用的
 * 價格刻度畫出 min — median — max 區間與每筆售出的散點；點詞綴做 AND 交集，點散點跳到那筆售出。
 * 非傳奇物品有推算出階級時再多一行階級分組（筆數與售價中位數），點一階只看這條詞綴是那一階的售出。
 * 傳奇另外在最上方列出「數值影響」（高低擲值的售價中位數差，價差大的在前），
 * 腐化後多出的固定詞綴（瓦詞）獨立一區，價差改和沒腐化的售出比。
 */
const props = defineProps<{
  target: RankingRow | undefined;
  comparison: ModComparison;
  domain: ModDomainFilter;
  selected: ReadonlySet<string>;
  intersection: PriceStats;
}>();
const emit = defineEmits<{
  'update:domain': [domain: ModDomainFilter];
  toggle: [key: string];
  clear: [];
  /** 結束比較，右側欄回到營收排行 */
  close: [];
  jump: [itemId: string];
}>();

const DOMAINS = ['all', 'implicit', 'fractured', 'explicit', 'crafted'] as const;
const onDomain = (value: unknown) => {
  const domain = DOMAINS.find((entry) => entry === value);
  if (domain) emit('update:domain', domain);
};

const position = computed(() => {
  const scale = props.comparison.scale;
  if (!scale) return () => 50;
  const span = scale.max - scale.min;
  return (value: number) => (span > 0 ? ((value - scale.min) / span) * 100 : 50);
});

/** 一般詞綴與瓦詞分兩區；瓦詞區的價差欄改成和沒腐化的售出比 */
const sections = computed(() => {
  const regular = props.comparison.mods.filter((mod) => !mod.corruption);
  const corruption = props.comparison.mods.filter((mod) => mod.corruption);
  return [
    { id: 'mods', corruption: false, mods: regular },
    ...(corruption.length > 0 ? [{ id: 'corruption', corruption: true, mods: corruption }] : []),
  ];
});

const deltaOf = (mod: ModDistribution) =>
  mod.corruption ? mod.deltaVsUncorrupted : mod.deltaVsTargetMedian;

const impactTitle = (impact: RollImpact) =>
  t('marketAnalytics.compare.rollImpactRowTitle', {
    high: impact.highCount,
    highMedian: formatDivine(impact.highMedian),
    low: impact.lowCount,
    lowMedian: formatDivine(impact.lowMedian),
  });

const isSelected = (mod: ModDistribution) =>
  props.selected.has(mod.key) ||
  (mod.tiers?.some((bucket) => props.selected.has(bucket.key)) ?? false);

/** 擲值分組的範圍文字（1 = 75% 以上） */
const ROLL_BAND_RANGE: Readonly<Record<number, string>> = {
  1: '75–100%',
  2: '50–74%',
  3: '25–49%',
  4: '0–24%',
};

const bucketLabel = (bucket: TierBucket) =>
  bucket.kind === 'roll'
    ? bucket.rollBand !== undefined
      ? ROLL_BAND_RANGE[bucket.rollBand]
      : '?'
    : bucket.tier !== undefined
      ? `T${bucket.tier}`
      : '?';

const bucketTitle = (bucket: TierBucket) =>
  bucket.kind === 'roll'
    ? bucket.rollBand === undefined
      ? t('marketAnalytics.compare.rollUnknownTitle')
      : t('marketAnalytics.compare.rollTitle', {
          range: ROLL_BAND_RANGE[bucket.rollBand],
        })
    : bucket.tier === undefined
      ? t('marketAnalytics.compare.tierUnknownTitle')
      : t('marketAnalytics.compare.tierTitle', { tier: bucket.tier });

const deltaClass = (delta: number | undefined) =>
  delta === undefined
    ? 'text-muted-foreground'
    : delta > 0
      ? 'text-primary font-semibold'
      : delta < 0
        ? 'text-destructive'
        : 'text-muted-foreground';
</script>

<template>
  <section data-ma-compare class="flex min-w-0 flex-col">
    <header
      class="flex flex-col gap-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    >
      <div class="flex items-center gap-[var(--pxd-space-md)]">
        <h2
          class="m-0 flex min-w-0 items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-section-title)] font-semibold"
        >
          <span class="shrink-0">{{ t('marketAnalytics.compare.title') }}</span>
          <template v-if="target">
            <span class="shrink-0 font-normal text-muted-foreground">·</span>
            <SaleItemThumb v-if="target.icon" :src="target.icon" size="sm" data-ma-compare-icon />
            <span
              data-ma-compare-target-name
              class="min-w-0 truncate font-medium"
              :style="target.rarity ? { color: SALE_RARITY_COLOR[target.rarity] } : undefined"
              >{{ target.name }}</span
            >
          </template>
        </h2>
        <Button
          variant="ghost"
          size="sm"
          class="ml-auto"
          :aria-label="t('marketAnalytics.table.clearComparison')"
          :title="t('marketAnalytics.table.clearComparison')"
          data-ma-compare-close
          @click="emit('close')"
        >
          <X class="size-[var(--control-icon-default)]" aria-hidden="true" />
        </Button>
      </div>
      <span
        v-if="target"
        class="flex flex-wrap items-center gap-x-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
      >
        {{ t('marketAnalytics.compare.salesCount', { count: comparison.sales }) }}
        ·
        {{ t('marketAnalytics.compare.medianLabel') }}
        <CurrencyAmount :amount="comparison.targetMedian" currency="divine" converted />
      </span>
      <ToggleGroup
        v-if="target"
        :model-value="domain"
        type="single"
        variant="outline"
        size="sm"
        class="flex-wrap justify-start"
        @update:model-value="onDomain"
      >
        <ToggleGroupItem
          v-for="value in DOMAINS"
          :key="value"
          :value="value"
          class="data-[state=on]:font-semibold"
        >
          {{ t(`marketAnalytics.compare.domain.${value}`) }}
        </ToggleGroupItem>
      </ToggleGroup>
    </header>

    <div
      v-if="selected.size > 0"
      data-ma-intersection
      class="flex items-center justify-between gap-[var(--pxd-space-md)] border-b border-border bg-muted/30 px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-secondary)]"
    >
      <span
        v-if="intersection.count > 0"
        class="flex flex-wrap items-center gap-x-[var(--pxd-space-xs)]"
      >
        {{
          t('marketAnalytics.compare.intersectionCount', {
            selected: selected.size,
            count: intersection.count,
          })
        }}
        · {{ t('marketAnalytics.compare.medianLabel') }}
        <CurrencyAmount :amount="intersection.median" currency="divine" converted />
      </span>
      <span v-else>{{
        t('marketAnalytics.compare.intersectionNone', {
          selected: selected.size,
        })
      }}</span>
      <Button variant="ghost" size="sm" @click="emit('clear')">{{
        t('marketAnalytics.compare.clear')
      }}</Button>
    </div>
    <section
      v-if="comparison.rollImpacts.length > 0"
      data-ma-roll-impact
      class="flex flex-col gap-[var(--pxd-space-xs)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-secondary)]"
    >
      <h3 class="m-0 text-[length:var(--pxd-font-secondary)] font-semibold">
        {{ t('marketAnalytics.compare.rollImpactTitle') }}
      </h3>
      <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
        {{ t('marketAnalytics.compare.rollImpactCaption') }}
      </p>
      <ul class="m-0 flex list-none flex-col gap-[var(--pxd-space-xs)] p-0">
        <li
          v-for="impact in comparison.rollImpacts"
          :key="impact.key"
          :data-ma-roll-impact-row="impact.key"
          class="grid grid-cols-[minmax(0,1fr)_auto_72px] items-baseline gap-[var(--pxd-space-md)]"
          :class="impact.reliable ? '' : 'text-muted-foreground'"
          :title="impactTitle(impact)"
        >
          <button
            type="button"
            :aria-pressed="selected.has(impact.key)"
            class="m-0 min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-inherit hover:text-primary aria-pressed:text-primary"
            @click="emit('toggle', impact.key)"
          >
            {{ impact.label }}
          </button>
          <span class="shrink-0 tabular-nums text-[length:var(--pxd-font-caption)]">
            {{
              t('marketAnalytics.compare.rollImpactCounts', {
                high: impact.highCount,
                low: impact.lowCount,
              })
            }}<template v-if="!impact.reliable">
              · {{ t('marketAnalytics.compare.rollImpactLowSample') }}</template
            >
          </span>
          <span class="flex justify-end" :class="impact.reliable ? deltaClass(impact.delta) : ''">
            <template v-if="impact.delta > 0">+</template
            ><CurrencyAmount :amount="impact.delta" currency="divine" converted />
          </span>
        </li>
      </ul>
    </section>
    <p
      v-if="comparison.mods.length === 0"
      class="m-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)] text-muted-foreground"
    >
      {{ t('marketAnalytics.compare.noMods') }}
    </p>
    <template v-for="section in sections" :key="section.id">
      <div
        v-if="section.corruption"
        data-ma-corruption
        class="flex flex-col gap-[var(--pxd-space-xs)] border-b border-border bg-muted/30 px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)]"
      >
        <h3 class="m-0 text-[length:var(--pxd-font-secondary)] font-semibold">
          {{ t('marketAnalytics.compare.corruptionTitle') }}
        </h3>
        <span
          class="flex flex-wrap items-center gap-x-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >
          {{ t('marketAnalytics.compare.corruptionCaption') }}
          <template v-if="comparison.uncorruptedMedian !== undefined">
            · {{ t('marketAnalytics.compare.uncorruptedMedianLabel') }}
            <CurrencyAmount :amount="comparison.uncorruptedMedian" currency="divine" converted />
          </template>
          <template v-else>· {{ t('marketAnalytics.compare.noUncorruptedSales') }}</template>
        </span>
      </div>
      <ul class="m-0 list-none p-0" :data-ma-mod-section="section.id">
        <li
          v-for="mod in section.mods"
          :key="mod.key"
          class="flex flex-col gap-[var(--pxd-space-xs)] border-b border-border/60 px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-secondary)]"
          :class="isSelected(mod) ? 'bg-accent/40' : ''"
        >
          <div class="flex items-baseline gap-[var(--pxd-space-md)]">
            <button
              type="button"
              :data-ma-mod="mod.key"
              :aria-pressed="selected.has(mod.key)"
              class="m-0 min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-inherit hover:text-primary aria-pressed:text-primary"
              :title="mod.label"
              @click="emit('toggle', mod.key)"
            >
              {{ mod.label }}
            </button>
            <span class="shrink-0 tabular-nums text-muted-foreground">{{
              t('marketAnalytics.ranking.count', { count: mod.count })
            }}</span>
          </div>
          <div
            class="grid grid-cols-[minmax(0,1fr)_72px_72px] items-center gap-[var(--pxd-space-md)]"
          >
            <svg
              class="block h-[18px] w-full overflow-visible"
              role="group"
              :aria-label="mod.label"
            >
              <line x1="0" x2="100%" y1="9" y2="9" class="stroke-border" stroke-width="1" />
              <rect
                v-if="mod.min !== undefined && mod.max !== undefined"
                :x="`${position(mod.min)}%`"
                y="6"
                :width="`${Math.max(0.5, position(mod.max) - position(mod.min))}%`"
                height="6"
                class="fill-primary/25"
              />
              <rect
                v-if="mod.median !== undefined"
                :x="`${position(mod.median)}%`"
                y="0"
                width="2"
                height="18"
                transform="translate(-1 0)"
                class="fill-primary"
              />
              <rect
                v-for="point in mod.points"
                :key="point.itemId"
                :x="`${position(point.value)}%`"
                y="5.5"
                width="7"
                height="7"
                transform="translate(-3.5 0)"
                role="button"
                tabindex="0"
                :aria-label="
                  t('marketAnalytics.compare.pointTitle', {
                    value: formatDivine(point.value),
                  })
                "
                class="cursor-pointer fill-foreground/70 outline-none hover:fill-primary focus-visible:fill-primary"
                @click="emit('jump', point.itemId)"
                @keydown.enter.prevent="emit('jump', point.itemId)"
                @keydown.space.prevent="emit('jump', point.itemId)"
              >
                <title>
                  {{
                    t('marketAnalytics.compare.pointTitle', {
                      value: formatDivine(point.value),
                    })
                  }}
                </title>
              </rect>
            </svg>
            <span class="flex justify-end">
              <CurrencyAmount :amount="mod.median" currency="divine" converted />
            </span>
            <span class="flex justify-end" :class="deltaClass(deltaOf(mod))">
              <template v-if="(deltaOf(mod) ?? 0) > 0">+</template
              ><CurrencyAmount :amount="deltaOf(mod)" currency="divine" converted />
            </span>
          </div>
          <div
            v-if="mod.tiers"
            data-ma-tier-buckets
            class="flex flex-wrap gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
          >
            <button
              v-for="bucket in mod.tiers"
              :key="bucket.key"
              type="button"
              :data-ma-tier="bucket.key"
              :aria-pressed="selected.has(bucket.key)"
              :title="bucketTitle(bucket)"
              class="flex cursor-pointer items-center gap-[var(--pxd-space-xs)] rounded-sm border border-border bg-transparent px-[var(--pxd-space-xs)] text-inherit hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/15"
              @click="emit('toggle', bucket.key)"
            >
              <span class="font-semibold tabular-nums">{{ bucketLabel(bucket) }}</span>
              <span class="tabular-nums text-muted-foreground">{{
                t('marketAnalytics.compare.salesCount', { count: bucket.count })
              }}</span>
              <CurrencyAmount :amount="bucket.median" currency="divine" converted />
            </button>
          </div>
        </li>
      </ul>
    </template>
    <p
      class="m-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-micro)] text-muted-foreground"
    >
      {{ t('marketAnalytics.compare.note') }}
    </p>
  </section>
</template>
