<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
import { Settings } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { provideSaleCurrency } from '@/components/market-analytics/currency-context';
import LedgerSettingsDrawer from '@/components/market-analytics/LedgerSettingsDrawer.vue';
import ItemDetailView from '@/components/market-analytics/item-detail/ItemDetailView.vue';
import SalesKpiRow from '@/components/market-analytics/SalesKpiRow.vue';
import SalesRanking from '@/components/market-analytics/SalesRanking.vue';
import SalesTable from '@/components/market-analytics/SalesTable.vue';
import SalesTrendChart from '@/components/market-analytics/SalesTrendChart.vue';
import SyncQuotaStatus from '@/components/market-analytics/SyncQuotaStatus.vue';
import { describeSyncQuota } from '@/components/market-analytics/sync-quota';
import { createChromeSalesHost } from '@/components/market-analytics/sales-workspace/chrome-host';
import {
  createSalesAnalyticsWorkspace,
  type DateRangePreset,
} from '@/components/market-analytics/sales-workspace/workspace';
import { useLedgerManagement } from '@/components/market-analytics/useLedgerManagement';
import { accountLabel, formatTime, sourceLabel } from '@/components/market-analytics/format';
import { ledgerSourceKey } from '@/components/market-analytics/sales-workspace/ledger-picker';
import { getActiveDisplayLocaleRef, t } from '@/utils/i18n';
import { loadExtensionJson } from '@/utils/extension-json-cache';
import { loadCurrencyNames } from '@/utils/market-analytics/sale-text-localizer';

const { host, toasts } = createChromeSalesHost();
const workspace = createSalesAnalyticsWorkspace(host);
const ledger = useLedgerManagement(workspace, host);

const loadError = shallowRef<string | null>(null);
const settingsOpen = shallowRef(false);
const RANGES: readonly DateRangePreset[] = ['7d', '30d', '90d', 'all'];

// 通貨圖示依遊戲版本；其他通貨的譯名來自官方 trade-static
const gameVersion = computed(() => workspace.source.value?.gameVersion ?? 'poe1');
const currencyNames = shallowRef<Readonly<Record<string, string>>>({});
const displayLocale = getActiveDisplayLocaleRef();
watch(
  [gameVersion, displayLocale],
  async ([version, locale]) => {
    try {
      const names = await loadCurrencyNames(loadExtensionJson, { version, locale });
      if (version === gameVersion.value && locale === displayLocale.value)
        currencyNames.value = names;
    } catch (error) {
      console.warn('[MarketAnalytics] 無法載入通貨譯名，改顯示通貨代碼:', error);
      currencyNames.value = {};
    }
  },
  { immediate: true },
);
provideSaleCurrency({
  version: gameVersion,
  localizedName: (code) => currencyNames.value[code],
});

// 選單切換只讀本機帳本；要取得新紀錄請按「立即同步」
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
const showNoRecords = computed(
  () =>
    workspace.partition.value !== null &&
    !workspace.isLoading.value &&
    workspace.records.value.length === 0,
);
const syncButtonTitle = computed(() =>
  workspace.partition.value && !workspace.canSync.value
    ? t('marketAnalytics.sync.viewOnly')
    : undefined,
);
const emptyMessage = computed(() =>
  workspace.sourceOptions.value.length === 0
    ? t('marketAnalytics.partition.empty')
    : t('marketAnalytics.league.empty'),
);
const noRecordsMessage = computed(() =>
  workspace.canSync.value
    ? t('marketAnalytics.partition.noRecords')
    : t('marketAnalytics.sync.viewOnly'),
);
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
const onGranularity = (value: unknown) => {
  if (value === 'day' || value === 'week') workspace.setGranularity(value);
};

// 每 30 秒重算一次，讓限速解除或額度回補後按鈕與文字跟著恢復
const now = shallowRef(Date.now());
const clock = setInterval(() => {
  now.value = Date.now();
}, 30_000);
onBeforeUnmount(() => clearInterval(clock));
const quota = computed(() => describeSyncQuota(ledger.status.value, now.value));

const onFocus = () => {
  if (!loadError.value) void workspace.refreshSources().catch(() => undefined);
};
onBeforeUnmount(() => window.removeEventListener('focus', onFocus));

onMounted(async () => {
  window.addEventListener('focus', onFocus);
  try {
    await ledger.refreshAll();
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error);
  }
});
</script>

