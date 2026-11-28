<script setup lang="ts">
import { computed, type PropType } from 'vue';
import { AlertTriangle, RotateCcw } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  PREVIEW_BOUND_INPUT_CLASS,
  PREVIEW_CARD_CLASS,
  PREVIEW_GROUP_HEADER_CLASS,
  PREVIEW_STAT_ROW_CLASS,
} from '@/components/sidebar/item-preview/preview-classes';
import { t, type I18nKey } from '@/utils/i18n';
import {
  SIMILAR_SEARCH_GOALS,
  SIMILAR_SEARCH_SCOPES,
  SIMILAR_TOLERANCE_BOUNDS,
  WEAPON_MODES,
  resetPropertyThreshold,
  resetStatThreshold,
  setGoal,
  setPropertyEnabled,
  setPropertyThreshold,
  setScope,
  setStatDomain,
  setStatRole,
  setStatThreshold,
  setTolerance,
  setWeaponMode,
  type DraftProperty,
  type DraftStat,
  type SimilarSearchDraft,
  type SimilarSearchGoal,
  type SimilarSearchScope,
  type WeaponMode,
} from '@/utils/similar-item-search';
import type { PoeVersion } from '@/utils/trade-context';
import SimilarDraftStatRow from './SimilarDraftStatRow.vue';
import {
  TOLERANCE_PRESETS,
  domainChoiceOf,
  droppedStatLabels,
  predictedDroppedKeys,
  type DraftLineTranslator,
} from './draft-rows';

/** 找相似面板的草稿編輯：目標／範圍／容忍度、詞綴（帶入、必要、型態、單邊門檻、Tier）、屬性與武器比較方式 */
const props = defineProps({
  draft: { type: Object as PropType<SimilarSearchDraft>, required: true },
  version: { type: String as PropType<PoeVersion>, default: 'poe1' },
  disabled: { type: Boolean, default: false },
  canReset: { type: Boolean, default: false },
  translateLine: {
    type: Function as PropType<DraftLineTranslator>,
    default: undefined,
  },
});

const emit = defineEmits<{
  update: [update: (draft: SimilarSearchDraft) => SimilarSearchDraft];
  reset: [];
}>();

const weaponModes = computed(() =>
  WEAPON_MODES.filter((mode) => props.draft.properties.some((property) => property.id === mode)),
);

const tolerancePresetValue = computed(() =>
  TOLERANCE_PRESETS.includes(props.draft.tolerance as (typeof TOLERANCE_PRESETS)[number])
    ? String(props.draft.tolerance)
    : '',
);

const statCounts = computed(() => {
  let required = 0;
  let reference = 0;
  for (const stat of props.draft.stats) {
    if (stat.role === 'required') required += 1;
    else if (stat.role === 'reference') reference += 1;
  }
  return { required, reference, total: props.draft.stats.length };
});

const enabledPropertyCount = computed(
  () => props.draft.properties.filter((property) => property.enabled).length,
);

const predictedDropped = computed(() => new Set(predictedDroppedKeys(props.draft)));
const predictedDroppedLabels = computed(() =>
  droppedStatLabels([...predictedDropped.value], props.draft, props.translateLine),
);

const propertyLabel = (property: DraftProperty): string =>
  t(`similarSearch.property.${property.id}` as I18nKey);

function selectGoal(value: unknown): void {
  if (typeof value !== 'string' || !SIMILAR_SEARCH_GOALS.includes(value as SimilarSearchGoal)) {
    return;
  }
  emit('update', (draft) => setGoal(draft, value as SimilarSearchGoal));
}

function selectScope(value: unknown): void {
  if (typeof value !== 'string' || !SIMILAR_SEARCH_SCOPES.includes(value as SimilarSearchScope)) {
    return;
  }
  emit('update', (draft) => setScope(draft, value as SimilarSearchScope));
}

function selectTolerancePreset(value: unknown): void {
  if (typeof value !== 'string' || value === '') return;
  const parsed = Number(value);
  if (Number.isFinite(parsed)) emit('update', (draft) => setTolerance(draft, parsed));
}

function selectWeaponMode(value: unknown): void {
  if (typeof value !== 'string' || !WEAPON_MODES.includes(value as WeaponMode)) return;
  emit('update', (draft) => setWeaponMode(draft, value as WeaponMode));
}

