import type {
  SalesAnalyticsHost,
  SalesToastTone,
} from '@/components/market-analytics/sales-workspace/host';
import { executeMarketAnalyticsCommand } from '@/utils/market-analytics/background';
import {
  MarketAnalyticsCommandError,
  type callMarketAnalytics,
} from '@/utils/market-analytics/client';
import {
  parseMarketAnalyticsCommand,
  type MarketAnalyticsCommand,
  type MarketAnalyticsCommandMap,
  type MarketAnalyticsCommandName,
} from '@/utils/market-analytics/messaging';
import type { SaleSyncSource } from '@/utils/market-analytics/sale-ledger-coordinator';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import { setupLedger } from './sale-ledger-fixtures';

type Replacement<K extends MarketAnalyticsCommandName> = (
  request: MarketAnalyticsCommandMap[K]['request'],
  /** 照正式規則執行這個指令 */
  run: () => Promise<MarketAnalyticsCommandMap[K]['result']>,
) => Promise<MarketAnalyticsCommandMap[K]['result']>;

/**
 * 測試用的 SalesAnalyticsHost：真的帳本邏輯配記憶體儲存，指令和 Background 一樣先檢查格式再執行。
 * 官方分頁與官方回應由測試指定，並記錄送出的指令、下載與提示。
 */
export function createFakeSalesHost(
  records: readonly SaleRecord[],
  options: { now?: number; sources?: readonly SaleSyncSource[] } = {},
) {
  const { coordinator, store, relay, clock } = setupLedger({
    // 不快取聯盟清單，讓測試中途換分頁時立刻生效
    leagueCache: { get: async () => undefined, set: async () => undefined },
  });
  clock.now = options.now ?? Date.now();
  // 記憶體儲存在呼叫當下就寫入，不必等待
  void store.insertRecords(records);

  const setSources = (sources: readonly SaleSyncSource[]) => {
    relay.tabs = sources.map(({ gameVersion, realm, account }, index) => ({
      tabId: index + 1,
      gameVersion,
      realm,
      account,
    }));
    relay.leagues = Object.fromEntries(
      sources.map(({ gameVersion, realm, leagues }) => [`${gameVersion}|${realm}`, [...leagues]]),
    );
  };
  setSources(options.sources ?? []);

  const effects = {
    downloads: [] as Array<{ filename: string; content: string; mimeType: string }>,
    toasts: [] as Array<{ message: string; tone?: SalesToastTone }>,
  };
  const calls: Array<{ type: MarketAnalyticsCommandName; request?: unknown }> = [];
  const replacements = new Map<
    MarketAnalyticsCommandName,
    (request: unknown, run: () => Promise<unknown>) => Promise<unknown>
  >();

  const execute = async (command: MarketAnalyticsCommand) => {
    try {
      return await executeMarketAnalyticsCommand(coordinator, store, command, {
        now: () => clock.now,
      });
    } catch (error) {
      // 和 Background 一樣：細節只留在 console，頁面只收到固定代碼
      console.error('[fake ledger] Command failed:', command.type, error);
      throw new MarketAnalyticsCommandError('command-failed');
    }
  };
  const call = async (type: MarketAnalyticsCommandName, request?: unknown) => {
    calls.push({ type, request });
    const command = parseMarketAnalyticsCommand({ type, request });
    if (!command) throw new MarketAnalyticsCommandError('invalid-command');
    const run = () => execute(command);
    const replacement = replacements.get(type);
    return replacement ? replacement(command.request, run) : run();
  };

  const host: SalesAnalyticsHost = {
    ledger: {
      call: call as typeof callMarketAnalytics,
      onChange: (listener) => coordinator.subscribe(() => listener()),
    },
    downloadText: (filename, content, mimeType) => {
      effects.downloads.push({ filename, content, mimeType });
    },
    toast: (message, tone) => {
      effects.toasts.push({ message, tone });
    },
    now: () => clock.now,
  };
  return {
    host,
    effects,
    /** 依序送出的指令與參數（檢查格式之前的原樣） */
    calls,
    store,
    /** 更換開著的官方分頁；listSyncSources 與 syncNow 看到同一份 */
    setSources,
    /** 依序排入官方 history 的回應，供 syncNow 使用 */
    historyResponses: relay.responses,
    /** 替換單一指令的處理方式，用來測失敗與先後順序；其他指令照常執行 */
    replace<K extends MarketAnalyticsCommandName>(type: K, handler: Replacement<K>) {
      replacements.set(type, handler as Parameters<typeof replacements.set>[1]);
    },
  };
}
