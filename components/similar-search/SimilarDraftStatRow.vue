<script setup lang="ts">
import { computed, type PropType } from 'vue';
import { AlertTriangle, Lock, LockOpen, RotateCcw } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import StatDomainMenu from '@/components/sidebar/stat-domain/StatDomainMenu.vue';
import {
  PREVIEW_BOUND_INPUT_CLASS,
  PREVIEW_STAT_ROW_CLASS,
} from '@/components/sidebar/item-preview/preview-classes';
import { t } from '@/utils/i18n';
import type { DraftStat, TierDropSuggestion } from '@/utils/similar-item-search';
import {
  getStatDomainBadgeLabel,
  getStatDomainStyle,
  shouldShowStatDomainBadge,
  STAT_DOMAIN_BADGE_CLASS,
  toStatDomainKey,
} from '@/utils/stat-domain';
import type { PoeVersion } from '@/utils/trade-context';
import {
  parseDraftNumberInput,
  statBoundDirection,
  statDisplayLines,
  statDomainProps,
  type DraftLineTranslator,
} from './draft-rows';

/**
 * 找相似草稿的單一詞綴列：
 * - 只顯示單邊門檻輸入（正數下限／負數上限，無數值詞綴隱藏）以保留更多詞綴文字寬度。
 * - 顯示 Tier 徽章、完整折行詞綴、自訂門檻還原鈕、必要鎖頭按鈕與複雜度略過警示。
 */
const props = defineProps({
  stat: { type: Object as PropType<DraftStat>, required: true },
  version: { type: String as PropType<PoeVersion>, default: 'poe1' },
  disabled: { type: Boolean, default: false },
  willDrop: { type: Boolean, default: false },
  /** 依 mods-tiers.json 算出的降一階門檻建議；存在且不同於現值時顯示一鍵套用膠囊 */
  tierDrop: {
    type: Object as PropType<TierDropSuggestion>,
    default: undefined,
  },
  translateLine: {
    type: Function as PropType<DraftLineTranslator>,
    default: undefined,
  },
});

const emit = defineEmits<{
  toggle: [checked: boolean];
  'toggle-required': [];
  'select-domain': [prefix: string];
  'commit-threshold': [value: number | undefined];
  'reset-threshold': [];
}>();

const domainProps = computed(() => statDomainProps(props.stat));
const domainKey = computed(() => toStatDomainKey(domainProps.value.domain));
const canSwitchDomain = computed(
  () => domainProps.value.domains.length > 1 && Boolean(domainProps.value.domain),
);
const badgeLabel = computed(() =>
  shouldShowStatDomainBadge(domainKey.value)
    ? getStatDomainBadgeLabel(domainKey.value, props.version)
    : null,
);
const textClass = computed(() =>
  shouldShowStatDomainBadge(domainKey.value) ? 'pxd-stat-domain-text' : 'text-foreground',
);
const lines = computed(() => statDisplayLines(props.stat.text, props.translateLine));
const boundDirection = computed(() => statBoundDirection(props.stat));
const isRequired = computed(() => props.stat.role === 'required');
const isIgnored = computed(() => props.stat.role === 'ignored');
const showTierDrop = computed(
  () =>
    !isIgnored.value &&
    boundDirection.value !== null &&
    props.tierDrop !== undefined &&
    props.stat.threshold !== props.tierDrop.value,
);

const statTooltip = computed(() => {
  const joined = lines.value.join(' / ');
  if (props.stat.valueless) return joined;
  return `${joined} (${t('similarSearch.sourceValue', { value: String(props.stat.value) })})`;
});

const tierBadgeClass = computed(() => {
  const tier = props.stat.tier;
  if (tier !== undefined && tier <= 2) {
    return 'border-primary/40 bg-primary/15 text-primary';
  }
  return 'border-border/60 bg-muted/60 text-muted-foreground';
});

function handleThresholdEvent(event: Event): void {
  const parsed = parseDraftNumberInput(event);
  if (parsed === 'incomplete' || parsed === 'invalid') return;
  emit('commit-threshold', parsed);
}

function blurTarget(event: Event): void {
  (event.target as HTMLInputElement).blur();
}
</script>

