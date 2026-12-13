/**
 * PoE 2 專屬網域 `pathofexile2.com`：同一套官方前端，但市集路徑根是 `/trade`（不是 `/trade2`），
 * 頁面 `/trade/search/poe2/<league>/<id>`、API `/api/trade/...`、推播 `/api/trade/live/poe2/...`。
 */
import { describe, expect, it } from 'vitest';
import {
  detectTradeContextFromUrl,
  getPoeVersion,
  getPoeVersionFromUrl,
  getTradeLeague,
  parseTradePath,
  readTradeUrlLeague,
} from '@/utils/trade-context';
import {
  buildTradeRootUrl,
  getTradeRouteRoot,
  isPoe2OnlyTradeHost,
  isSupportedTradeHost,
  resolveTradeOrigin,
  resolveTradeRealmId,
} from '@/utils/trade-realms';
import { buildTradeCodeUrl } from '@/utils/pob-shopping-list';
import { resolveBookmarkUrl } from '@/utils/bookmark-target';
import { buildDefaultTradeUrl, isEligibleTradeUrl } from '@/utils/live-search-coordinator';
import { buildLiveSearchWebSocketUrl } from '@/entrypoints/content/logic/live-search-trade-endpoint';
import { buildCanonicalTradeSearchUrl } from '@/entrypoints/content/logic/live-search-sources/source-filters';
import { buildSimilarSearchUrl } from '@/entrypoints/content/logic/similar-search-transport';
import { getOfficialSoundSettingKey } from '@/entrypoints/content/logic/live-search-sound-notifier';
import {
  buildTradeHistoryUrl,
  parseTradeHistoryUrl,
} from '@/utils/market-analytics/trade-history-url';
import { focusFromTradeUrl } from '@/utils/market-analytics/page-focus';
import { buildPinnedItemFetchUrl, buildPinnedItemSourceUrl } from '@/utils/pinned-item-actions';
import type { PinnedItemSnapshot } from '@/utils/pinned-items';
import { resolvePageLocale } from '@/utils/locale-resolution';
import { isMarketTranslationHost } from '@/utils/market-translation';

const POE2_ORIGIN = 'https://pathofexile2.com';
const SEARCH_URL = `${POE2_ORIGIN}/trade/search/poe2/Conquerors%20of%20Wraeclast/abc123`;

describe('pathofexile2.com is a supported PoE 2 trade host', () => {
  it('belongs to the international realm and is PoE 2 only', () => {
    expect(isSupportedTradeHost('pathofexile2.com')).toBe(true);
    expect(isSupportedTradeHost('www.pathofexile2.com')).toBe(true);
    expect(resolveTradeRealmId('pathofexile2.com')).toBe('international');
    expect(isPoe2OnlyTradeHost('pathofexile2.com')).toBe(true);
    expect(isPoe2OnlyTradeHost('www.pathofexile.com')).toBe(false);
    expect(isPoe2OnlyTradeHost('notpathofexile2.com')).toBe(false);
  });

  it('uses /trade as the PoE 2 route root on pathofexile2.com and /trade2 elsewhere', () => {
    expect(getTradeRouteRoot('poe2', 'pathofexile2.com')).toBe('trade');
    expect(getTradeRouteRoot('poe2', 'www.pathofexile.com')).toBe('trade2');
    expect(getTradeRouteRoot('poe1', 'www.pathofexile.com')).toBe('trade');
    expect(buildTradeRootUrl(POE2_ORIGIN, 'poe2')).toBe(`${POE2_ORIGIN}/trade`);
  });

  it('resolves English UI locale and keeps market translation available', () => {
    expect(resolvePageLocale({ hostname: 'pathofexile2.com' })).toBe('en');
    expect(resolvePageLocale({ hostname: 'jp.pathofexile2.com' })).toBe('ja');
    expect(isMarketTranslationHost('pathofexile2.com')).toBe(true);
    expect(isMarketTranslationHost('www.pathofexile2.com')).toBe(true);
  });
});

