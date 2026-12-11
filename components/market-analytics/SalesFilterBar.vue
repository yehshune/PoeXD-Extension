<script setup lang="ts">
import { computed } from 'vue';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { t } from '@/utils/i18n';
import { accountLabel, sourceLabel } from './format';
import InfoHint from './InfoHint.vue';
import { ledgerSourceKey } from './sales-workspace/ledger-picker';
import type { DateRangePreset, SalesAnalyticsWorkspace } from './sales-workspace/workspace';

/**
 * 篩選列：左邊是「看哪份資料」（版本、聯盟、帳號），接著是日期範圍；匯率換算方式靠右，
 * 只有至少一筆紀錄換算得出神聖石價值時才顯示（全部無匯率時切換也沒有差別）。
 * 帳號只有一個時不顯示帳號選單。選單切換只讀本機帳本；要取得新紀錄請按「立即同步」。
 */
const { workspace } = defineProps<{ workspace: SalesAnalyticsWorkspace }>();

const RANGES: readonly DateRangePreset[] = ['7d', '30d', '90d', 'all'];

const sourceKey = computed(() =>
  workspace.source.value ? ledgerSourceKey(workspace.source.value) : '',
);
const onSource = (key: unknown) => {
  if (typeof key === 'string') void workspace.selectSource(key);
};
const onLeague = (league: unknown) => {
  if (typeof league === 'string') void workspace.selectLeague(league);
};
const onAccount = (account: unknown) => {
  if (typeof account === 'string') void workspace.selectAccount(account);
};
const onRange = (value: unknown) => {
  // 切到自訂時沿用目前的起訖，再由日期欄位調整
  if (value === 'custom') workspace.setCustomRange(workspace.range.value);
  const preset = RANGES.find((entry) => entry === value);
  if (preset) workspace.setRangePreset(preset);
};
/** 自訂起訖：以本地日期的整天為單位 */
const toDateInput = (time: number | undefined) => {
  if (time === undefined) return '';
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const fromDateInput = (value: string, endOfDay: boolean) => {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return undefined;
  return endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999).getTime()
    : new Date(year, month - 1, day).getTime();
};
const rangeFrom = computed(() => toDateInput(workspace.range.value.from));
const rangeTo = computed(() => toDateInput(workspace.range.value.to));
const onCustomDate = (edge: 'from' | 'to', event: Event) => {
  const { [edge]: _previous, ...rest } = workspace.range.value;
  const time = fromDateInput((event.target as HTMLInputElement).value, edge === 'to');
  workspace.setCustomRange(time === undefined ? rest : { ...rest, [edge]: time });
};
const onValuation = (value: unknown) => {
  if (value === 'sale-time' || value === 'live') workspace.valuationMode.value = value;
};

const DATE_INPUT =
  'h-[var(--control-height-sm)] rounded-md border border-input bg-background px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-control)] text-foreground [color-scheme:inherit] focus:outline-none focus:ring-1 focus:ring-ring';
</script>

<template>
  <div
    data-ma-filter-bar
    class="flex flex-wrap items-center gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
  >
    <Select
      :model-value="sourceKey"
      :disabled="workspace.sourceOptions.value.length === 0"
      @update:model-value="onSource"
    >
      <SelectTrigger
        size="sm"
        class="w-auto max-w-[260px]"
        data-ma-source
        :aria-label="t('marketAnalytics.source.label')"
      >
        <SelectValue :placeholder="t('marketAnalytics.source.label')" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem
          v-for="option in workspace.sourceOptions.value"
          :key="option.key"
          :value="option.key"
        >
          {{ sourceLabel(option) }}
          <span v-if="!option.open" class="text-muted-foreground">
            · {{ t('marketAnalytics.league.viewOnly') }}
          </span>
        </SelectItem>
      </SelectContent>
    </Select>
    <Select
      :model-value="workspace.partition.value?.league ?? ''"
      :disabled="workspace.leagueOptions.value.length === 0"
      @update:model-value="onLeague"
    >
      <SelectTrigger
        size="sm"
        class="w-auto max-w-[320px]"
        data-ma-league
        :aria-label="t('marketAnalytics.league.label')"
      >
        <SelectValue :placeholder="t('marketAnalytics.league.label')" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem
          v-for="option in workspace.leagueOptions.value"
          :key="option.league"
          :value="option.league"
        >
          <span class="min-w-0 flex-1 truncate" :title="option.text">{{ option.text }}</span>
          <span class="text-muted-foreground tabular-nums">({{ option.count }})</span>
          <span v-if="!option.syncable" class="text-muted-foreground">
            · {{ t('marketAnalytics.league.viewOnly') }}
          </span>
        </SelectItem>
      </SelectContent>
    </Select>
    <Select
      v-if="workspace.accountOptions.value.length > 1"
      :model-value="workspace.partition.value?.account ?? ''"
      @update:model-value="onAccount"
    >
      <SelectTrigger
        size="sm"
        class="w-auto max-w-[260px]"
        data-ma-account
        :aria-label="t('marketAnalytics.account.label')"
      >
        <SelectValue :placeholder="t('marketAnalytics.account.label')" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem
          v-for="account in workspace.accountOptions.value"
          :key="account"
          :value="account"
        >
          {{ accountLabel(account) }}
        </SelectItem>
      </SelectContent>
    </Select>
    <ToggleGroup
      :model-value="workspace.rangePreset.value"
      type="single"
      variant="outline"
      size="sm"
      :aria-label="t('marketAnalytics.range.label')"
      @update:model-value="onRange"
    >
      <ToggleGroupItem
        v-for="preset in RANGES"
        :key="preset"
        :value="preset"
        class="data-[state=on]:font-semibold"
      >
        {{ t(`marketAnalytics.range.${preset}`) }}
      </ToggleGroupItem>
      <ToggleGroupItem value="custom" class="data-[state=on]:font-semibold">
        {{ t('marketAnalytics.range.custom') }}
      </ToggleGroupItem>
    </ToggleGroup>
    <div
      v-if="workspace.rangePreset.value === 'custom'"
      class="flex items-center gap-[var(--pxd-space-xs)]"
      data-ma-custom-range
    >
      <input
        type="date"
        :value="rangeFrom"
        :aria-label="t('marketAnalytics.range.from')"
        :class="DATE_INPUT"
        @change="onCustomDate('from', $event)"
      />
      <span class="text-muted-foreground">–</span>
      <input
        type="date"
        :value="rangeTo"
        :aria-label="t('marketAnalytics.range.to')"
        :class="DATE_INPUT"
        @change="onCustomDate('to', $event)"
      />
    </div>
    <div
      v-if="workspace.canChooseValuation.value"
      class="ml-auto flex items-center gap-[var(--pxd-space-xs)]"
      data-ma-valuation
    >
      <ToggleGroup
        :model-value="workspace.valuationMode.value"
        type="single"
        variant="outline"
        size="sm"
        :aria-label="t('marketAnalytics.valuation.label')"
        @update:model-value="onValuation"
      >
        <ToggleGroupItem value="sale-time" class="data-[state=on]:font-semibold">{{
          t('marketAnalytics.valuation.saleTime')
        }}</ToggleGroupItem>
        <ToggleGroupItem value="live" class="data-[state=on]:font-semibold">{{
          t('marketAnalytics.valuation.live')
        }}</ToggleGroupItem>
      </ToggleGroup>
      <InfoHint
        :text="t('marketAnalytics.valuation.hint')"
        :label="t('marketAnalytics.valuation.hintLabel')"
      />
    </div>
  </div>
</template>
