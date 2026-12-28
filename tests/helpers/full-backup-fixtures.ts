import { deflateSync } from 'node:zlib';
import {
  createBackgroundBookmarkCoordinator,
  createInMemoryBookmarkCoordinatorStorage,
} from '@/utils/bookmark-coordinator';
import { createBookmarkClient } from '@/utils/bookmark-messaging';
import type { FullBackupDeps } from '@/utils/full-backup';
import { executeMarketAnalyticsCommand } from '@/utils/market-analytics/background';
import { parseMarketAnalyticsCommand } from '@/utils/market-analytics/messaging';
import { createPinnedItemClient } from '@/utils/pinned-item-client';
import { createPinnedItemStore } from '@/utils/pinned-items';
import { createPobBuildStore } from '@/utils/pob-build-store';
import type { PersistedRuneSelection } from '@/utils/poe2-normalizer/preset-storage';
import { createInMemoryPreferencesStorage, createPreferencesModule } from '@/utils/preferences';
import { createSearchRecordClient } from '@/utils/search-record-messaging';
import {
  createInMemorySearchRecordStorage,
  createSearchRecordModule,
} from '@/utils/search-records';
import { createStatGroupTemplateStore } from '@/utils/stat-group-template-store';
import type { PoeVersion } from '@/utils/trade-context';
import { setupLedger, T0 } from './sale-ledger-fixtures';

/** 解得開的 PoB 代碼；不同名稱得到不同代碼 */
export const pobCode = (name: string) =>
  deflateSync(`<PathOfBuilding><Notes>${name}</Notes></PathOfBuilding>`).toString('base64url');

/** 跨 content script 與 Background 的內容都經過序列化 */
const overTheWire = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

function createLocalStorage() {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: async (keys: readonly string[]) =>
      Object.fromEntries(keys.filter((key) => key in data).map((key) => [key, data[key]])),
    set: async (values: Record<string, unknown>) => {
      Object.assign(data, structuredClone(values));
    },
    subscribe: () => () => undefined,
  };
}

/** 一份獨立的 PoeXD 安裝：真實的各儲存模組，底下是記憶體儲存 */
export async function createInstall(currentVersion: PoeVersion = 'poe1') {
  const local = createLocalStorage();
  const preferencesStorage = createInMemoryPreferencesStorage();
  const poe1 = await createPreferencesModule('poe1', preferencesStorage);
  const poe2 = await createPreferencesModule('poe2', preferencesStorage);
  if (!poe1.ok || !poe2.ok) throw new Error('preferences failed');
  const preferences = { poe1: poe1.value, poe2: poe2.value };

  const records = createSearchRecordModule(createInMemorySearchRecordStorage());
  await records.initialize();
  const coordinator = createBackgroundBookmarkCoordinator(
    records,
    createInMemoryBookmarkCoordinatorStorage(),
  );
  await coordinator.initialize();
  const searchRecords = createSearchRecordClient({
    execute: async (command) => records.execute(overTheWire(command)),
    read: async (request) => overTheWire(await records.read(request as never)),
    subscribe: (listener) => records.subscribe(listener),
  });
  const bookmarks = (version: PoeVersion) =>
    createBookmarkClient(
      {
        execute: async (command) => coordinator.execute(overTheWire(command)),
        read: async (request) => overTheWire(await coordinator.read(request)),
        subscribeBookmarkChange: (listener) => coordinator.subscribe(listener),
      },
      version,
    );

  const pinnedStore = createPinnedItemStore(local);
  const pinnedItems = (version: PoeVersion) =>
    createPinnedItemClient(version, {
      read: async (key) => local.data[key],
      subscribe: () => () => undefined,
      send: (command) => pinnedStore.execute(overTheWire(command)),
    });
  let buildId = 0;
  const pobStores = {
    poe1: createPobBuildStore('poe1', { storage: local, createId: () => `p1-${++buildId}` }),
    poe2: createPobBuildStore('poe2', { storage: local, createId: () => `p2-${++buildId}` }),
  };
  const statGroupTemplates = (version: PoeVersion) =>
    createStatGroupTemplateStore({ version, storage: local });

  const ledger = setupLedger();
  const marketRequests: string[] = [];
  const callMarketAnalytics = (async (type: string, request?: unknown) => {
    marketRequests.push(type);
    const command = parseMarketAnalyticsCommand(overTheWire({ type, request }));
    if (!command) throw new Error(`rejected command: ${type}`);
    return overTheWire(
      await executeMarketAnalyticsCommand(ledger.coordinator, ledger.store, command, {
        now: () => T0,
      }),
    );
  }) as FullBackupDeps['callMarketAnalytics'];

  const rune: { selection: PersistedRuneSelection | null } = { selection: null };
  const deps: FullBackupDeps = {
    currentVersion,
    loadPreferences: async () => preferences,
    runeOverride: {
      read: async () => rune.selection,
      apply: async (selection) => {
        rune.selection = selection;
      },
    },
    searchRecords,
    callMarketAnalytics,
    bookmarks,
    statGroupTemplates,
    pinnedItems,
    pobBuilds: (version) => pobStores[version],
    now: () => T0,
  };
  return { deps, preferences, ledger, rune, marketRequests, records, local };
}

export type Install = Awaited<ReturnType<typeof createInstall>>;