describe('reading pathofexile2.com trade URLs', () => {
  it('treats /trade pages as PoE 2 and reads the league', () => {
    expect(detectTradeContextFromUrl(SEARCH_URL)).toEqual({ isTradePage: true, version: 'poe2' });
    expect(detectTradeContextFromUrl(`${POE2_ORIGIN}/trade`)).toEqual({
      isTradePage: true,
      version: 'poe2',
    });
    expect(detectTradeContextFromUrl(`${POE2_ORIGIN}/api/trade/fetch/x`)).toEqual({
      isTradePage: true,
      version: 'poe2',
    });
    expect(getPoeVersionFromUrl(`${POE2_ORIGIN}/trade/history`)).toBe('poe2');
    expect(getPoeVersion('/trade', 'pathofexile2.com')).toBe('poe2');
    expect(readTradeUrlLeague(SEARCH_URL)).toBe('Conquerors of Wraeclast');
    expect(parseTradePath('/trade/exchange/poe2/Standard', 'pathofexile2.com')?.leagueIndex).toBe(
      3,
    );
  });

  it('recognises the poe2 realm segment from the path alone', () => {
    expect(getPoeVersion('/trade/search/poe2/Standard/abc')).toBe('poe2');
    expect(getTradeLeague('/trade/search/poe2/Standard/abc')).toBe('Standard');
    // 沒有 realm 段的路徑只看路徑時仍是 PoE 1
    expect(getPoeVersion('/trade/search/Standard/abc')).toBe('poe1');
    expect(getPoeVersion('/trade')).toBe('poe1');
  });

  it('matches the market analytics focus and history API', () => {
    expect(focusFromTradeUrl(`${POE2_ORIGIN}/trade/history/poe2/Standard`)).toEqual({
      gameVersion: 'poe2',
      realm: 'international',
      league: 'Standard',
    });
    expect(parseTradeHistoryUrl('/api/trade/history/poe2/Standard', POE2_ORIGIN)).toEqual({
      gameVersion: 'poe2',
      league: 'Standard',
    });
    expect(buildTradeHistoryUrl(POE2_ORIGIN, 'poe2', 'Standard')).toBe(
      `${POE2_ORIGIN}/api/trade/history/poe2/Standard`,
    );
  });

  it('counts as an eligible live search tab for PoE 2 only', () => {
    expect(isEligibleTradeUrl(SEARCH_URL, 'poe2')).toBe(true);
    expect(isEligibleTradeUrl(SEARCH_URL, 'poe1')).toBe(false);
  });
});

