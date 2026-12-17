import { computed, shallowRef } from 'vue';
import { t } from '@/utils/i18n';
import type { I18nKey } from '@/utils/i18n/messages/zh-TW';
import {
  hasPriceFixerWarning,
  normalizePriceWatchLabel,
  type PriceSample,
  type PriceWatch,
  type PriceWatchConfig,
  type PriceWatchEdit,
  type PriceWatchTarget,
} from '@/utils/market-analytics/price-watch';
import type { PriceWatchRunStatus } from '@/utils/market-analytics/price-watch-coordinator';
import type { SalesToastTone } from '../sales-workspace/host';
import type { PriceWatchBookmark, PriceWatchHost } from './host';
import {
  priceSamplesToCsv,
  priceSeriesOf,
  priceWatchFileSlug,
  priceWatchTradeUrl,
} from './projections';
import { priceWatchTargetFromUrl } from '@/utils/market-analytics/price-watch-url';

/** 「立即取樣」結果的提示 */
const RUN_MESSAGES: Readonly<Record<PriceWatchRunStatus, { key: I18nKey; tone: SalesToastTone }>> =
  {
    ok: { key: 'marketAnalytics.priceWatch.run.ok', tone: 'success' },
    yielded: { key: 'marketAnalytics.priceWatch.run.yielded', tone: 'default' },
    'rate-limited': { key: 'marketAnalytics.priceWatch.run.rateLimited', tone: 'default' },
    'invalid-search': { key: 'marketAnalytics.priceWatch.run.invalidSearch', tone: 'error' },
    error: { key: 'marketAnalytics.priceWatch.run.error', tone: 'error' },
    busy: { key: 'marketAnalytics.priceWatch.run.busy', tone: 'default' },
    'no-tab': { key: 'marketAnalytics.priceWatch.run.noTab', tone: 'default' },
    'not-found': { key: 'marketAnalytics.priceWatch.run.notFound', tone: 'error' },
  };

/**
 * 市集統計「價格追蹤」模組：追蹤清單管理、選取追蹤的多通貨走勢、週期延長提醒、
 * 匯出 CSV 與回到官方市集。外部互動只經過 `PriceWatchHost`。
 */
