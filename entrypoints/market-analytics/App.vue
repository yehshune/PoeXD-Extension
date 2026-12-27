<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
import { RefreshCw, Settings, X } from '@lucide/vue';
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
import type { PageToast } from '@/components/market-analytics/sales-workspace/chrome-host';
import type { SalesAnalyticsHost } from '@/components/market-analytics/sales-workspace/host';
import { createSaleModAnalyzer } from '@/components/market-analytics/sales-workspace/sale-mod-analyzer';
import { createSalesAnalyticsWorkspace } from '@/components/market-analytics/sales-workspace/workspace';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import { parseFocusHash } from '@/utils/market-analytics/page-focus';
import { useLedgerManagement } from '@/components/market-analytics/useLedgerManagement';
import { accountLabel, formatSyncQuota } from '@/components/market-analytics/format';
import { getActiveDisplayLocaleRef, t } from '@/utils/i18n';
import { loadExtensionJson } from '@/utils/extension-json-cache';
import { loadCurrencyNames } from '@/utils/market-analytics/sale-text-localizer';

const { host } = defineProps<{ host: SalesAnalyticsHost; toasts: readonly PageToast[] }>();
const workspace = createSalesAnalyticsWorkspace(host, {
  analyzer: createSaleModAnalyzer(loadExtensionJson),
});
const { view: ledgerView } = workspace.ledger;
const { view: periodView } = workspace.period;
const { view: overviewView } = workspace.overview;
const { view: detailView } = workspace.detail;
const { view: tableView } = workspace.table;
const ledgerManagement = useLedgerManagement(workspace.ledger, host);

const loadError = shallowRef<string | null>(null);
const settingsOpen = shallowRef(false);

// 通貨圖示依遊戲版本；其他通貨的譯名來自官方 trade-static
const gameVersion = computed(() => ledgerView.value.source?.gameVersion ?? 'poe1');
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

const emptyMessage = computed(() =>
  ledgerView.value.sourceOptions.length === 0
    ? t('marketAnalytics.partition.empty')
    : t('marketAnalytics.league.empty'),
);
const syncBlockedMessage = computed(() => {
  const state = ledgerView.value.syncability;
  if (state.ok) return undefined;
  return state.reason === 'account-mismatch'
    ? t('marketAnalytics.sync.accountMismatch', { account: accountLabel(state.openAccount) })
    : t('marketAnalytics.sync.viewOnly');
});
const noRecordsMessage = computed(() =>
  ledgerView.value.canSync
    ? t('marketAnalytics.partition.noRecords')
    : (syncBlockedMessage.value ?? t('marketAnalytics.sync.viewOnly')),
);
const onGranularity = (value: unknown) => {
  if (value === 'day' || value === 'week') workspace.period.setGranularity(value);
};

// 依實際顯示的物品捲動：進入詳細檢視時捲到頂端（總覽的關鍵數字與營收圖會收起來），返回時回到原本看到的位置。
// 位置只在使用者打開物品時記住：換日期造成的退回與重新打開可能經過很短的頁面，那時的位置不是使用者看的地方
let overviewScroll = 0;
const openTarget = (key: string) => {
  overviewScroll = window.scrollY;
  workspace.detail.open(key);
};
const openSale = (record: SaleRecord) => {
  overviewScroll = window.scrollY;
  workspace.detail.openSale(record);
};
watch(
  () => detailView.value?.target.key ?? null,
  async (key) => {
    await nextTick();
    window.scrollTo({ top: key === null ? overviewScroll : 0 });
  },
);

// 每 30 秒重算一次，讓限速解除或額度回補後按鈕與文字跟著恢復
const now = shallowRef(Date.now());
const clock = setInterval(() => {
  now.value = Date.now();
}, 30_000);
const quota = computed(() => describeSyncQuota(ledgerManagement.status.value, now.value));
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
  if (ledgerView.value.partition && !ledgerView.value.canSync) {
    return syncBlockedMessage.value;
  }
  if (!quota.value.manualAllowed) return formatSyncQuota(quota.value);
  // 看「全部帳號」時同步的是分頁上登入的帳號
  const target = ledgerView.value.syncPartition;
  return ledgerView.value.showsAllAccounts && target
    ? t('marketAnalytics.sync.accountTarget', { account: accountLabel(target.account) })
    : undefined;
});

const onFocus = () => {
  if (!loadError.value) void workspace.ledger.refreshSources().catch(() => undefined);
};

/** 從市集分頁開啟時網址帶著那個分頁的版本與聯盟；選取後清掉，同一個分頁再開一次也會重新選 */
const takeFocusFromHash = () => {
  if (!location.hash) return false;
  const focus = parseFocusHash(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  if (focus) workspace.ledger.queueFocus(focus);
  return focus !== undefined;
};
const onHashChange = () => {
  if (!takeFocusFromHash() || loadError.value) return;
  ledgerManagement.refreshAll().catch((error: unknown) => {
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
    await ledgerManagement.refreshAll();
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error);
  }
});
</script>

