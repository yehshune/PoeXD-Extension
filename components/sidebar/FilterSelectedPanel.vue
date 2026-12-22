<script setup lang="ts">
import { computed } from 'vue';
import { AlertTriangle, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import type { TargetGroupFilter } from './composables/useTargetGroupFilters';
import type { ModGroup, SelectedModInfo } from './types';
import { formatAffixDisplayText } from '@/utils/affix-lexicon';
import { formatMutexConflictList } from '@/utils/mod-mutex';
import { t, getActiveUiLocale } from '@/utils/i18n';
import { hasAnyOfficialId, isPartialCompoundIds, omitLeadingValuePlaceholder } from './utils';

export interface SelectedModGroup {
  label: string;
  items: Array<[string, SelectedModInfo]>;
}

const {
  currentTypeGroups,
  targetGroupIndex = 0,
  targetGroupFilters = [],
} = defineProps<{
  selectedCount: number;
  groupedSelectedMods: SelectedModGroup[];
  currentTypeGroups: ModGroup[];
  selectedConflictsByKey?: ReadonlyMap<string, readonly string[]>;
  conflictGroupCount?: number;
  targetGroupIndex?: number;
  /** 目標群組在官方表單上已有的條件（唯讀） */
  targetGroupFilters?: readonly TargetGroupFilter[];
}>();

const emit = defineEmits<{
  'scroll-to-mod': [modId: string, affinity: string];
  'toggle-max-limit': [key: string];
  remove: [key: string];
  confirm: [];
  'apply-t1': [];
  clear: [];
}>();

const modById = computed(() => new Map(currentTypeGroups.map((m) => [m.id, m])));

const getDisplayTier = (modId: string, tierIndex: number) => {
  const modObj = modById.value.get(modId);
  if (modObj && modObj.tiers) {
    return modObj.tiers.length - tierIndex;
  }
  return tierIndex + 1;
};

const getDisplayValues = (info: SelectedModInfo) => {
  const count = Math.max(info.mins?.length ?? 0, info.maxs?.length ?? 0);
  if (count > 0) {
    const parts: string[] = [];
    for (let i = 0; i < count; i++) {
      const minVal = info.mins?.[i];
      const maxVal = info.maxs?.[i];
      if (minVal && maxVal) {
        parts.push(`${minVal}~${maxVal}`);
      } else if (minVal) {
        parts.push(t('filterPane.selected.atLeast', { value: minVal }));
      } else if (maxVal) {
        parts.push(t('filterPane.selected.atMost', { value: maxVal }));
      }
    }
    return parts.join(', ');
  }
  return '';
};

const getPendingModText = (info: SelectedModInfo) => {
  const isEnglish = getActiveUiLocale() === 'en';
  const modObj = info.id ? modById.value.get(info.id) : undefined;

  if (isEnglish) {
    return modObj?.key || info.key || '';
  }
  return (
    modObj?.displayTemplate ||
    modObj?.displayKey ||
    modObj?.key ||
    info.displayTemplate ||
    info.displayKey ||
    info.key ||
    ''
  );
};

const getPendingModLabel = (info: SelectedModInfo) =>
  omitLeadingValuePlaceholder(getPendingModText(info));

const existingTitle = computed(() => {
  const count = targetGroupFilters.length;
  if (count === 0) return t('filterPane.header.targetGroup', { index: targetGroupIndex + 1 });
  return targetGroupIndex > 0
    ? t('filterPane.selected.existingInGroup', { index: targetGroupIndex + 1, count })
    : t('filterPane.selected.existing', { count });
});

const getPendingSubLines = (info: SelectedModInfo) => {
  const raw = getPendingModLabel(info);
  return raw.split('|||||').map((part, idx) => ({
    text: formatAffixDisplayText(part.trim()),
    hasId: Boolean(info.ids?.[idx]),
  }));
};
</script>

<template>
  <!-- 右側已選展示與操作面板 -->
  <div
    class="split-right-panel flex min-h-0 min-w-0 flex-col border-l border-border bg-background pl-[var(--pxd-space-lg)] @max-[900px]/pane:border-l-0 @max-[900px]/pane:border-t @max-[900px]/pane:pl-0 @max-[900px]/pane:pt-[var(--pxd-space-sm)]"
  >
    <!-- 彈窗會蓋住官方表單，先列出這個群組已經有的條件；非第一組時一律標明要加入哪一組 -->
    <section
      v-if="targetGroupFilters.length > 0 || targetGroupIndex > 0"
      data-target-group-filters
      class="mb-[var(--pxd-space-lg)] flex max-h-[35%] shrink-0 flex-col @max-[900px]/pane:mb-0"
      :class="targetGroupIndex > 0 ? '' : '@max-[900px]/pane:hidden'"
    >
      <h3
        class="m-0 pb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] font-normal text-muted-foreground"
      >
        {{ existingTitle }}
      </h3>
      <ul
        v-if="targetGroupFilters.length > 0"
        class="pxd-scrollbar m-0 min-h-0 list-none overflow-y-auto p-0 @max-[900px]/pane:hidden"
      >
        <li
          v-for="filter in targetGroupFilters"
          :key="filter.key"
          class="flex items-baseline justify-between gap-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] leading-[1.35] text-muted-foreground"
        >
          <span class="min-w-0">
            <span v-for="(line, lineIdx) in filter.lines" :key="lineIdx" class="block">{{
              omitLeadingValuePlaceholder(line)
            }}</span>
          </span>
          <span class="shrink-0 tabular-nums">{{
            filter.disabled ? t('filterPane.selected.existingDisabled') : filter.range
          }}</span>
        </li>
      </ul>
    </section>

    <div
      class="panel-header flex items-center justify-between gap-[var(--pxd-space-sm)] border-b border-border pb-[var(--pxd-space-xs)]"
    >
      <span
        class="panel-title text-[length:var(--pxd-font-section-title)] font-medium text-foreground tabular-nums"
        >{{ t('filterPane.selected.title', { count: selectedCount }) }}</span
      >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="font-normal text-muted-foreground"
        :disabled="selectedCount === 0"
        :title="t('filterPane.actions.clearSelectedTitle')"
        data-filter-action="clear-selected"
        @click="emit('clear')"
      >
        {{ t('filterPane.actions.clearSelected') }}
      </Button>
    </div>

    <div
      v-if="(conflictGroupCount ?? 0) > 0"
      data-selected-mutex-warning
      :title="t('filterPane.mutex.selectedWarning')"
      class="mt-[var(--pxd-space-sm)] flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-status-warning"
    >
      <AlertTriangle class="size-[var(--control-icon-sm,14px)] shrink-0" />
      <span class="truncate">{{ t('filterPane.mutex.selectedShort') }}</span>
    </div>

    <div
      class="selected-mods-list pxd-scrollbar flex-1 min-h-0 overflow-y-auto @max-[900px]/pane:max-h-[96px]"
    >
      <div v-for="group in groupedSelectedMods" :key="group.label" class="selected-group-section">
        <!-- 小區隔大類標題 -->
        <div
          class="selected-group-header pt-[var(--pxd-space-md)] pb-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >
          {{ group.label }}
        </div>
        <div class="selected-group-items">
          <div
            v-for="[key, info] in group.items"
            :key="key"
            class="selected-mod-item flex items-start justify-between gap-[var(--pxd-space-sm)] border-b border-border/60 py-[var(--pxd-space-xs)]"
          >
            <div
              class="selected-mod-text text-[length:var(--pxd-font-secondary)] text-foreground leading-[1.35] break-all flex-1 cursor-pointer"
              @click="emit('scroll-to-mod', info.id, info.affinities[0])"
              :title="t('filterPane.selected.jumpToMod')"
            >
              <span v-if="isPartialCompoundIds(info.ids)" class="selected-mod-name">
                <span
                  v-for="(line, lineIdx) in getPendingSubLines(info)"
                  :key="lineIdx"
                  class="block"
                  :data-subline-index="lineIdx"
                  :data-subline-has-id="line.hasId ? 'true' : 'false'"
                >
                  {{ line.text }}
                  <span
                    v-if="!line.hasId"
                    class="no-official-id-badge ml-[var(--pxd-space-xs)] inline-flex items-center px-1.5 py-0.5 rounded-[var(--radius-sm)] text-[length:var(--pxd-font-micro)] text-status-warning bg-status-warning/10 border border-status-warning/25 shrink-0 select-none align-middle"
                    :title="t('filterPane.badge.noOfficialIdBatchTitle')"
                    data-badge="no-official-id"
                  >
                    {{ t('modItem.badge.noOfficialId') }}
                  </span>
                </span>
              </span>
              <span v-else class="selected-mod-name whitespace-pre-line">{{
                formatAffixDisplayText(getPendingModLabel(info))
              }}</span>
              <span
                v-if="!hasAnyOfficialId(info)"
                class="no-official-id-badge ml-[var(--pxd-space-xs)] inline-flex items-center px-1.5 py-0.5 rounded-[var(--radius-sm)] text-[length:var(--pxd-font-micro)] text-status-warning bg-status-warning/10 border border-status-warning/25 shrink-0 select-none align-middle"
                :title="t('filterPane.badge.noOfficialIdBatchTitle')"
                data-badge="no-official-id"
              >
                {{ t('modItem.badge.noOfficialId') }}
              </span>
              <span
                v-if="selectedConflictsByKey?.get(key)?.length"
                class="mutex-conflict-badge ml-[var(--pxd-space-xs)] text-[length:var(--pxd-font-micro)] text-status-warning shrink-0 select-none align-middle"
                :title="
                  t('modItem.badge.mutexTitle', {
                    mods: formatMutexConflictList(selectedConflictsByKey.get(key)!),
                  })
                "
                data-badge="selected-mutex-conflict"
              >
                {{ t('modItem.badge.mutex') }}
              </span>
              <span
                v-if="info.selectedTierIndex !== undefined || info.mins || info.maxs"
                class="mt-[2px] flex flex-wrap items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums"
              >
                <span v-if="info.selectedTierIndex !== undefined" class="selected-mod-tier">{{
                  t('filterPane.selected.tierAtLeast', {
                    tier: getDisplayTier(info.id, info.selectedTierIndex),
                  })
                }}</span>
                <button
                  v-if="info.mins || info.maxs"
                  type="button"
                  class="selected-mod-vals vals-limit-trigger appearance-none m-0 border-0 bg-transparent p-0 [font:inherit] cursor-pointer text-foreground underline decoration-dotted decoration-muted-foreground/60 underline-offset-4 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  :title="t('filterPane.selected.toggleMaxTitle')"
                  @click.stop="emit('toggle-max-limit', key)"
                >
                  {{ getDisplayValues(info) }}
                </button>
              </span>
            </div>
            <Button
              type="button"
              variant="ghost-destructive"
              size="icon-sm"
              class="shrink-0"
              :title="t('filterPane.selected.removeTitle')"
              data-filter-action="remove-selected"
              @click="emit('remove', key)"
            >
              <X />
            </Button>
          </div>
        </div>
      </div>
      <div
        v-if="selectedCount === 0"
        class="no-selected-placeholder text-muted-foreground flex flex-col gap-[var(--pxd-space-xs)] py-[var(--pxd-space-md)] @max-[900px]/pane:hidden"
      >
        <span class="text-[length:var(--pxd-font-secondary)]">{{
          t('filterPane.selected.empty')
        }}</span>
        <span class="text-[length:var(--pxd-font-caption)] leading-relaxed">{{
          t('filterPane.selected.emptyHint')
        }}</span>
      </div>
    </div>

    <!-- 操作按鈕區 -->
    <div
      class="panel-actions flex flex-col gap-[var(--pxd-space-sm)] border-t border-border pt-[var(--pxd-space-md)] @max-[900px]/pane:flex-row @max-[900px]/pane:justify-end @max-[900px]/pane:pt-[var(--pxd-space-sm)]"
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="font-normal text-muted-foreground"
        :disabled="selectedCount === 0"
        :title="t('filterPane.actions.applyT1Title')"
        data-filter-action="apply-t1"
        @click="emit('apply-t1')"
      >
        {{ t('filterPane.actions.applyT1') }}
      </Button>
      <Button
        type="button"
        variant="default"
        size="default"
        class="font-medium"
        :disabled="selectedCount === 0"
        data-filter-action="confirm-selected"
        @click="emit('confirm')"
      >
        {{ t('filterPane.actions.applyBatch', { count: selectedCount }) }}
      </Button>
    </div>
  </div>
</template>
