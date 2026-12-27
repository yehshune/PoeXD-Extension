import { describe, expect, it, vi } from 'vitest';
import { correctLowercaseLeagueUrl } from '@/entrypoints/content/logic/league-url-correction';
import { resolveBookmarkUrl } from '@/utils/bookmark-target';
import { alignTradeLeagueCase } from '@/utils/trade-search-identity';

const BASE = 'https://pathofexile2.com/trade/search/poe2';
const LOWER = `${BASE}/conquerors%20of%20wraeclast/H4sIabc`;
const OFFICIAL = `${BASE}/Conquerors%20of%20Wraeclast/H4sIabc`;
const LEAGUES = [{ id: 'Conquerors of Wraeclast', text: 'Conquerors of Wraeclast' }];

function setup(href: string, leagues = LEAGUES) {
  const page = { href };
  const deps = {
    readHref: () => page.href,
    replace: vi.fn(),
    fetchLeagues: vi.fn(async () => leagues),
  };
  return { page, deps };
}

describe('correctLowercaseLeagueUrl', () => {
  it.each([
    [LOWER, OFFICIAL],
    [`${LOWER}/live`, `${OFFICIAL}/live`],
    [
      'https://www.pathofexile.com/trade2/search/poe2/conquerors%20of%20wraeclast/H4sIabc',
      'https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/H4sIabc',
    ],
    [
      'https://pathofexile2.com/jp/trade/search/poe2/conquerors%20of%20wraeclast/H4sIabc',
      'https://pathofexile2.com/jp/trade/search/poe2/Conquerors%20of%20Wraeclast/H4sIabc',
    ],
  ])('小寫聯盟改往官方寫法：%s', async (href, expected) => {
    const { deps } = setup(href);
    expect(await correctLowercaseLeagueUrl('poe2', deps)).toBe(true);
    expect(deps.replace).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it.each([
    OFFICIAL,
    `${BASE}/%E5%B7%AB%E5%BD%B1%E5%AF%86%E6%9C%83/H4sIabc`,
    'https://pathofexile2.com/trade',
  ])('不是小寫英文聯盟時不發請求：%s', async (href) => {
    const { deps } = setup(href);
    expect(await correctLowercaseLeagueUrl('poe2', deps)).toBe(false);
    expect(deps.fetchLeagues).not.toHaveBeenCalled();
  });

  it('官方清單沒有這個聯盟，或官方本來就是小寫時不動', async () => {
    for (const leagues of [[], [{ id: 'conquerors of wraeclast', text: 'x' }]]) {
      const { deps } = setup(LOWER, leagues);
      expect(await correctLowercaseLeagueUrl('poe2', deps)).toBe(false);
      expect(deps.replace).not.toHaveBeenCalled();
    }
  });

  it('等待清單期間換了聯盟就不再改網址', async () => {
    const { page, deps } = setup(LOWER);
    const pending = correctLowercaseLeagueUrl('poe2', deps);
    page.href = `${BASE}/Standard/H4sIabc`;
    expect(await pending).toBe(false);
    expect(deps.replace).not.toHaveBeenCalled();
  });

  it('清單載入失敗時留在原頁', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps } = setup(LOWER);
    deps.fetchLeagues.mockRejectedValueOnce(new Error('offline'));
    expect(await correctLowercaseLeagueUrl('poe2', deps)).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('網址的聯盟大小寫', () => {
  it('alignTradeLeagueCase 只改同一聯盟的大小寫，不用全小寫覆蓋', () => {
    expect(alignTradeLeagueCase(LOWER, 'Conquerors of Wraeclast')).toBe(OFFICIAL);
    expect(alignTradeLeagueCase(OFFICIAL, 'conquerors of wraeclast')).toBe(OFFICIAL);
    expect(alignTradeLeagueCase(LOWER, 'Standard')).toBe(LOWER);
  });

  it('目前聯盟是小寫時，書籤網址保留原本的大小寫', () => {
    expect(resolveBookmarkUrl(OFFICIAL, {}, { league: 'conquerors of wraeclast' })).toBe(OFFICIAL);
    expect(resolveBookmarkUrl(LOWER, {}, { league: 'Conquerors of Wraeclast' })).toBe(OFFICIAL);
    expect(resolveBookmarkUrl(OFFICIAL, {}, { league: 'Standard' })).toBe(
      `${BASE}/Standard/H4sIabc`,
    );
  });
});
