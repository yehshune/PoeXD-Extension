import { computed, shallowRef, watch } from 'vue';
import type { SalePartitionSummary } from '@/utils/market-analytics/ledger-store';
import type { MarketAnalyticsFocus } from '@/utils/market-analytics/page-focus';
import type { SaleSyncSource } from '@/utils/market-analytics/sale-ledger-coordinator';
import {
  isSameLeagueKey,
  isSamePartition,
  UNIDENTIFIED_ACCOUNT,
  type SalePartition,
  type SaleRecord,
} from '@/utils/market-analytics/sale-record';
import type { SalesAnalyticsHost } from './host';
import {
  combineAccountRecords,
  describePartitionSyncability,
  findOpenAccount,
  isAllAccounts,
  isSelectable,
  ledgerSourceKey,
  listAccountOptions,
  listLedgerAccounts,
  listLeagueOptions,
  listSourceOptions,
  pickDefaultSelection,
  resolvePartition,
  resolveSyncPartition,
  type LedgerSource,
  type PartitionSyncability,
} from './ledger-picker';
import {
  fallbackSaleModAnalysis,
  type PreparedSaleModAnalyzer,
  type SaleModAnalyzer,
} from './sale-mod-analyzer';

export interface LedgerView {
  readonly source: LedgerSource | null;
  readonly partition: SalePartition | null;
  readonly partitions: readonly SalePartitionSummary[];
  readonly sourceOptions: ReturnType<typeof listSourceOptions>;
  readonly leagueOptions: ReturnType<typeof listLeagueOptions>;
  readonly accountOptions: ReturnType<typeof listAccountOptions>;
  readonly showsAllAccounts: boolean;
  /** 「立即同步」看的分區；看「全部帳號」時是分頁上登入的帳號 */
  readonly syncPartition: SalePartition | null;
  readonly syncability: PartitionSyncability;
  readonly canSync: boolean;
  readonly isLoading: boolean;
}

export interface LedgerSelectionInput {
  readonly host: SalesAnalyticsHost;
  readonly analyzer: SaleModAnalyzer;
  readonly displayLocale: () => string;
  /** 改選分區後、讀取紀錄前呼叫；帶著這個分區最近一筆成交的時間（帳本沒有時為 undefined） */
  readonly onSelect: (lastSoldAt: number | undefined) => void;
}

