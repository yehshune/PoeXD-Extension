import type { SalePartitionSummary } from '@/utils/market-analytics/ledger-store';
import type { SaleSyncSource } from '@/utils/market-analytics/sale-ledger-coordinator';
import {
  leagueKeyString,
  normalizeAccount,
  UNIDENTIFIED_ACCOUNT,
  type LeagueKey,
  type SalePartition,
} from '@/utils/market-analytics/sale-record';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeRealmId } from '@/utils/trade-realms';

/**
 * 市集統計的帳本選單：版本（含伺服器）→ 聯盟 → 帳號。
 * 開著的官方市集分頁提供版本、帳號與官方聯盟清單（可同步）；帳本裡有紀錄、但不在官方清單或
 * 沒有對應分頁的聯盟（例如已結束的賽季）只能檢視。
 */

export interface LedgerSource {
  readonly gameVersion: PoeVersion;
  readonly realm: TradeRealmId;
}

export interface LedgerSourceOption extends LedgerSource {
  readonly key: string;
  /** 有開著的市集分頁，可以同步 */
  readonly open: boolean;
}

export interface LedgerLeagueOption {
  readonly league: string;
  readonly text: string;
  /** 在官方聯盟清單裡且有開著的分頁 */
  readonly syncable: boolean;
  readonly count: number;
}

export const ledgerSourceKey = (source: LedgerSource) => `${source.gameVersion}|${source.realm}`;

const sameSource = (a: LedgerSource, b: LedgerSource) =>
  a.gameVersion === b.gameVersion && a.realm === b.realm;

const leagueId = (league: string) => league.toLowerCase();

export function listSourceOptions(
  partitions: readonly SalePartitionSummary[],
  sources: readonly SaleSyncSource[],
): LedgerSourceOption[] {
  const options = new Map<string, LedgerSourceOption>();
  for (const source of sources) {
    const { gameVersion, realm } = source;
    options.set(ledgerSourceKey(source), {
      key: ledgerSourceKey(source),
      gameVersion,
      realm,
      open: true,
    });
  }
  for (const { gameVersion, realm } of partitions) {
    const key = ledgerSourceKey({ gameVersion, realm });
    if (!options.has(key)) options.set(key, { key, gameVersion, realm, open: false });
  }
  return [...options.values()];
}

/** 官方聯盟依官方順序在前，其餘有紀錄的聯盟依最近成交排在後面 */
export function listLeagueOptions(
  source: LedgerSource,
  partitions: readonly SalePartitionSummary[],
  sources: readonly SaleSyncSource[],
): LedgerLeagueOption[] {
  const counts = new Map<string, { league: string; count: number; lastSoldAt: number }>();
  for (const entry of partitions) {
    if (!sameSource(entry, source)) continue;
    const id = leagueId(entry.league);
    const current = counts.get(id);
    counts.set(id, {
      league: current?.league ?? entry.league,
      count: (current?.count ?? 0) + entry.count,
      lastSoldAt: Math.max(current?.lastSoldAt ?? 0, entry.lastSoldAt),
    });
  }
  const official = sources.find((entry) => sameSource(entry, source))?.leagues ?? [];
  const options: LedgerLeagueOption[] = official.map((league) => ({
    league: league.id,
    text: league.text,
    syncable: true,
    count: counts.get(leagueId(league.id))?.count ?? 0,
  }));
  const listed = new Set(options.map((option) => leagueId(option.league)));
  const viewOnly = [...counts.entries()]
    .filter(([id]) => !listed.has(id))
    .sort(([, a], [, b]) => b.lastSoldAt - a.lastSoldAt);
  for (const [, { league, count }] of viewOnly) {
    options.push({ league, text: league, syncable: false, count });
  }
  return options;
}