describe('building pathofexile2.com trade URLs', () => {
  it('builds live search, similar search and canonical search URLs with /trade', () => {
    expect(buildLiveSearchWebSocketUrl(POE2_ORIGIN, 'poe2', 'Standard', 'abc')).toBe(
      'wss://pathofexile2.com/api/trade/live/poe2/Standard/abc',
    );
    expect(buildSimilarSearchUrl(POE2_ORIGIN, 'poe2', 'Standard')).toBe(
      `${POE2_ORIGIN}/api/trade/search/poe2/Standard`,
    );
    expect(buildCanonicalTradeSearchUrl('poe2', 'Standard', 'abc', POE2_ORIGIN)).toBe(
      `${POE2_ORIGIN}/trade/search/poe2/Standard/abc`,
    );
    expect(buildDefaultTradeUrl('poe2', POE2_ORIGIN)).toBe(`${POE2_ORIGIN}/trade`);
  });

  it('sends PoE 1 URLs to the default domain because pathofexile2.com has no PoE 1 trade', () => {
    expect(buildDefaultTradeUrl('poe1', POE2_ORIGIN)).toBe('https://www.pathofexile.com/trade');
    expect(buildCanonicalTradeSearchUrl('poe1', 'Standard', 'abc', POE2_ORIGIN)).toBe(
      'https://www.pathofexile.com/trade/search/Standard/abc',
    );
    expect(buildTradeRootUrl(POE2_ORIGIN, 'poe1')).toBe('https://www.pathofexile.com/trade');
    expect(resolveTradeOrigin(POE2_ORIGIN, 'poe2')).toBe(POE2_ORIGIN);
    expect(
      buildTradeCodeUrl({ origin: POE2_ORIGIN, version: 'poe1', league: 'Standard', code: 'x' }),
    ).toBe('https://www.pathofexile.com/trade/search/Standard/x');
    expect(
      buildTradeCodeUrl({ origin: POE2_ORIGIN, version: 'poe2', league: 'Dawn', code: 'x' }),
    ).toBe(`${POE2_ORIGIN}/trade/search/poe2/Dawn/x`);
  });

  it('builds pinned item URLs for the origin the item was pinned on', () => {
    const snapshot = {
      id: 'item1',
      gameVersion: 'poe2',
      realm: 'international',
      origin: POE2_ORIGIN,
      league: 'Standard',
      sourceSearchId: 'abc',
    } as PinnedItemSnapshot;
    expect(buildPinnedItemFetchUrl(snapshot, 'abc')).toBe(
      `${POE2_ORIGIN}/api/trade/fetch/item1?query=abc&realm=poe2`,
    );
    expect(buildPinnedItemSourceUrl(snapshot)).toBe(
      `${POE2_ORIGIN}/trade/search/poe2/Standard/abc`,
    );
  });

  it('reads the official sound setting from the trade lscache bucket', () => {
    expect(getOfficialSoundSettingKey('poe2', 'pathofexile2.com')).toBe('lscache-tradewoop');
    expect(getOfficialSoundSettingKey('poe2', 'www.pathofexile.com')).toBe('lscache-trade2woop');
    expect(getOfficialSoundSettingKey('poe1', 'www.pathofexile.com')).toBe('lscache-tradewoop');
  });
});

describe('opening bookmarks across pathofexile.com and pathofexile2.com', () => {
  it('rewrites the PoE 2 route root for the current domain', () => {
    expect(
      resolveBookmarkUrl(
        'https://www.pathofexile.com/trade2/search/poe2/Standard/abc',
        { leaguePinned: true },
        { origin: POE2_ORIGIN },
      ),
    ).toBe(`${POE2_ORIGIN}/trade/search/poe2/Standard/abc`);
    expect(
      resolveBookmarkUrl(
        `${POE2_ORIGIN}/trade/search/poe2/Standard/abc`,
        { leaguePinned: true },
        { origin: 'https://www.pathofexile.com' },
      ),
    ).toBe('https://www.pathofexile.com/trade2/search/poe2/Standard/abc');
  });

  it('applies the current league to auto-league bookmarks on pathofexile2.com', () => {
    expect(
      resolveBookmarkUrl(
        'https://www.pathofexile.com/trade2/search/poe2/Standard/abc',
        { leaguePinned: false },
        { origin: POE2_ORIGIN, league: 'Conquerors of Wraeclast' },
      ),
    ).toBe(`${POE2_ORIGIN}/trade/search/poe2/Conquerors%20of%20Wraeclast/abc`);
  });

  it('keeps PoE 1 bookmarks on their own domain', () => {
    const poe1 = 'https://www.pathofexile.com/trade/search/Standard/abc';
    expect(resolveBookmarkUrl(poe1, { leaguePinned: true }, { origin: POE2_ORIGIN })).toBe(poe1);
  });

  it('keeps a bookmark whose path cannot be parsed instead of moving it to a missing route', () => {
    const malformed = 'https://www.pathofexile.com/trade2/search/Standard/abc';
    expect(resolveBookmarkUrl(malformed, { leaguePinned: true }, { origin: POE2_ORIGIN })).toBe(
      malformed,
    );
  });
});
