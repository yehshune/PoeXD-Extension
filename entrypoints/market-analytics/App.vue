<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
import { Settings } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { TooltipProvider } from '@/components/ui/tooltip';
import { provideSaleCurrency } from '@/components/market-analytics/currency-context';
import LedgerSettingsDrawer from '@/components/market-analytics/LedgerSettingsDrawer.vue';
import ItemDetailView from '@/components/market-analytics/item-detail/ItemDetailView.vue';
import SalesFilterBar from '@/components/market-analytics/SalesFilterBar.vue';
import SalesKpiRow from '@/components/market-analytics/SalesKpiRow.vue';
import SalesRanking from '@/components/market-analytics/SalesRanking.vue';
import SalesTable from '@/components/market-analytics/SalesTable.vue';
import SalesTrendChart from '@/components/market-analytics/SalesTrendChart.vue';
import SyncQuotaStatus from '@/components/market-analytics/SyncQuotaStatus.vue';
import { describeSyncQuota } from '@/components/market-analytics/sync-quota';
import { createChromeSalesHost } from '@/components/market-analytics/sales-workspace/chrome-host';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import PriceWatchPane from '@/components/market-analytics/price-watch/PriceWatchPane.vue';
import { createChromePriceWatchHost } from '@/components/market-analytics/price-watch-workspace/chrome-host';
import { parseFocusHash } from '@/utils/market-analytics/page-focus';
import { useLedgerManagement } from '@/components/market-analytics/useLedgerManagement';
import { accountLabel, formatSyncQuota } from '@/components/market-analytics/format';
import { getActiveDisplayLocaleRef, t } from '@/utils/i18n';
import { loadExtensionJson } from '@/utils/extension-json-cache';
import { loadCurrencyNames } from '@/utils/market-analytics/sale-text-localizer';

const { host, toasts } = createChromeSalesHost();
const workspace = createSalesAnalyticsWorkspace(host);
const ledger = useLedgerManagement(workspace, host);

const priceWatchHost = createChromePriceWatchHost(host.toast);

type ModuleId = 'sales' | 'price-watch';
const MODULES: readonly { id: ModuleId; label: () => string }[] = [
  { id: 'sales', label: () => t('marketAnalytics.module.sales') },
  { id: 'price-watch', label: () => t('marketAnalytics.module.priceWatch') },
];
const activeModule = shallowRef<ModuleId>('sales');

const loadError = shallowRef<string | null>(null);
const settingsOpen = shallowRef(false);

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

/**
 * 內容區的狀態：載入中 → 這個聯盟沒有紀錄 → 這段日期沒有成交 → 有資料。
 * 只有「有資料」才顯示關鍵數字、營收圖與表格；其他狀態只留一句說明，不放一排空白的 0。
 */
const phase = computed(() => {
  if (workspace.isLoading.value && workspace.records.value.length === 0) return 'loading';
  if (workspace.records.value.length === 0) return 'no-records';
  if (workspace.kpis.value.count === 0) return 'empty-range';
  return 'ready';
});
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
const onGranularity = (value: unknown) => {
  if (value === 'day' || value === 'week') workspace.setGranularity(value);
};

// 進入詳細檢視時捲到頂端（總覽的關鍵數字與營收圖會收起來），返回時回到原本看到的位置
let overviewScroll = 0;
watch(
  () => workspace.targetKey.value,
  async (next, previous) => {
    if (next === previous) return;
    if (previous === null) overviewScroll = window.scrollY;
    await nextTick();
    window.scrollTo({ top: next === null ? overviewScroll : 0 });
  },
);