<template>
  <TooltipProvider :delay-duration="150">
    <div
      data-ma-page
      class="flex min-h-screen flex-col bg-background text-[length:var(--pxd-font-body)] text-foreground"
    >
      <header class="ma-chrome-bar border-b">
        <div
          class="mx-auto flex min-h-14 max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-2"
        >
          <div class="flex items-center gap-4">
            <h1 class="ma-heading m-0 text-[length:var(--pxd-font-heading)]">
              {{ t('marketAnalytics.title') }}
            </h1>
            <span class="h-4 w-px bg-[var(--pxd-o-divider)]" aria-hidden="true" />
            <nav class="flex items-stretch gap-1" aria-label="modules">
              <span
                data-ma-module="sales"
                aria-current="page"
                class="border-b-2 border-[var(--pxd-o-mark,var(--primary))] px-2.5 py-1.5 text-[length:var(--pxd-font-secondary)] font-medium text-[var(--pxd-o-title,var(--foreground))]"
              >
                {{ t('marketAnalytics.module.sales') }}
              </span>
              <span
                data-ma-module="price-watch"
                aria-disabled="true"
                class="border-b-2 border-transparent px-2.5 py-1.5 text-[length:var(--pxd-font-secondary)] text-muted-foreground/75"
              >
                {{ t('marketAnalytics.module.priceWatch') }}
                <span class="ml-1 text-[length:var(--pxd-font-micro)] text-muted-foreground/65">
                  {{ t('marketAnalytics.module.soon') }}
                </span>
              </span>
            </nav>
          </div>

          <div class="ml-auto flex min-w-0 items-center gap-3">
            <SyncQuotaStatus
              v-if="ledgerManagement.status.value"
              :last-sync-at="ledgerManagement.status.value.lastSyncAt"
              :quota="quota"
            />
            <Button
              size="sm"
              :disabled="
                !ledgerView.canSync || ledgerManagement.isSyncing.value || !quota.manualAllowed
              "
              :title="syncButtonTitle"
              data-ma-sync-now
              @click="ledgerManagement.syncNow()"
            >
              <RefreshCw
                class="size-3.5"
                :class="ledgerManagement.isSyncing.value ? 'animate-spin' : ''"
                aria-hidden="true"
              />
              {{
                ledgerManagement.isSyncing.value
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
        </div>
      </header>

      <SalesFilterBar :ledger="workspace.ledger" :period="workspace.period" />

      <LedgerSettingsDrawer v-model:open="settingsOpen" :ledger="ledgerManagement" />

      <div v-if="loadError" class="border-b border-destructive/40 bg-destructive/10">
        <p class="m-0 mx-auto max-w-[1440px] px-6 py-3 text-destructive">
          {{ t('marketAnalytics.error', { message: loadError }) }}
        </p>
      </div>

      <div
        v-if="ledgerManagement.unidentified.value"
        data-ma-unidentified
        class="border-b border-[var(--pxd-o-edge)] bg-[var(--pxd-o-selected)]"
      >
        <div class="mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 px-6 py-2.5">
          <span class="text-[length:var(--pxd-font-secondary)] text-foreground">
            {{
              t('marketAnalytics.unidentified.notice', {
                count: ledgerManagement.unidentified.value.count,
              })
            }}
          </span>
          <Button
            v-for="account in ledgerManagement.mergeTargets.value"
            :key="account"
            variant="outline"
            size="sm"
            @click="ledgerManagement.mergeInto(account)"
          >
            {{ t('marketAnalytics.unidentified.mergeInto', { account: accountLabel(account) }) }}
          </Button>
          <span
            v-if="ledgerManagement.mergeTargets.value.length === 0"
            class="text-[length:var(--pxd-font-caption)] text-muted-foreground"
          >
            {{ t('marketAnalytics.unidentified.noTarget') }}
          </span>
        </div>
      </div>

      <main class="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-6 py-6">
        <div
          v-if="!loadError && !ledgerView.isLoading && !ledgerView.partition"
          data-ma-empty
          class="ma-panel max-w-[680px] p-6"
        >
          <p class="m-0 leading-relaxed text-muted-foreground">
            {{ emptyMessage }}
          </p>
        </div>

        <template v-else-if="ledgerView.partition">
          <div
            v-if="workspace.phase.value === 'loading'"
            data-ma-loading
            class="ma-panel max-w-[480px] p-6 text-muted-foreground"
          >
            {{ t('marketAnalytics.loading') }}
          </div>
          <div
            v-else-if="workspace.phase.value === 'no-records'"
            data-ma-no-records
            class="ma-panel max-w-[680px] p-6"
          >
            <p class="m-0 leading-relaxed text-muted-foreground">
              {{ noRecordsMessage }}
            </p>
          </div>
          <div
            v-else-if="workspace.phase.value === 'empty-range'"
            data-ma-empty-range
            class="ma-panel flex max-w-[680px] flex-wrap items-center gap-4 p-6 text-muted-foreground"
          >
            <span>{{ t('marketAnalytics.range.empty') }}</span>
            <Button
              v-if="periodView.preset !== 'all'"
              variant="outline"
              size="sm"
              data-ma-show-all
              @click="workspace.period.setPreset('all')"
            >
              {{ t('marketAnalytics.range.showAll') }}
            </Button>
          </div>

          <!-- 單一物品詳細檢視 -->
          <ItemDetailView
            v-else-if="detailView"
            class="ma-enter"
            :view="detailView"
            :localizer="workspace.localizer.value"
            :day-filter="periodView.selectedDay"
            @close="workspace.detail.close"
            @focus="workspace.detail.focusOn"
            @set-filter="workspace.detail.setModFilter"
            @clear-filters="workspace.detail.clearModFilters"
            @clear-day="workspace.period.clearDay"
            @export-csv="workspace.exportCsv"
          />

          <!-- 總覽：KPI 帶 → 雙欄分析首屏（左趨勢圖／右營收排行）→ 全寬售出明細表 -->
          <template v-else>
            <SalesKpiRow
              :kpis="overviewView.kpis"
              :localizer="workspace.localizer.value"
              @jump="workspace.table.jumpToSale"
            />

            <div class="grid items-stretch gap-6 lg:grid-cols-[minmax(0,1.75fr)_minmax(340px,1fr)]">
              <section class="ma-panel flex min-w-0 flex-col" data-ma-trend>
                <header
                  class="ma-panel-header flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                >
                  <div class="flex items-center gap-2">
                    <h2 class="ma-section-title m-0 text-[length:var(--pxd-font-section-title)]">
                      {{ t('marketAnalytics.trend.title') }}
                    </h2>
                    <button
                      v-if="periodView.selectedDay"
                      type="button"
                      data-active="true"
                      class="ma-chip inline-flex h-6 cursor-pointer items-center gap-1 px-2 text-[length:var(--pxd-font-micro)] tabular-nums"
                      :aria-label="
                        t('marketAnalytics.trend.clearFilter', {
                          date: periodView.selectedDay,
                        })
                      "
                      @click="workspace.period.clearDay"
                    >
                      {{ periodView.selectedDay }}
                      <X class="size-3" aria-hidden="true" />
                    </button>
                  </div>
                  <ToggleGroup
                    :model-value="periodView.granularity"
                    type="single"
                    variant="outline"
                    size="sm"
                    @update:model-value="onGranularity"
                  >
                    <ToggleGroupItem value="day">{{
                      t('marketAnalytics.trend.day')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="week">{{
                      t('marketAnalytics.trend.week')
                    }}</ToggleGroupItem>
                  </ToggleGroup>
                </header>
                <div class="flex flex-1 items-center px-4 py-3">
                  <SalesTrendChart
                    :buckets="overviewView.trend"
                    :selected="periodView.selectedDay"
                    :granularity="periodView.granularity"
                    :show-value="workspace.canConvert.value"
                    @select="workspace.period.toggleDay"
                  />
                </div>
              </section>

              <aside data-ma-rail class="ma-panel flex min-h-0 min-w-0 flex-col">
                <SalesRanking
                  :rows="overviewView.ranking"
                  :kind="overviewView.rankingKind"
                  :show-kinds="overviewView.hasMixedKinds"
                  :show-value="workspace.canConvert.value"
                  @update:kind="workspace.overview.showKind"
                  @select="openTarget"
                />
              </aside>
            </div>

            <SalesTable
              :rows="tableView.rows"
              :query="tableView.query"
              :currency="tableView.currency"
              :currencies="tableView.currencies"
              :jump="tableView.jump"
              :localizer="workspace.localizer.value"
              :day-filter="periodView.selectedDay"
              :show-value="workspace.canConvert.value"
              :show-account="ledgerView.showsAllAccounts"
              @update:query="workspace.table.search"
              @update:currency="workspace.table.filterCurrency"
              @open="openSale"
              @clear-day="workspace.period.clearDay"
              @export-csv="workspace.exportCsv"
            />
          </template>
        </template>
      </main>

      <footer class="border-t border-[var(--pxd-o-divider-soft)]">
        <p
          class="m-0 mx-auto max-w-[1440px] px-6 py-4 text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >
          {{ t('marketAnalytics.privacyNote') }}
        </p>
      </footer>

      <div
        class="pointer-events-none fixed bottom-6 right-6 z-(--pxd-z-toast) flex flex-col items-end gap-2"
        aria-live="polite"
      >
        <div
          v-for="toast in toasts"
          :key="toast.id"
          role="status"
          class="ma-toast pointer-events-auto px-4 py-2.5 text-[length:var(--pxd-font-secondary)]"
          :class="
            toast.tone === 'error'
              ? 'border-l-2 border-l-destructive text-destructive'
              : toast.tone === 'success'
                ? 'ma-lead-accent text-[var(--pxd-o-title,var(--foreground))]'
                : 'text-foreground'
          "
        >
          {{ toast.message }}
        </div>
      </div>
    </div>
  </TooltipProvider>
</template>