/** 分頁上的登入帳號在前（可同步且讀得到帳號時），其餘依紀錄筆數 */
export function listAccounts(
  league: LeagueKey,
  partitions: readonly SalePartitionSummary[],
  sources: readonly SaleSyncSource[],
): string[] {
  const key = leagueKeyString(league);
  const ledger = partitions
    .filter((entry) => leagueKeyString(entry) === key)
    .sort((a, b) => b.count - a.count)
    .map((entry) => entry.account);
  const source = sources.find((entry) => sameSource(entry, league));
  const syncable = source?.leagues.some((entry) => leagueId(entry.id) === leagueId(league.league));
  if (!source || !syncable) return [...new Set(ledger)];
  // 分頁讀不到登入帳號時，若有已辨識的帳本紀錄就沿用，不插一個空的未辨識分頁在前面
  const activeAccount = source.account ? normalizeAccount(source.account) : undefined;
  const accounts = activeAccount
    ? [activeAccount, ...ledger]
    : ledger.length > 0
      ? ledger
      : [UNIDENTIFIED_ACCOUNT];
  return [...new Set(accounts)];
}

/**
 * 選定版本或聯盟後要顯示的分區：沿用想要的聯盟與帳號（還在選項裡時），
 * 否則選這個版本最近有成交的聯盟，再退回官方清單的第一個。
 */
export function resolvePartition(
  source: LedgerSource,
  partitions: readonly SalePartitionSummary[],
  sources: readonly SaleSyncSource[],
  wanted: { league?: string; account?: string } = {},
): SalePartition | null {
  const leagues = listLeagueOptions(source, partitions, sources);
  const recent = partitions
    .filter((entry) => sameSource(entry, source))
    .sort((a, b) => b.lastSoldAt - a.lastSoldAt)[0];
  const league =
    leagues.find(
      (option) => wanted.league && leagueId(option.league) === leagueId(wanted.league),
    ) ??
    leagues.find((option) => recent && leagueId(option.league) === leagueId(recent.league)) ??
    leagues[0];
  if (!league) return null;
  const key = { gameVersion: source.gameVersion, realm: source.realm, league: league.league };
  const accounts = listAccounts(key, partitions, sources);
  const account = accounts.find((entry) => entry === wanted.account) ?? accounts[0];
  return account ? { ...key, account } : null;
}

/** 這個分區還在選單裡（帳本有紀錄，或是開著分頁的官方聯盟） */
export function isSelectable(
  partition: SalePartition,
  partitions: readonly SalePartitionSummary[],
  sources: readonly SaleSyncSource[],
): boolean {
  return listAccounts(partition, partitions, sources).includes(partition.account);
}

/** 這個分區目前是否能手動同步：有對應官方分頁、聯盟在官方清單內，且帳號符合分頁（或未辨識） */
export function isPartitionSyncable(
  partition: SalePartition,
  sources: readonly SaleSyncSource[],
): boolean {
  const source = sources.find((entry) => sameSource(entry, partition));
  if (!source) return false;
  const official = source.leagues.some(
    (entry) => leagueId(entry.id) === leagueId(partition.league),
  );
  if (!official) return false;
  if (source.account === null || partition.account === UNIDENTIFIED_ACCOUNT) return true;
  return partition.account === normalizeAccount(source.account);
}

/** 取得目前同版本分頁讀到的登入帳號（正規化後） */
export function findOpenAccount(
  target: LedgerSource,
  sources: readonly SaleSyncSource[],
): string | undefined {
  const raw = sources.find((entry) => sameSource(entry, target))?.account;
  return raw ? normalizeAccount(raw) : undefined;
}

/** 沒有目前選取時挑選起始版本與分區：先看最近有成交的帳本，再選第一個有聯盟的開著分頁 */
export function pickDefaultSelection(
  partitions: readonly SalePartitionSummary[],
  sources: readonly SaleSyncSource[],
): { source: LedgerSource | null; partition: SalePartition | null } {
  const recent = partitions[0];
  if (recent) {
    return {
      source: { gameVersion: recent.gameVersion, realm: recent.realm },
      partition: resolvePartition(recent, partitions, sources, {
        league: recent.league,
        account: recent.account,
      }),
    };
  }
  const usable =
    sources.find((candidate) => resolvePartition(candidate, partitions, sources) !== null) ??
    sources[0];
  if (!usable) return { source: null, partition: null };
  return {
    source: { gameVersion: usable.gameVersion, realm: usable.realm },
    partition: resolvePartition(usable, partitions, sources),
  };
}