<template>
  <div
    class="preview-stat-row"
    :class="[
      PREVIEW_STAT_ROW_CLASS,
      isIgnored ? 'opacity-55' : '',
      isRequired ? 'border-l-2 border-l-primary bg-primary/[0.06]' : '',
    ]"
    :data-similar-stat="stat.key"
    :data-stat-domain="domainProps.domain"
    :data-stat-role="stat.role"
    :data-searched="isIgnored ? 'false' : 'true'"
    :style="getStatDomainStyle(domainKey)"
  >
    <div class="flex min-w-0 flex-1 items-center gap-[var(--pxd-space-sm)]">
      <Checkbox
        data-stat-toggle
        :model-value="!isIgnored"
        :disabled="disabled"
        :aria-label="lines.join(' ')"
        @update:model-value="(value) => emit('toggle', value === true)"
      />
      <StatDomainMenu
        v-if="canSwitchDomain"
        data-stat-domain-trigger
        :domain="domainProps.domain"
        :domains="domainProps.domains"
        :version="version"
        :disabled="disabled"
        @select="(value) => emit('select-domain', value)"
      />
      <span
        v-else-if="badgeLabel"
        :class="['stat-domain-badge', STAT_DOMAIN_BADGE_CLASS]"
        :data-stat-domain="domainProps.domain"
        >{{ badgeLabel }}</span
      >
      <div class="flex min-w-0 flex-1 flex-col">
        <span
          class="stat-name flex min-w-0 flex-1 flex-col"
          :class="textClass"
          :title="statTooltip"
        >
          <span v-for="(line, index) in lines" :key="index" class="stat-line break-words">{{
            line
          }}</span>
        </span>
      </div>
      <span
        v-if="stat.tier !== undefined"
        data-similar-tier
        class="shrink-0 rounded-sm border px-[var(--pxd-space-xs)] py-0 text-[length:var(--pxd-font-micro)] font-semibold leading-[1.4] tabular-nums"
        :class="tierBadgeClass"
        :title="t('similarSearch.tierTitle', { tier: String(stat.tier) })"
        >T{{ stat.tier }}</span
      >
      <span
        v-if="willDrop && !isIgnored"
        data-similar-will-drop
        class="inline-flex shrink-0 items-center text-destructive"
        :title="t('similarSearch.willDropTitle')"
      >
        <AlertTriangle class="size-[var(--control-icon-sm)]" aria-hidden="true" />
      </span>
    </div>

    <div class="inline-flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
      <template v-if="boundDirection !== null">
        <button
          v-if="showTierDrop && tierDrop"
          type="button"
          data-similar-tier-drop
          class="inline-flex shrink-0 cursor-pointer items-center rounded-sm border border-border/60 bg-muted/45 px-1.5 py-0.5 font-mono text-[length:var(--pxd-font-micro)] leading-none text-muted-foreground tabular-nums transition-colors hover:border-primary/50 hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="disabled"
          :title="
            t('similarSearch.tierDropTitle', {
              tier: String(tierDrop.targetTier ?? ''),
              value: String(tierDrop.value),
            })
          "
          @click="emit('commit-threshold', tierDrop.value)"
        >
          {{
            tierDrop.targetTier !== undefined
              ? t('similarSearch.tierDropLabel', {
                  tier: String(tierDrop.targetTier),
                  value: String(tierDrop.value),
                })
              : `↓${tierDrop.value}`
          }}
        </button>
        <Button
          v-if="stat.customized && !isIgnored"
          size="icon-sm"
          variant="ghost"
          data-similar-reset-bound
          :disabled="disabled"
          :title="t('similarSearch.resetBoundTitle')"
          :aria-label="t('similarSearch.resetBoundTitle')"
          @click="emit('reset-threshold')"
        >
          <RotateCcw aria-hidden="true" />
        </Button>
        <span
          class="select-none text-[length:var(--pxd-font-micro)] text-muted-foreground"
          aria-hidden="true"
          >{{ boundDirection === 'max' ? '≤' : '≥' }}</span
        >
        <Input
          size="sm"
          type="number"
          inputmode="decimal"
          step="any"
          data-stat-bound
          :data-bound="boundDirection"
          :data-customized="stat.customized ? 'true' : undefined"
          :class="PREVIEW_BOUND_INPUT_CLASS"
          :model-value="stat.threshold ?? ''"
          :placeholder="
            t(
              boundDirection === 'max'
                ? 'tierDropdown.maxPlaceholder'
                : 'tierDropdown.minPlaceholder',
            )
          "
          :disabled="disabled || isIgnored"
          :aria-label="
            t(
              boundDirection === 'max'
                ? 'tierDropdown.maxPlaceholder'
                : 'tierDropdown.minPlaceholder',
            )
          "
          @input="handleThresholdEvent"
          @change="handleThresholdEvent"
          @keydown.enter.prevent="blurTarget"
        />
      </template>

      <Button
        size="icon-sm"
        variant="ghost"
        data-similar-required
        :class="isRequired ? '' : 'opacity-70 hover:opacity-100 group-hover/stat-row:opacity-100'"
        :title="
          isRequired ? t('similarSearch.requiredActiveTitle') : t('similarSearch.requiredTitle')
        "
        :aria-label="t('similarSearch.required')"
        :aria-pressed="isRequired"
        :disabled="disabled || isIgnored"
        @click="emit('toggle-required')"
      >
        <Lock v-if="isRequired" aria-hidden="true" />
        <LockOpen v-else aria-hidden="true" />
      </Button>
    </div>
  </div>
</template>