function toggleStat(stat: DraftStat, checked: boolean): void {
  emit('update', (draft) => setStatRole(draft, stat.key, checked ? 'reference' : 'ignored'));
}

function toggleRequired(stat: DraftStat): void {
  const role = stat.role === 'required' ? 'reference' : 'required';
  emit('update', (draft) => setStatRole(draft, stat.key, role));
}

function selectDomain(stat: DraftStat, prefix: string): void {
  const choice = domainChoiceOf(stat, prefix);
  if (choice) emit('update', (draft) => setStatDomain(draft, stat.key, choice));
}

function commitStatThreshold(stat: DraftStat, value: number | undefined): void {
  emit('update', (draft) => setStatThreshold(draft, stat.key, value));
}

function resetStatBound(stat: DraftStat): void {
  emit('update', (draft) => resetStatThreshold(draft, stat.key));
}

function numberOf(value: string | number): number | undefined {
  const text = String(value).trim();
  if (text === '') return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** 容忍度在合法範圍內即刻反應，讓下方門檻數字即時跳動 */
function handleToleranceInput(event: Event): void {
  const parsed = numberOf((event.target as HTMLInputElement).value);
  if (
    parsed !== undefined &&
    parsed >= SIMILAR_TOLERANCE_BOUNDS.min &&
    parsed <= SIMILAR_TOLERANCE_BOUNDS.max
  ) {
    emit('update', (draft) => setTolerance(draft, parsed));
  }
}

function commitTolerance(event: Event): void {
  const input = event.target as HTMLInputElement;
  const tolerance = numberOf(input.value);
  if (tolerance === undefined) {
    input.value = String(props.draft.tolerance);
    return;
  }
  emit('update', (draft) => setTolerance(draft, tolerance));
}

function handlePropertyInput(property: DraftProperty, event: Event): void {
  const input = event.target as HTMLInputElement;
  if (input.validity?.badInput) return;
  const raw = input.value.trim();
  if (raw === '-' || raw.endsWith('.')) return;
  emit('update', (draft) => setPropertyThreshold(draft, property.id, numberOf(raw)));
}

function commitPropertyMin(property: DraftProperty, value: string | number): void {
  emit('update', (draft) => setPropertyThreshold(draft, property.id, numberOf(value)));
}

function blurTarget(event: Event): void {
  (event.target as HTMLInputElement).blur();
}
</script>

<template>
  <div class="flex flex-col gap-[var(--pxd-space-md)]" data-similar-draft>
    <!-- 核心參數卡片：目標／範圍／容忍度 -->
    <div :class="[PREVIEW_CARD_CLASS, 'flex flex-col divide-y divide-border/40']">
      <div
        class="flex flex-wrap items-center justify-between gap-x-[var(--pxd-space-md)] gap-y-[var(--pxd-space-sm)] p-[var(--pxd-space-sm)] text-[length:var(--pxd-font-secondary)]"
      >
        <div class="inline-flex items-center gap-[var(--pxd-space-xs)]">
          <span class="shrink-0 text-muted-foreground">{{ t('similarSearch.goal') }}</span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            :model-value="draft.goal"
            :disabled="disabled"
            @update:model-value="selectGoal"
          >
            <ToggleGroupItem
              v-for="goal in SIMILAR_SEARCH_GOALS"
              :key="goal"
              :value="goal"
              :data-similar-goal="goal"
              :title="t(`similarSearch.goal.${goal}Title` as I18nKey)"
              :aria-pressed="draft.goal === goal"
              >{{ t(`similarSearch.goal.${goal}` as I18nKey) }}</ToggleGroupItem
            >
          </ToggleGroup>
        </div>

        <div class="inline-flex items-center gap-[var(--pxd-space-xs)]">
          <span class="shrink-0 text-muted-foreground">{{ t('similarSearch.scope') }}</span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            :model-value="draft.scope"
            :disabled="disabled"
            @update:model-value="selectScope"
          >
            <ToggleGroupItem
              v-for="scope in SIMILAR_SEARCH_SCOPES"
              :key="scope"
              :value="scope"
              :data-similar-scope="scope"
              :aria-pressed="draft.scope === scope"
              >{{ t(`similarSearch.scope.${scope}`) }}</ToggleGroupItem
            >
          </ToggleGroup>
        </div>
      </div>

      <div
        class="flex flex-wrap items-center justify-between gap-x-[var(--pxd-space-sm)] gap-y-[var(--pxd-space-xs)] p-[var(--pxd-space-sm)] text-[length:var(--pxd-font-secondary)]"
      >
        <div class="inline-flex items-center gap-[var(--pxd-space-xs)]">
          <span class="shrink-0 text-muted-foreground">{{ t('similarSearch.tolerance') }}</span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            :model-value="tolerancePresetValue"
            :disabled="disabled"
            @update:model-value="selectTolerancePreset"
          >
            <ToggleGroupItem
              v-for="preset in TOLERANCE_PRESETS"
              :key="preset"
              :value="String(preset)"
              :data-similar-tolerance-preset="preset"
              class="tabular-nums"
              >{{ preset }}%</ToggleGroupItem
            >
          </ToggleGroup>
        </div>

        <label class="inline-flex items-center gap-1">
          <Input
            size="sm"
            type="number"
            class="h-[calc(var(--control-height-sm)-2px)] w-[var(--pxd-preview-bound-input-width,52px)] text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            data-similar-tolerance
            :min="SIMILAR_TOLERANCE_BOUNDS.min"
            :max="SIMILAR_TOLERANCE_BOUNDS.max"
            :model-value="draft.tolerance"
            :disabled="disabled"
            :aria-label="t('similarSearch.tolerance')"
            @input="handleToleranceInput"
            @change="commitTolerance"
            @keydown.enter.prevent="blurTarget"
          />
          <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">%</span>
        </label>
      </div>
    </div>

    <!-- 搜尋前複雜度預警：編輯當下即時提示會被略過的低優先詞綴 -->
    <div
      v-if="predictedDroppedLabels.length > 0"
      data-similar-dropped-preview
      class="flex flex-col gap-[var(--pxd-space-xs)] rounded-md border border-destructive/40 bg-destructive/10 px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-destructive"
    >
      <div class="flex items-center gap-[var(--pxd-space-xs)] font-medium">
        <AlertTriangle class="size-[var(--control-icon-sm)] shrink-0" aria-hidden="true" />
        <span>{{
          t('similarSearch.droppedPreview', { count: String(predictedDroppedLabels.length) })
        }}</span>
      </div>
      <ul class="m-0 list-disc pl-4 text-foreground/85">
        <li
          v-for="(label, index) in predictedDroppedLabels"
          :key="index"
          class="truncate"
          :title="label"
        >
          {{ label }}
        </li>
      </ul>
    </div>

    <!-- 詞綴清單區 -->
    <section class="flex flex-col gap-[var(--pxd-space-xs)]">
      <div class="flex items-center gap-[var(--pxd-space-xs)]">
        <h3 class="m-0 text-[length:var(--pxd-font-section-title)] font-semibold text-foreground">
          {{ t('similarSearch.stats') }}
        </h3>
        <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums">
          <template v-if="statCounts.required > 0">
            ({{
              t('similarSearch.statsCountWithRequired', {
                reference: String(statCounts.reference),
                required: String(statCounts.required),
                total: String(statCounts.total),
              })
            }})
          </template>
          <template v-else>({{ statCounts.reference }}/{{ statCounts.total }})</template>
        </span>
        <Button
          v-if="canReset"
          variant="ghost"
          size="sm"
          class="ml-auto h-auto px-[var(--pxd-space-xs)] py-[2px] text-[length:var(--pxd-font-caption)] text-muted-foreground hover:text-foreground"
          data-similar-reset
          :disabled="disabled"
          :title="t('similarSearch.resetDraftTitle')"
          @click="emit('reset')"
        >
          <RotateCcw class="size-3" aria-hidden="true" />
          {{ t('similarSearch.resetDraft') }}
        </Button>
      </div>

      <div :class="PREVIEW_CARD_CLASS">
        <SimilarDraftStatRow
          v-for="stat in draft.stats"
          :key="stat.key"
          :stat="stat"
          :version="version"
          :disabled="disabled"
          :will-drop="predictedDropped.has(stat.key)"
          :translate-line="translateLine"
          @toggle="(checked) => toggleStat(stat, checked)"
          @toggle-required="toggleRequired(stat)"
          @select-domain="(prefix) => selectDomain(stat, prefix)"
          @commit-threshold="(value) => commitStatThreshold(stat, value)"
          @reset-threshold="resetStatBound(stat)"
        />
      </div>
    </section>

    <!-- 屬性區（武器／防具數值） -->
    <section v-if="draft.properties.length > 0" class="flex flex-col gap-[var(--pxd-space-xs)]">
      <div class="flex items-center gap-[var(--pxd-space-xs)]">
        <h3 class="m-0 text-[length:var(--pxd-font-section-title)] font-semibold text-foreground">
          {{ t('similarSearch.properties') }}
        </h3>
        <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums">
          ({{ enabledPropertyCount }}/{{ draft.properties.length }})
        </span>
      </div>

      <div :class="PREVIEW_CARD_CLASS">
        <!-- 武器比較方式歸位至屬性卡片標頭 -->
        <div
          v-if="draft.weaponMode && weaponModes.length > 1"
          :class="[PREVIEW_GROUP_HEADER_CLASS, 'justify-between']"
        >
          <span class="shrink-0 text-muted-foreground">{{ t('similarSearch.weaponMode') }}</span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            :model-value="draft.weaponMode"
            :disabled="disabled"
            @update:model-value="selectWeaponMode"
          >
            <ToggleGroupItem
              v-for="mode in weaponModes"
              :key="mode"
              :value="mode"
              :data-similar-weapon-mode="mode"
              :aria-pressed="draft.weaponMode === mode"
              >{{ t(`similarSearch.property.${mode}`) }}</ToggleGroupItem
            >
          </ToggleGroup>
        </div>

        <div
          v-for="property in draft.properties"
          :key="property.id"
          :class="[PREVIEW_STAT_ROW_CLASS, !property.enabled ? 'opacity-55' : '']"
          :data-similar-property="property.id"
        >
          <div class="flex min-w-0 flex-1 items-center gap-[var(--pxd-space-sm)]">
            <Checkbox
              :model-value="property.enabled"
              :disabled="disabled"
              :aria-label="propertyLabel(property)"
              @update:model-value="
                (value) =>
                  emit('update', (current) =>
                    setPropertyEnabled(current, property.id, value === true),
                  )
              "
            />
            <span class="min-w-0 flex-1 truncate text-foreground">{{
              propertyLabel(property)
            }}</span>
          </div>

          <div class="inline-flex shrink-0 items-center gap-[var(--pxd-space-xs)]">
            <span
              class="rounded-sm bg-muted/60 px-1.5 py-0.5 font-mono text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums"
              :title="t('similarSearch.sourceValue', { value: String(property.value) })"
              >{{ t('similarSearch.sourceValueShort', { value: String(property.value) }) }}</span
            >
            <Button
              v-if="property.customized && property.enabled"
              size="icon-sm"
              variant="ghost"
              class="size-[calc(var(--control-height-sm)-6px)] text-primary/80 hover:text-primary"
              data-similar-reset-property-bound
              :disabled="disabled"
              :title="t('similarSearch.resetBoundTitle')"
              :aria-label="t('similarSearch.resetBoundTitle')"
              @click="emit('update', (current) => resetPropertyThreshold(current, property.id))"
            >
              <RotateCcw class="size-3" aria-hidden="true" />
            </Button>
            <span
              class="select-none text-[length:var(--pxd-font-micro)] text-muted-foreground/70"
              aria-hidden="true"
              >≥</span
            >
            <Input
              size="sm"
              type="number"
              inputmode="decimal"
              step="any"
              :class="[
                PREVIEW_BOUND_INPUT_CLASS,
                property.customized && property.enabled
                  ? 'border-primary/55 bg-primary/[0.07]'
                  : '',
              ]"
              :placeholder="t('tierDropdown.minPlaceholder')"
              :model-value="property.threshold ?? ''"
              :disabled="disabled || !property.enabled"
              @input="handlePropertyInput(property, $event)"
              @change="commitPropertyMin(property, ($event.target as HTMLInputElement).value)"
              @keydown.enter.prevent="blurTarget"
            />
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