export function createPriceWatchWorkspace(host: PriceWatchHost) {
  const watches = shallowRef<PriceWatch[]>([]);
  const estimatedCycleMinutes = shallowRef(0);
  const cycleStretched = shallowRef(false);
  const selectedId = shallowRef<string | null>(null);
  const samples = shallowRef<PriceSample[]>([]);
  // 第一次讀取完成前視為載入中，避免畫面先閃過「還沒有追蹤」
  const isLoading = shallowRef(true);
  /** 走勢圖是否加畫最低價 */
  const showMin = shallowRef(false);
  /** 正在「立即取樣」的追蹤 */
  const sampling = shallowRef<ReadonlySet<string>>(new Set());
  /** 新增表單可挑的書籤；打開表單時才讀 */
  const bookmarks = shallowRef<readonly PriceWatchBookmark[]>([]);

  const selected = computed(
    () => watches.value.find((watch) => watch.id === selectedId.value) ?? null,
  );
  const series = computed(() =>
    selected.value ? priceSeriesOf(selected.value, samples.value) : [],
  );
  const priceFixerWarning = computed(() =>
    selected.value ? hasPriceFixerWarning(selected.value) : false,
  );
  const activeCount = computed(() => watches.value.filter((watch) => !watch.paused).length);

  let samplesRequest = 0;
  const loadSamples = async () => {
    const id = selectedId.value;
    const request = ++samplesRequest;
    const next = id ? await host.listSamples(id) : [];
    // 載入期間換了選取就丟掉舊結果
    if (request === samplesRequest) samples.value = next;
  };

  /** 重新讀取清單；`samplesUnchanged` 時取樣只在選取換了才重讀（取樣另有 priceSamples 通知） */
  const refresh = async ({ samplesUnchanged = false } = {}) => {
    isLoading.value = true;
    try {
      const overview = await host.listOverview();
      watches.value = overview.watches;
      estimatedCycleMinutes.value = overview.estimatedCycleMinutes;
      cycleStretched.value = overview.cycleStretched;
      const previous = selectedId.value;
      if (!overview.watches.some((watch) => watch.id === selectedId.value)) {
        selectedId.value = overview.watches[0]?.id ?? null;
      }
      if (!samplesUnchanged || selectedId.value !== previous) await loadSamples();
    } finally {
      isLoading.value = false;
    }
  };

  const fail = (error: unknown) => {
    host.toast(
      t('marketAnalytics.priceWatch.error', {
        message: error instanceof Error ? error.message : String(error),
      }),
      'error',
    );
  };

  const edit = async (id: string, change: PriceWatchEdit) => {
    try {
      const next = await host.editWatch(id, change);
      if (next) watches.value = watches.value.map((watch) => (watch.id === id ? next : watch));
      return next;
    } catch (error) {
      fail(error);
      return undefined;
    }
  };

  /** 建立追蹤並選取它；凍結的查詢之後不會再改 */
  const add = async (
    target: PriceWatchTarget,
    label: string,
    config?: Partial<PriceWatchConfig>,
  ): Promise<PriceWatch | undefined> => {
    try {
      const name =
        normalizePriceWatchLabel(label) ??
        t('marketAnalytics.priceWatch.untitled', { league: target.league });
      const watch = await host.createWatch({ target, label: name, config });
      watches.value = [...watches.value.filter((entry) => entry.id !== watch.id), watch];
      selectedId.value = watch.id;
      samples.value = [];
      host.toast(t('marketAnalytics.priceWatch.added', { label: watch.label }), 'success');
      return watch;
    } catch (error) {
      fail(error);
      return undefined;
    }
  };

  const unsubscribe = host.subscribe((change) => {
    if (change.type === 'priceWatches') {
      void refresh({ samplesUnchanged: true }).catch(fail);
    } else if (change.watchId === selectedId.value) {
      void loadSamples().catch(fail);
    }
  });

  return {
    watches,
    estimatedCycleMinutes,
    cycleStretched,
    selectedId,
    selected,
    samples,
    series,
    isLoading,
    showMin,
    bookmarks,
    sampling,
    priceFixerWarning,
    activeCount,

    refresh,

    async select(id: string) {
      if (id === selectedId.value) return;
      selectedId.value = id;
      samples.value = [];
      await loadSamples();
    },

    /** 解析貼上的官方市集網址；不合法時回傳 undefined，供表單即時提示 */
    parseUrl: priceWatchTargetFromUrl,

    add,

    async loadBookmarks() {
      try {
        bookmarks.value = await host.listBookmarks();
      } catch (error) {
        fail(error);
      }
    },

    async addFromUrl(url: string, label: string, config?: Partial<PriceWatchConfig>) {
      const target = priceWatchTargetFromUrl(url);
      if (!target) {
        host.toast(t('marketAnalytics.priceWatch.invalidUrl'), 'error');
        return undefined;
      }
      return add(target, label, config);
    },

    async rename(id: string, label: string) {
      const name = normalizePriceWatchLabel(label);
      if (!name) return undefined;
      return edit(id, { label: name });
    },

    setPaused: (id: string, paused: boolean) => edit(id, { paused }),

    /** 改取樣設定（即時購買、通貨、抓取筆數、間隔）；凍結的搜尋代碼不受影響 */
    updateConfig: (id: string, config: Partial<PriceWatchConfig>) => edit(id, config),

    async remove(id: string) {
      try {
        const removed = watches.value.find((watch) => watch.id === id);
        await host.deleteWatch(id);
        watches.value = watches.value.filter((watch) => watch.id !== id);
        if (selectedId.value === id) {
          selectedId.value = watches.value[0]?.id ?? null;
          samples.value = [];
          await loadSamples();
        }
        if (removed) {
          host.toast(t('marketAnalytics.priceWatch.deleted', { label: removed.label }));
        }
      } catch (error) {
        fail(error);
      }
    },

    async sampleNow(id: string) {
      if (sampling.value.has(id)) return;
      sampling.value = new Set([...sampling.value, id]);
      try {
        const outcome = await host.sampleNow(id);
        const message = RUN_MESSAGES[outcome.status];
        host.toast(t(message.key), message.tone);
        if (outcome.status === 'ok' && id === selectedId.value) await loadSamples();
      } catch (error) {
        fail(error);
      } finally {
        const next = new Set(sampling.value);
        next.delete(id);
        sampling.value = next;
      }
    },

    exportCsv() {
      const watch = selected.value;
      if (!watch) return;
      const stamp = new Date(host.now()).toISOString().slice(0, 10);
      host.downloadText(
        `poexd-price-watch-${priceWatchFileSlug(watch.label)}-${stamp}.csv`,
        `﻿${priceSamplesToCsv(samples.value)}`,
        'text/csv',
      );
    },

    openTrade(id?: string) {
      const watch = id ? watches.value.find((entry) => entry.id === id) : selected.value;
      if (watch) host.openUrl(priceWatchTradeUrl(watch));
    },

    dispose: unsubscribe,
  };
}

export type PriceWatchWorkspace = ReturnType<typeof createPriceWatchWorkspace>;
