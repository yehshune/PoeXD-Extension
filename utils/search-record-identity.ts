import { decodeRepeatedly, type PoeVersion } from './trade-context';
import { parseTradeSearchUrl } from './trade-search-identity';

export interface SearchRecordIdentityInput {
  gameVersion: PoeVersion;
  league?: string;
  searchId?: string;
  url?: string;
}

export interface CanonicalIdentity {
  id: string;
  gameVersion: PoeVersion;
  league: string;
  searchId: string;
}

export function canonicalizeIdentity(input: SearchRecordIdentityInput): CanonicalIdentity {
  if (input.gameVersion !== 'poe1' && input.gameVersion !== 'poe2') {
    throw new Error('Search Record identity requires a valid game version');
  }
  let league = input.league;
  let searchId = input.searchId;
  if (input.url) {
    const parsed = parseTradeSearchUrl(input.url);
    if (!parsed && (!league || !searchId)) {
      throw new Error('Search Record URL does not contain a search identity');
    }
    if (parsed && parsed.gameVersion !== input.gameVersion) {
      throw new Error('Search Record URL game version does not match its identity');
    }
    league ??= parsed?.league;
    searchId ??= parsed?.searchId;
  }
  const canonicalLeague = decodeRepeatedly(league ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  const canonicalSearchId = decodeRepeatedly(searchId ?? '').trim();
  if (!canonicalLeague || !canonicalSearchId) {
    throw new Error('Search Record identity requires a league and search ID');
  }
  return {
    id: `${input.gameVersion}:${encodeURIComponent(canonicalLeague)}:${encodeURIComponent(canonicalSearchId)}`,
    gameVersion: input.gameVersion,
    league: canonicalLeague,
    searchId: canonicalSearchId,
  };
}
