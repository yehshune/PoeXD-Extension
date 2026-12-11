<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import type { ModImpact } from '../sales-workspace/item-detail';
import InfoHint from '../InfoHint.vue';
import { formatModValue, formatSignedPercent, ratioClass } from './detail-format';

/**
 * 詞綴影響排行：每條詞綴的售價比當時行情高或低幾成（已扣除物品本身的漲跌），
 * 樣本足夠的在前、影響大的在前；點一列在「詞綴數值與售價」圖看這條詞綴。
 * 預設只列前幾名，其餘收合，側欄才不會被長清單佔滿。
 */
const { impacts, focusMod } = defineProps<{
  impacts: readonly ModImpact[];
  focusMod: string | null;
}>();
const emit = defineEmits<{ focus: [key: string] }>();

const COLLAPSED_ROWS = 6;
const expanded = shallowRef(false);
// 收合時仍保留目前選定的詞綴，圖表對應的那一列不會被藏起來
const visible = computed(() =>
  expanded.value
    ? impacts
    : impacts.filter((impact, index) => index < COLLAPSED_ROWS || impact.key === focusMod),
);

const detailLine = (impact: ModImpact) => {
  if (impact.kind === 'value')
    return t('marketAnalytics.detail.impact.valueLine', {
      from: formatModValue(impact.from),
      to: formatModValue(impact.to),
      count: impact.sampleSize,
      correlation: (impact.correlation ?? 0).toFixed(2),
    });
  if (impact.kind === 'presence')
    return t('marketAnalytics.detail.impact.presenceLine', {
      count: impact.sampleSize,
      compared: impact.comparedSize ?? 0,
    });
  return t('marketAnalytics.detail.impact.corruptionLine', {
    count: impact.sampleSize,
    compared: impact.comparedSize ?? 0,
  });
};
</script>

<template>
  <section class="flex min-w-0 flex-col gap-[var(--pxd-space-xs)]" data-ma-detail-impacts>
    <h3
      class="m-0 flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] font-semibold"
    >
      {{ t('marketAnalytics.detail.impact.title') }}
      <InfoHint
        :text="t('marketAnalytics.detail.impact.caption')"
        :label="t('marketAnalytics.detail.impact.hintLabel')"
      />
    </h3>
    <p
      v-if="impacts.length === 0"
      class="m-0 py-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
    >
      {{ t('marketAnalytics.detail.impact.empty') }}
    </p>
    <ul class="m-0 flex list-none flex-col p-0">
      <li v-for="impact in visible" :key="`${impact.kind}:${impact.key}`">
        <button
          type="button"
          :data-ma-detail-impact="`${impact.kind}:${impact.key}`"
          :aria-pressed="focusMod === impact.key"
          class="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-[var(--pxd-space-md)] rounded-sm border-0 bg-transparent px-[var(--pxd-space-xs)] py-[var(--pxd-space-xs)] text-left text-inherit hover:bg-muted/40 aria-pressed:bg-accent/40"
          :class="impact.lowSample ? 'text-muted-foreground' : ''"
          @click="emit('focus', impact.key)"
        >
          <span class="flex min-w-0 items-baseline gap-[var(--pxd-space-xs)]">
            <span
              class="shrink-0 rounded-sm border border-border px-[var(--pxd-space-xs)] text-[length:var(--pxd-font-micro)]"
              :class="impact.kind === 'corruption' ? 'text-[var(--pxd-corrupted)]' : ''"
              >{{ t(`marketAnalytics.detail.impact.kind.${impact.kind}`) }}</span
            >
            <span class="min-w-0 truncate" :title="impact.label">{{ impact.label }}</span>
          </span>
          <span
            class="tabular-nums"
            :class="ratioClass(impact.effect, impact.lowSample)"
            data-ma-detail-impact-effect
            >{{ formatSignedPercent(impact.effect) }}</span
          >
          <span
            class="col-span-2 text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums"
          >
            {{ detailLine(impact)
            }}<template v-if="impact.lowSample">
              · {{ t('marketAnalytics.detail.impact.lowSample') }}</template
            >
          </span>
        </button>
      </li>
    </ul>
    <Button
      v-if="impacts.length > COLLAPSED_ROWS"
      variant="ghost"
      size="sm"
      class="self-start"
      data-ma-detail-impact-toggle
      @click="expanded = !expanded"
    >
      {{
        expanded
          ? t('marketAnalytics.detail.filter.showLess')
          : t('marketAnalytics.detail.impact.showAll', { count: impacts.length })
      }}
    </Button>
  </section>
</template>
