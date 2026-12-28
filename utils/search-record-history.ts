/** 搜尋歷史清單的規則：同一個搜尋只留一筆、每個遊戲版本有數量上限、由新到舊排列 */
import type { BulkMergeCounts } from './bulk-merge';
import { isRecord } from './is-record';
import { isValidPoeCdnImageUrl } from './poe-cdn-url';
import { canonicalizeIdentity, type CanonicalIdentity } from './search-record-identity';
import type { HistoryEntry } from './search-records';
import type { PoeVersion } from './trade-context';

export const MAX_HISTORY_ENTRIES = 50;

type HistoryEntryInput = Pick<HistoryEntry, 'name' | 'url' | 'visitedAt' | 'icon'>;

/** 放進一筆歷史；同一個搜尋的舊紀錄由它取代 */
export function withHistoryEntry(
  entries: readonly HistoryEntry[],
  identity: CanonicalIdentity,
  entry: HistoryEntryInput,
): HistoryEntry[] {
  const existing = entries.find((item) => item.searchRecordId === identity.id);
  const icon = entry.icon ?? existing?.icon;
  const next: HistoryEntry = {
    id: existing?.id ?? `history:${identity.id}`,
    searchRecordId: identity.id,
    gameVersion: identity.gameVersion,
    name: entry.name,
    url: entry.url,
    ...(icon ? { icon } : {}),
    visitedAt: entry.visitedAt,
  };
  const all = [next, ...entries.filter((item) => item.searchRecordId !== identity.id)];
  const sameVersion = all
    .filter((item) => item.gameVersion === identity.gameVersion)
    .sort((left, right) => right.visitedAt - left.visitedAt)
    .slice(0, MAX_HISTORY_ENTRIES);
  return [...sameVersion, ...all.filter((item) => item.gameVersion !== identity.gameVersion)];
}

interface IncomingHistory {
  readonly identity: CanonicalIdentity;
  readonly entry: HistoryEntryInput;
}

function parseIncoming(value: unknown, gameVersion: PoeVersion): IncomingHistory | undefined {
  if (!isRecord(value) || value.gameVersion !== gameVersion) return undefined;
  const { name, url, icon, visitedAt } = value;
  if (typeof name !== 'string' || typeof url !== 'string') return undefined;
  if (typeof visitedAt !== 'number' || !Number.isFinite(visitedAt)) return undefined;
  if (icon !== undefined && !isValidPoeCdnImageUrl(icon)) return undefined;
  try {
    const identity = canonicalizeIdentity({ gameVersion, url });
    return { identity, entry: { name, url, visitedAt, ...(icon ? { icon } : {}) } };
  } catch {
    return undefined;
  }
}

export interface HistoryMergePlan {
  readonly historyEntries: HistoryEntry[];
  /** 實際寫進清單的項目（新增，或比本機新而取代的） */
  readonly written: readonly IncomingHistory[];
  readonly counts: BulkMergeCounts;
}

/** 合併匯入的歷史：同一個搜尋留較新的一筆，合併後只保留最近的上限筆數 */
export function planHistoryMerge(
  current: readonly HistoryEntry[],
  incoming: readonly unknown[],
  gameVersion: PoeVersion,
): HistoryMergePlan {
  const newest = new Map<string, IncomingHistory>();
  let invalid = 0;
  for (const value of incoming) {
    const parsed = parseIncoming(value, gameVersion);
    if (!parsed) {
      invalid += 1;
      continue;
    }
    const seen = newest.get(parsed.identity.id);
    if (!seen || seen.entry.visitedAt < parsed.entry.visitedAt) {
      newest.set(parsed.identity.id, parsed);
    }
  }
  const local = new Map(current.map((entry) => [entry.searchRecordId, entry]));
  const candidates = [...newest.values()].filter(
    ({ identity, entry }) => (local.get(identity.id)?.visitedAt ?? -Infinity) < entry.visitedAt,
  );
  const historyEntries = candidates.reduce<HistoryEntry[]>(
    (entries, { identity, entry }) => withHistoryEntry(entries, identity, entry),
    [...current],
  );
  const kept = new Set(historyEntries.map((entry) => entry.searchRecordId));
  const written = candidates.filter(({ identity }) => kept.has(identity.id));
  const fresh = [...newest.keys()].filter((id) => !local.has(id));
  const added = fresh.filter((id) => kept.has(id)).length;
  return {
    historyEntries,
    written,
    counts: {
      added,
      duplicate: incoming.length - invalid - fresh.length,
      overflow: fresh.length - added,
      invalid,
    },
  };
}