<template>
  <div class="mx-auto flex min-h-screen max-w-[1320px] flex-col text-[length:var(--pxd-font-body)]">
    <header
      class="flex flex-wrap items-center gap-x-[var(--pxd-space-2xl)] gap-y-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    >
      <h1 class="m-0 text-[length:var(--pxd-font-heading)] font-semibold">
        {{ t('marketAnalytics.title') }}
      </h1>
      <nav class="flex items-stretch gap-[var(--pxd-space-xs)]" aria-label="modules">
        <span
          data-ma-module="sales"
          aria-current="page"
          class="border-b-2 border-primary px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] font-medium"
        >
          {{ t('marketAnalytics.module.sales') }}
        </span>
        <span
          data-ma-module="price-watch"
          aria-disabled="true"
          class="border-b-2 border-transparent px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] text-muted-foreground"
        >
          {{ t('marketAnalytics.module.priceWatch') }}
          <span class="text-[length:var(--pxd-font-micro)]"
            >· {{ t('marketAnalytics.module.soon') }}</span
          >
        </span>
      </nav>
      <div class="ml-auto flex min-w-0 items-center gap-[var(--pxd-space-md)]">
        <SyncQuotaStatus
          v-if="ledger.status.value"
          :last-sync-at="ledger.status.value.lastSyncAt"
          :quota="quota"
        />
        <Button
          size="sm"
          :disabled="!workspace.canSync.value || ledger.isSyncing.value || !quota.manualAllowed"
          :title="syncButtonTitle"
          data-ma-sync-now
          @click="ledger.syncNow()"
        >
          {{
            ledger.isSyncing.value
              ? t('marketAnalytics.sync.syncing')
              : t('marketAnalytics.sync.now')
          }}
        </Button>
        <Button
          variant="outline"
          size="sm"
          :aria-label="t('marketAnalytics.settings.title')"
          :title="t('marketAnalytics.settings.title')"
          data-ma-settings-toggle
          @click="settingsOpen = true"
        >
          <Settings class="size-[var(--control-icon-default)]" aria-hidden="true" />
        </Button>
      </div>
    </header>

    <p
      v-if="loadError"
      class="m-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)] text-destructive"
    >
      {{ t('marketAnalytics.error', { message: loadError }) }}
    </p>

    <div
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
          class="h-[var(--control-height-sm)] rounded-md border border-input bg-background px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-control)] text-foreground [color-scheme:inherit] focus:outline-none focus:ring-1 focus:ring-ring"
          @change="onCustomDate('from', $event)"
        />
        <span class="text-muted-foreground">–</span>
        <input
          type="date"
          :value="rangeTo"
          :aria-label="t('marketAnalytics.range.to')"
          class="h-[var(--control-height-sm)] rounded-md border border-input bg-background px-[var(--pxd-space-sm)] text-[length:var(--pxd-font-control)] text-foreground [color-scheme:inherit] focus:outline-none focus:ring-1 focus:ring-ring"
          @change="onCustomDate('to', $event)"
        />
      </div>
      <ToggleGroup
        :model-value="workspace.valuationMode.value"
        type="single"
        variant="outline"
        size="sm"
        class="ml-auto"
        :title="t('marketAnalytics.valuation.hint')"
        @update:model-value="onValuation"
      >
        <ToggleGroupItem value="sale-time" class="data-[state=on]:font-semibold">{{
          t('marketAnalytics.valuation.saleTime')
        }}</ToggleGroupItem>
        <ToggleGroupItem value="live" class="data-[state=on]:font-semibold">{{
          t('marketAnalytics.valuation.live')
        }}</ToggleGroupItem>
      </ToggleGroup>
    </div>

    <LedgerSettingsDrawer
      v-model:open="settingsOpen"
      :ledger="ledger"
      :partition="workspace.partition.value"
    />

    <div
      v-if="ledger.unidentified.value"
      data-ma-unidentified
      class="flex flex-wrap items-center gap-[var(--pxd-space-md)] border-b border-border bg-muted/30 px-[var(--pxd-space-xl)] py-[var(--pxd-space-sm)]"
    >
      <span>{{
        t('marketAnalytics.unidentified.notice', { count: ledger.unidentified.value.count })
      }}</span>
      <Button
        v-for="account in ledger.mergeTargets.value"
        :key="account"
        variant="outline"
        size="sm"
        @click="ledger.mergeInto(account)"
      >
        {{ t('marketAnalytics.unidentified.mergeInto', { account: accountLabel(account) }) }}
      </Button>
      <span
        v-if="ledger.mergeTargets.value.length === 0"
        class="text-[length:var(--pxd-font-caption)] text-muted-foreground"
      >
        {{ t('marketAnalytics.unidentified.noTarget') }}
      </span>
    </div>

    <p
      v-if="!loadError && !workspace.isLoading.value && !workspace.partition.value"
      data-ma-empty
      class="m-0 max-w-[640px] px-[var(--pxd-space-xl)] py-[var(--pxd-space-2xl)] leading-relaxed text-muted-foreground"
    >
      {{ emptyMessage }}
    </p>

    <template v-else-if="workspace.partition.value">
      <p
        v-if="showNoRecords"
        data-ma-no-records
        class="m-0 border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)] text-muted-foreground"
      >
        {{ noRecordsMessage }}
      </p>
      <SalesKpiRow :kpis="workspace.kpis.value" @jump="workspace.jumpToSale" />

      <section class="border-b border-border">
        <header
          class="flex items-center justify-between px-[var(--pxd-space-xl)] pt-[var(--pxd-space-md)]"
        >
          <h2 class="m-0 text-[length:var(--pxd-font-section-title)] font-semibold">
            {{ t('marketAnalytics.trend.title') }}
          </h2>
          <ToggleGroup
            :model-value="workspace.granularity.value"
            type="single"
            variant="outline"
            size="sm"
            @update:model-value="onGranularity"
          >
            <ToggleGroupItem value="day" class="data-[state=on]:font-semibold">{{
              t('marketAnalytics.trend.day')
            }}</ToggleGroupItem>
            <ToggleGroupItem value="week" class="data-[state=on]:font-semibold">{{
              t('marketAnalytics.trend.week')
            }}</ToggleGroupItem>
          </ToggleGroup>
        </header>
        <div class="px-[var(--pxd-space-xl)] pb-[var(--pxd-space-sm)] pt-[var(--pxd-space-sm)]">
          <SalesTrendChart
            :buckets="workspace.trend.value"
            :selected="workspace.selectedDay.value"
            @select="workspace.toggleDay"
          />
        </div>
      </section>

      <!-- 選了某件物品時，下方整塊換成這件物品的詳細檢視；沒選時是售出紀錄與營收排行 -->
      <ItemDetailView
        v-if="workspace.target.value"
        :target="workspace.target.value"
        :detail="workspace.itemDetail.value"
        :rows="workspace.detailRows.value"
        :filters="workspace.modFilters.value"
        :focus-mod="workspace.focusMod.value"
        :focus-series="workspace.focusSeries.value"
        :focus-values="workspace.focusValues.value"
        :highlighted="workspace.highlightedItemId.value"
        :localizer="workspace.localizer.value"
        :day-filter="workspace.selectedDay.value"
        @close="workspace.clearComparison"
        @jump="workspace.jumpToSale"
        @focus="workspace.focusOn"
        @set-filter="workspace.setModFilter"
        @clear-filters="workspace.clearModFilters"
        @clear-day="workspace.selectedDay.value = null"
        @export-csv="workspace.exportCsv"
      />
      <div
        v-else
        class="grid items-start lg:grid-cols-[minmax(0,2fr)_minmax(360px,1fr)] lg:[&>*:first-child]:border-r lg:[&>*:first-child]:border-border"
      >
        <SalesTable
          :rows="workspace.tableRows.value"
          :query="workspace.query.value"
          :currency="workspace.currency.value"
          :currencies="workspace.currencies.value"
          :highlighted="workspace.highlightedItemId.value"
          :localizer="workspace.localizer.value"
          :day-filter="workspace.selectedDay.value"
          @update:query="workspace.query.value = $event"
          @update:currency="workspace.currency.value = $event"
          @pick-mod="workspace.pickMod"
          @clear-day="workspace.selectedDay.value = null"
          @export-csv="workspace.exportCsv"
        />
        <aside
          data-ma-rail
          class="border-t border-border lg:sticky lg:top-0 lg:max-h-screen lg:overflow-y-auto lg:border-t-0"
        >
          <SalesRanking
            :rows="workspace.ranking.value"
            :kind="workspace.rankingKind.value"
            :selected="workspace.targetKey.value"
            @update:kind="workspace.rankingKind.value = $event"
            @select="workspace.selectTarget"
          />
        </aside>
      </div>
    </template>

    <p
      class="m-0 mt-auto px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
    >
      {{ t('marketAnalytics.privacyNote') }}
    </p>

    <div
      class="pointer-events-none fixed bottom-[var(--pxd-space-xl)] right-[var(--pxd-space-xl)] flex flex-col items-end gap-[var(--pxd-space-sm)]"
      aria-live="polite"
    >
      <div
        v-for="toast in toasts"
        :key="toast.id"
        role="status"
        class="pointer-events-auto border border-border bg-background px-[var(--pxd-space-lg)] py-[var(--pxd-space-sm)] shadow-lg"
        :class="
          toast.tone === 'error'
            ? 'text-destructive'
            : toast.tone === 'success'
              ? 'text-primary'
              : ''
        "
      >
        {{ toast.message }}
      </div>
    </div>
  </div>
</template>