/** 「售出紀錄」看的帳本：選擇版本、聯盟與帳號，讀取紀錄並準備詞綴分析與譯文 */
export function createLedgerSelection({
  host,
  analyzer,
  displayLocale,
  onSelect,
}: LedgerSelectionInput) {
  const partitions = shallowRef<SalePartitionSummary[]>([]);
  /** 開著的官方市集分頁；只在開頁、帳本變動與頁面重新取得焦點時讀取 */
  const sources = shallowRef<SaleSyncSource[]>([]);
  const selectedSource = shallowRef<LedgerSource | null>(null);
  const partition = shallowRef<SalePartition | null>(null);
  const records = shallowRef<SaleRecord[]>([]);
  const isLoading = shallowRef(false);
  /** 目前帳本準備好的詞綴分析與物品文字翻譯 */
  const analysis = shallowRef<PreparedSaleModAnalyzer>(fallbackSaleModAnalysis());

  let loadSeq = 0;
  let sourcesSeq = 0;

  /** 「全部帳號」同時讀這個聯盟每個帳號的紀錄再合併；其餘只讀一個分區 */
  const listPartitionRecords = async (current: SalePartition) => {
    if (!isAllAccounts(current)) return host.ledger.call('listRecords', current);
    const accounts = listLedgerAccounts(current, partitions.value);
    const lists = await Promise.all(
      accounts.map((account) => host.ledger.call('listRecords', { ...current, account })),
    );
    return combineAccountRecords(lists);
  };

  /** 這個分區（或「全部帳號」的整個聯盟）最近一筆成交；帳本沒有時為 undefined */
  const lastSoldAtOf = (next: SalePartition) => {
    const matches = partitions.value.filter((entry) =>
      isAllAccounts(next) ? isSameLeagueKey(entry, next) : isSamePartition(entry, next),
    );
    return matches.length > 0 ? Math.max(...matches.map((entry) => entry.lastSoldAt)) : undefined;
  };

  const loadRecords = async () => {
    const seq = ++loadSeq;
    const current = partition.value;
    if (!current) {
      records.value = [];
      isLoading.value = false;
      return;
    }
    isLoading.value = true;
    try {
      // 「全部帳號」的各帳號同版本、同伺服器，遊戲資料只準備一次
      const [loaded, prepared] = await Promise.all([
        listPartitionRecords(current),
        analyzer
          .prepare(current.gameVersion, current.realm, displayLocale())
          .catch((error: unknown) => {
            console.warn('[MarketAnalytics] 無法準備詞綴分析，改用文字句型:', error);
            return fallbackSaleModAnalysis();
          }),
      ]);
      if (seq !== loadSeq || partition.value !== current) return;
      analysis.value = prepared;
      records.value = loaded;
    } finally {
      if (seq === loadSeq) isLoading.value = false;
    }
  };

  // 物品名稱與詞綴的譯文在載入時準備，換顯示語言要重新準備；選取與篩選保持不變
  watch(displayLocale, () => {
    loadRecords().catch((error: unknown) => {
      console.warn('[MarketAnalytics] 切換顯示語言後重新讀取失敗，物品名稱維持原本的語言:', error);
    });
  });

  const selectPartition = async (next: SalePartition | null) => {
    partition.value = next;
    if (next)
      selectedSource.value = {
        gameVersion: next.gameVersion,
        realm: next.realm,
      };
    onSelect(next ? lastSoldAtOf(next) : undefined);
    await loadRecords();
  };

  const fetchOpenSources = () =>
    host.ledger.call('listSyncSources').catch((error: unknown) => {
      // 讀不到分頁時仍可檢視帳本，只是不能同步
      console.warn('[MarketAnalytics] 無法讀取市集分頁:', error);
      return [];
    });

  /** 從市集分頁開啟時要先選的版本與聯盟；下一次讀完分區清單時套用一次 */
  let pendingFocus: MarketAnalyticsFocus | null = null;

  /** 套用並清掉 `pendingFocus`；那個版本不在選單裡（沒有紀錄也沒有分頁）時回傳 false */
  const applyPendingFocus = async (open: readonly SaleSyncSource[]) => {
    const focus = pendingFocus;
    pendingFocus = null;
    if (!focus) return false;
    const key = ledgerSourceKey(focus);
    const option = sourceOptions.value.find((entry) => entry.key === key);
    if (!option) return false;
    selectedSource.value = { gameVersion: option.gameVersion, realm: option.realm };
    await selectPartition(
      resolvePartition(option, partitions.value, open, { league: focus.league }),
    );
    return true;
  };

  const applyDefaultSelection = (open: readonly SaleSyncSource[]) => {
    const picked = pickDefaultSelection(partitions.value, open);
    selectedSource.value = picked.source;
    return selectPartition(picked.partition);
  };

  /**
   * 目前的分區不能再選（例如刪除或合併後「全部帳號」只剩一個帳號、刪掉正在看的帳號）：
   * 聯盟還在選單裡就留在同一個聯盟換帳號，聯盟也沒了才改選預設。
   */
  const reselect = (current: SalePartition, open: readonly SaleSyncSource[]) => {
    const sameLeague = resolvePartition(current, partitions.value, open, {
      league: current.league,
    });
    if (sameLeague && isSameLeagueKey(sameLeague, current)) return selectPartition(sameLeague);
    return applyDefaultSelection(open);
  };

  /** 正在重讀分區清單的次數；這段期間 `refreshSources` 交給它，以免作廢它而漏套 `pendingFocus` */
  let partitionReads = 0;

  const refreshPartitions = async () => {
    const seq = ++sourcesSeq;
    partitionReads += 1;
    let list: readonly SalePartitionSummary[];
    let open: SaleSyncSource[];
    try {
      [list, open] = await Promise.all([host.ledger.call('listPartitions'), fetchOpenSources()]);
    } finally {
      partitionReads -= 1;
    }
    if (seq !== sourcesSeq) return;
    partitions.value = [...list].sort((a, b) => b.lastSoldAt - a.lastSoldAt);
    sources.value = open;
    if (await applyPendingFocus(open)) return;
    const current = partition.value;
    if (current && isSelectable(current, partitions.value, open)) {
      await loadRecords();
      return;
    }
    await (current ? reselect(current, open) : applyDefaultSelection(open));
  };

  /** 頁面回到前景時更新開著的市集分頁狀態，不重讀紀錄或即時匯率 */
  const refreshSources = async () => {
    // 分區清單正在重讀時它也會讀開著的分頁，這裡不再另讀
    if (partitionReads > 0) return;
    const seq = ++sourcesSeq;
    const startedAtPartition = partition.value;
    const startedAtSource = selectedSource.value;
    const open = await fetchOpenSources();
    if (seq !== sourcesSeq) return;
    sources.value = open;
    const current = partition.value;
    const userChanged = current !== startedAtPartition || selectedSource.value !== startedAtSource;
    if (!current) {
      const target = selectedSource.value;
      if (target && sourceOptions.value.some((opt) => opt.key === ledgerSourceKey(target))) {
        await selectPartition(resolvePartition(target, partitions.value, open));
        return;
      }
      if (!userChanged) await applyDefaultSelection(open);
      return;
    }
    if (!isSelectable(current, partitions.value, open)) {
      await reselect(current, open);
      return;
    }
    if (current.account === UNIDENTIFIED_ACCOUNT && records.value.length === 0) {
      const openAccount = findOpenAccount(current, open);
      if (openAccount) {
        await selectPartition({ ...current, account: openAccount });
      }
    }
  };

  const sourceOptions = computed(() => listSourceOptions(partitions.value, sources.value));
  const leagueOptions = computed(() =>
    selectedSource.value
      ? listLeagueOptions(selectedSource.value, partitions.value, sources.value)
      : [],
  );
  const accountOptions = computed(() =>
    partition.value ? listAccountOptions(partition.value, partitions.value, sources.value) : [],
  );
  /** 同步狀態與「立即同步」看的分區（看「全部帳號」時是分頁上登入的帳號） */
  const syncPartition = computed(() =>
    partition.value ? resolveSyncPartition(partition.value, sources.value) : null,
  );
  /**
   * 目前的分區在官方清單裡、有開著的分頁且帳號符合；其餘只能檢視。
   * 「全部帳號」的分區已在 resolveSyncPartition 檢查過，單一帳號的分區在這裡才檢查。
   */
  const syncability = computed<PartitionSyncability>(() =>
    syncPartition.value
      ? describePartitionSyncability(syncPartition.value, sources.value)
      : { ok: false, reason: 'view-only' },
  );

  const showsAllAccounts = computed(() =>
    partition.value ? isAllAccounts(partition.value) : false,
  );
  const view = computed<LedgerView>(() => ({
    source: selectedSource.value,
    partition: partition.value,
    partitions: partitions.value,
    sourceOptions: sourceOptions.value,
    leagueOptions: leagueOptions.value,
    accountOptions: accountOptions.value,
    showsAllAccounts: showsAllAccounts.value,
    syncPartition: syncPartition.value,
    syncability: syncability.value,
    canSync: syncability.value.ok,
    isLoading: isLoading.value,
  }));

  return {
    view,
    records,
    analysis,
    partition,
    isLoading,
    showsAllAccounts,
    /** 重新讀取帳本並選最近有成交的分區（保留原本選取的分區） */
    refresh: refreshPartitions,
    refreshSources,
    selectPartition,
    /** 下一次 `refresh` 改選這個版本與聯盟（從市集分頁開啟時） */
    queueFocus(focus: MarketAnalyticsFocus) {
      pendingFocus = focus;
    },

    /** 切換版本（含伺服器）：只讀本機帳本，不會送 history 請求 */
    selectSource(key: string) {
      const option = sourceOptions.value.find((entry) => entry.key === key);
      if (!option || (selectedSource.value && ledgerSourceKey(selectedSource.value) === key))
        return;
      selectedSource.value = {
        gameVersion: option.gameVersion,
        realm: option.realm,
      };
      return selectPartition(resolvePartition(option, partitions.value, sources.value));
    },

    /** 切換聯盟：只讀本機帳本，要更新請按同步 */
    selectLeague(league: string) {
      const current = partition.value;
      if (!current || current.league.toLowerCase() === league.toLowerCase()) return;
      return selectPartition(
        resolvePartition(current, partitions.value, sources.value, {
          league,
          account: current.account,
        }),
      );
    },

    selectAccount(account: string) {
      const current = partition.value;
      if (!current || current.account === account) return;
      if (!accountOptions.value.includes(account)) return;
      return selectPartition({ ...current, account });
    },
  };
}
