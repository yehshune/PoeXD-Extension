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
import { ledgerSourceKey } from './sales-workspace/ledger-picker';
import type { DateRangePreset, SalesAnalyticsWorkspace } from './sales-workspace/workspace';

/**
 * 篩選列：左側為「帳本來源」（版本、聯盟、帳號），右側為「時間區間」（預設區間或自訂起訖），
 * 兩組明確分邊。帳號只有一個時不顯示帳號選單；選單切換只讀本機帳本，不主動打官方 API。
 */
const { ledger, period } = defineProps<{
  ledger: SalesAnalyticsWorkspace['ledger'];
  period: SalesAnalyticsWorkspace['period'];
}>();

const RANGES: readonly DateRangePreset[] = ['7d', '30d', '90d', 'all'];

const sourceKey = computed(() =>
  ledger.view.value.source ? ledgerSourceKey(ledger.view.value.source) : '',
);
const onSource = (key: unknown) => {
  if (typeof key === 'string') void ledger.selectSource(key);
};
const onLeague = (league: unknown) => {
  if (typeof league === 'string') void ledger.selectLeague(league);
};
const onAccount = (account: unknown) => {
  if (typeof account === 'string') void ledger.selectAccount(account);
};
const onRange = (value: unknown) => {
  if (value === 'custom') period.setCustomRange(period.view.value.range);
  const preset = RANGES.find((entry) => entry === value);
  if (preset) period.setPreset(preset);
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
const rangeFrom = computed(() => toDateInput(period.view.value.range.from));
const rangeTo = computed(() => toDateInput(period.view.value.range.to));
const onCustomDate = (edge: 'from' | 'to', event: Event) => {
  const { [edge]: _previous, ...rest } = period.view.value.range;
  const time = fromDateInput((event.target as HTMLInputElement).value, edge === 'to');
  period.setCustomRange(time === undefined ? rest : { ...rest, [edge]: time });
};

const DATE_INPUT =
  'ma-field h-[var(--control-height-sm)] px-2 text-[length:var(--pxd-font-control)] tabular-nums [color-scheme:inherit]';
</script>

<template>
  <div data-ma-filter-bar class="ma-filter-bar border-b">
    <div
      class="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-2.5"
    >
      <div class="flex flex-wrap items-center gap-2">
        <Select
          :model-value="sourceKey"
          :disabled="ledger.view.value.sourceOptions.length === 0"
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
              v-for="option in ledger.view.value.sourceOptions"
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
          :model-value="ledger.view.value.partition?.league ?? ''"
          :disabled="ledger.view.value.leagueOptions.length === 0"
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
              v-for="option in ledger.view.value.leagueOptions"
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
          v-if="ledger.view.value.accountOptions.length > 1"
          :model-value="ledger.view.value.partition?.account ?? ''"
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
              v-for="account in ledger.view.value.accountOptions"
              :key="account"
              :value="account"
            >
              {{ accountLabel(account) }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <ToggleGroup
          :model-value="period.view.value.preset"
          type="single"
          variant="outline"
          size="sm"
          :aria-label="t('marketAnalytics.range.label')"
          @update:model-value="onRange"
        >
          <ToggleGroupItem v-for="preset in RANGES" :key="preset" :value="preset">
            {{ t(`marketAnalytics.range.${preset}`) }}
          </ToggleGroupItem>
          <ToggleGroupItem value="custom">
            {{ t('marketAnalytics.range.custom') }}
          </ToggleGroupItem>
        </ToggleGroup>
        <div
          v-if="period.view.value.preset === 'custom'"
          class="flex items-center gap-1.5"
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
      </div>
    </div>
  </div>
</template>