// 每 30 秒重算一次，讓限速解除或額度回補後按鈕與文字跟著恢復
const now = shallowRef(Date.now());
const clock = setInterval(() => {
  now.value = Date.now();
}, 30_000);
const quota = computed(() => describeSyncQuota(ledger.status.value, now.value));
// 短時間上限常常只擋幾十秒：在解除的那一刻就重算，不用等下一個 30 秒
let release: ReturnType<typeof setTimeout> | undefined;
watch(
  () => (quota.value.kind === 'throttled' || quota.value.kind === 'locked' ? quota.value.until : 0),
  (until) => {
    clearTimeout(release);
    const wait = until - Date.now();
    if (until > 0) {
      release = setTimeout(
        () => {
          now.value = Date.now();
        },
        Math.max(0, wait) + 250,
      );
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  clearInterval(clock);
  clearTimeout(release);
});
const syncButtonTitle = computed(() => {
  if (workspace.partition.value && !workspace.canSync.value) {
    return t('marketAnalytics.sync.viewOnly');
  }
  if (!quota.value.manualAllowed) return formatSyncQuota(quota.value);
  // 看「全部帳號」時同步的是分頁上登入的帳號
  const target = workspace.syncPartition.value;
  return workspace.showsAllAccounts.value && target
    ? t('marketAnalytics.sync.accountTarget', { account: accountLabel(target.account) })
    : undefined;
});

const onFocus = () => {
  if (!loadError.value) void workspace.refreshSources().catch(() => undefined);
};

/** 從市集分頁開啟時網址帶著那個分頁的版本與聯盟；選取後清掉，同一個分頁再開一次也會重新選 */
const takeFocusFromHash = () => {
  if (!location.hash) return false;
  const focus = parseFocusHash(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  if (focus) workspace.queueFocus(focus);
  return focus !== undefined;
};
const onHashChange = () => {
  if (!takeFocusFromHash() || loadError.value) return;
  ledger.refreshAll().catch((error: unknown) => {
    console.warn('[MarketAnalytics] 依分頁切換版本與聯盟後重新讀取失敗:', error);
  });
};
onBeforeUnmount(() => {
  window.removeEventListener('focus', onFocus);
  window.removeEventListener('hashchange', onHashChange);
});

onMounted(async () => {
  window.addEventListener('focus', onFocus);
  window.addEventListener('hashchange', onHashChange);
  takeFocusFromHash();
  try {
    await ledger.refreshAll();
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error);
  }
});
</script>

<template>
  <TooltipProvider :delay-duration="150">
    <div
      class="mx-auto flex min-h-screen max-w-[1320px] flex-col text-[length:var(--pxd-font-body)]"
    >
      <header
        class="flex flex-wrap items-center gap-x-[var(--pxd-space-2xl)] gap-y-[var(--pxd-space-sm)] border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
      >
        <h1 class="m-0 text-[length:var(--pxd-font-heading)] font-semibold">
          {{ t('marketAnalytics.title') }}
        </h1>
        <nav class="flex items-stretch gap-[var(--pxd-space-xs)]" aria-label="modules">
          <button
            v-for="module in MODULES"
            :key="module.id"
            type="button"
            :data-ma-module="module.id"
            :aria-current="activeModule === module.id ? 'page' : undefined"
            class="border-0 border-b-2 bg-transparent px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)]"
            :class="
              activeModule === module.id
                ? 'border-primary font-medium'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            "
            @click="activeModule = module.id"
          >
            {{ module.label() }}
          </button>
        </nav>
        <div
          v-if="activeModule === 'sales'"
          class="ml-auto flex min-w-0 items-center gap-[var(--pxd-space-md)]"
        >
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

      <PriceWatchPane v-if="activeModule === 'price-watch'" :host="priceWatchHost" />

      <template v-else>
        <p
          v-if="loadError"
          class="m-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-lg)] text-destructive"
        >
          {{ t('marketAnalytics.error', { message: loadError }) }}
        </p>

        <SalesFilterBar :workspace="workspace" />

        <LedgerSettingsDrawer v-model:open="settingsOpen" :ledger="ledger" />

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
            v-if="phase === 'loading'"
            data-ma-loading
            class="m-0 px-[var(--pxd-space-xl)] py-[var(--pxd-space-2xl)] text-muted-foreground"
          >
            {{ t('marketAnalytics.loading') }}
          </p>
          <p
            v-else-if="phase === 'no-records'"
            data-ma-no-records
            class="m-0 max-w-[640px] px-[var(--pxd-space-xl)] py-[var(--pxd-space-2xl)] leading-relaxed text-muted-foreground"
          >
            {{ noRecordsMessage }}
          </p>
          <div
            v-else-if="phase === 'empty-range'"
            data-ma-empty-range
            class="flex flex-wrap items-center gap-[var(--pxd-space-md)] px-[var(--pxd-space-xl)] py-[var(--pxd-space-2xl)] text-muted-foreground"
          >
            <span>{{ t('marketAnalytics.range.empty') }}</span>
            <Button
              v-if="workspace.rangePreset.value !== 'all'"
              variant="outline"
              size="sm"
              data-ma-show-all
              @click="workspace.setRangePreset('all')"
            >
              {{ t('marketAnalytics.range.showAll') }}
            </Button>
          </div>

          <!-- 選了某件物品時整個內容區換成這件物品的詳細檢視（它有自己的概況與售價走勢），返回後回到總覽 -->
          <ItemDetailView
            v-else-if="workspace.target.value"
            :target="workspace.target.value"
            :detail="workspace.itemDetail.value"
            :kpis="workspace.targetKpis.value"
            :rows="workspace.detailRows.value"
            :sales="workspace.detailSales.value"
            :filters="workspace.modFilters.value"
            :focus-mod="workspace.focusMod.value"
            :focus-series="workspace.focusSeries.value"
            :focus-values="workspace.focusValues.value"
            :localizer="workspace.localizer.value"
            :day-filter="workspace.selectedDay.value"
            @close="workspace.clearComparison"
            @focus="workspace.focusOn"
            @set-filter="workspace.setModFilter"
            @clear-filters="workspace.clearModFilters"
            @clear-day="workspace.selectedDay.value = null"
            @export-csv="workspace.exportCsv"
          />

          <template v-else>
            <SalesKpiRow
              :kpis="workspace.kpis.value"
              :localizer="workspace.localizer.value"
              @jump="workspace.jumpToSale"
            />

            <section class="border-b border-border" data-ma-trend>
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
              <div
                class="px-[var(--pxd-space-xl)] pb-[var(--pxd-space-sm)] pt-[var(--pxd-space-sm)]"
              >
                <SalesTrendChart
                  :buckets="workspace.trend.value"
                  :selected="workspace.selectedDay.value"
                  :granularity="workspace.granularity.value"
                  :show-value="workspace.canConvert.value"
                  @select="workspace.toggleDay"
                />
              </div>
            </section>

            <div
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
                :show-value="workspace.canConvert.value"
                :show-account="workspace.showsAllAccounts.value"
                @update:query="workspace.query.value = $event"
                @update:currency="workspace.currency.value = $event"
                @open="workspace.openSale"
                @clear-day="workspace.selectedDay.value = null"
                @export-csv="workspace.exportCsv"
              />
              <aside
                data-ma-rail
                class="pxd-scrollbar border-t border-border lg:sticky lg:top-0 lg:max-h-screen lg:overflow-y-auto lg:border-t-0"
              >
                <SalesRanking
                  :rows="workspace.ranking.value"
                  :kind="workspace.rankingKind.value"
                  :selected="workspace.targetKey.value"
                  :show-kinds="workspace.hasMixedKinds.value"
                  :show-value="workspace.canConvert.value"
                  @update:kind="workspace.rankingKind.value = $event"
                  @select="workspace.selectTarget"
                />
              </aside>
            </div>
          </template>
        </template>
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
  </TooltipProvider>
</template>
