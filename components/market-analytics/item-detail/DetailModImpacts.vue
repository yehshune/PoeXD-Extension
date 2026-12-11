<script setup lang="ts">
import { t } from '@/utils/i18n';
import type { ModImpact } from '../sales-workspace/item-detail';
import { formatModValue, formatSignedPercent, ratioClass } from './detail-format';

/**
 * 詞綴影響排行：每條詞綴的售價比當時行情高或低幾成（已扣除物品本身的漲跌），
 * 樣本足夠的在前、影響大的在前；點一列在右邊的圖看這條詞綴。
 */
defineProps<{ impacts: readonly ModImpact[]; focusMod: string | null }>();
const emit = defineEmits<{ focus: [key: string] }>();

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
    <h3 class="m-0 text-[length:var(--pxd-font-secondary)] font-semibold">
      {{ t('marketAnalytics.detail.impact.title') }}
    </h3>
    <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
      {{ t('marketAnalytics.detail.impact.caption') }}
    </p>
    <p
      v-if="impacts.length === 0"
      class="m-0 py-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
    >
      {{ t('marketAnalytics.detail.impact.empty') }}
    </p>
    <ul class="m-0 flex list-none flex-col p-0">
      <li v-for="impact in impacts" :key="`${impact.kind}:${impact.key}`">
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
  </section>
</template>
