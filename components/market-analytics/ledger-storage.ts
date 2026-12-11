import type { SalePartitionSummary } from '@/utils/market-analytics/ledger-store';
import {
  leagueKeyString,
  UNIDENTIFIED_ACCOUNT,
  type LeagueKey,
  type SalePartition,
} from '@/utils/market-analytics/sale-record';
import { ledgerSourceKey, type LedgerSource } from './sales-workspace/ledger-picker';

/**
 * 資料抽屜的「已存資料」：帳本裡每個版本（含伺服器）→ 聯盟 → 帳號存了幾筆售出，
 * 每一層都能刪除。只列帳本裡真的有紀錄的分區。
 */

export interface StoredAccount {
  readonly partition: SalePartition;
  readonly count: number;
}

export interface StoredLeague {
  readonly key: string;
  readonly league: LeagueKey;
  readonly count: number;
  readonly accounts: readonly StoredAccount[];
}

export interface StoredSource extends LedgerSource {
  readonly key: string;
  readonly count: number;
  readonly leagues: readonly StoredLeague[];
}

interface Group<T> {
  readonly items: T[];
  count: number;
  lastSoldAt: number;
}

const byRecent = <G extends { lastSoldAt: number }>(groups: Iterable<G>) =>
  [...groups].sort((a, b) => b.lastSoldAt - a.lastSoldAt);

/** 版本與聯盟依最近成交排序；帳號依筆數，未辨識排最後 */
export function groupStoredLedger(partitions: readonly SalePartitionSummary[]): StoredSource[] {
  const sources = new Map<string, Group<SalePartitionSummary> & LedgerSource>();
  for (const entry of partitions) {
    if (entry.count <= 0) continue;
    const key = ledgerSourceKey(entry);
    const group = sources.get(key) ?? {
      gameVersion: entry.gameVersion,
      realm: entry.realm,
      items: [],
      count: 0,
      lastSoldAt: 0,
    };
    group.items.push(entry);
    group.count += entry.count;
    group.lastSoldAt = Math.max(group.lastSoldAt, entry.lastSoldAt);
    sources.set(key, group);
  }
  return byRecent(sources.values()).map((source) => ({
    key: ledgerSourceKey(source),
    gameVersion: source.gameVersion,
    realm: source.realm,
    count: source.count,
    leagues: groupLeagues(source.items),
  }));
}

function groupLeagues(entries: readonly SalePartitionSummary[]): StoredLeague[] {
  const leagues = new Map<string, Group<SalePartitionSummary> & { league: LeagueKey }>();
  for (const entry of entries) {
    const key = leagueKeyString(entry);
    const group = leagues.get(key) ?? {
      league: { gameVersion: entry.gameVersion, realm: entry.realm, league: entry.league },
      items: [],
      count: 0,
      lastSoldAt: 0,
    };
    group.items.push(entry);
    group.count += entry.count;
    group.lastSoldAt = Math.max(group.lastSoldAt, entry.lastSoldAt);
    leagues.set(key, group);
  }
  return byRecent(leagues.values()).map((group) => ({
    key: leagueKeyString(group.league),
    league: group.league,
    count: group.count,
    accounts: [...group.items]
      .sort(
        (a, b) =>
          Number(a.account === UNIDENTIFIED_ACCOUNT) - Number(b.account === UNIDENTIFIED_ACCOUNT) ||
          b.count - a.count,
      )
      .map(({ gameVersion, realm, league, account, count }) => ({
        partition: { gameVersion, realm, league, account },
        count,
      })),
  }));
}
