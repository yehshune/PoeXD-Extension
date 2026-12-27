import { describe, expect, it, vi } from 'vitest';
import { createLiveSearchSourceController } from '@/entrypoints/content/logic/live-search-sources';
import type { BookmarkCollectionView } from '@/utils/bookmark-coordinator';
import type { LiveSearchPrimaryController } from '@/utils/live-search-contract';
import { createLiveSearchResumeStore } from '@/utils/live-search-resume-store';
import { createInMemoryPreferencesStorage, createPreferencesModule } from '@/utils/preferences';

const BASE = 'https://pathofexile2.com/trade/search/poe2';
const OFFICIAL_LEAGUES = [
  { id: 'Conquerors of Wraeclast', text: 'Conquerors of Wraeclast' },
  { id: 'Standard', text: 'Standard' },
];

function createController(): LiveSearchPrimaryController {
  return {
    read: () => ({
      gameVersion: 'poe2',
      runtimeLeague: null,
      cumulativeRenderedTotal: 0,
      subscriptions: [],
      rateLimit: { policy: null, rules: {}, nextAllowedAtMs: 0 },
    }),
    subscribe: () => () => {},
    addFromUrl: vi.fn(async () => ({ success: true })),
    retry: vi.fn(() => ({ success: true })),
    remove: vi.fn(),
    teardownAll: vi.fn(async () => {}),
    setResultFilter: vi.fn(),
  };
}

describe('主控台的聯盟大小寫', () => {
  it('舊的小寫上次連線不會讓書籤與連線的網址變成小寫', async () => {
    const stored: Record<string, unknown> = {
      liveSearchResumePlan_poe2: {
        version: 2,
        identities: [
          {
            gameVersion: 'poe2',
            league: 'conquerors of wraeclast',
            searchId: 'H4sIprev',
            name: 'Prev',
            url: `${BASE}/conquerors%20of%20wraeclast/H4sIprev`,
          },
        ],
      },
    };
    const collection: BookmarkCollectionView = {
      groups: [],
      bookmarks: [
        {
          id: 'b1',
          searchRecordId: 'sr_b1',
          gameVersion: 'poe2',
          order: 0,
          name: 'Amulet',
          url: `${BASE}/Conquerors%20of%20Wraeclast/H4sIbook`,
          groupId: 'g1',
        },
      ],
    };
    const sources = createLiveSearchSourceController(
      { readCollection: async () => ({ ok: true, value: collection }), subscribe: () => () => {} },
      createController(),
      {
        origin: 'https://pathofexile2.com',
        fetchLeagues: async () => OFFICIAL_LEAGUES,
        resumeStore: createLiveSearchResumeStore('poe2', {
          get: async () => stored,
          set: async () => {},
          remove: async () => {},
        }),
      },
    );

    await vi.waitFor(() => {
      const snapshot = sources.read();
      expect(snapshot.selectedLeague).toBe('Conquerors of Wraeclast');
      expect(snapshot.groups.flatMap((group) => group.items.map((item) => item.url))).toEqual([
        `${BASE}/Conquerors%20of%20Wraeclast/H4sIbook`,
      ]);
      expect(snapshot.previousConnections?.map((item) => item.url)).toEqual([
        `${BASE}/Conquerors%20of%20Wraeclast/H4sIprev`,
      ]);
    });
    sources.dispose();
  });

  it('送入主控台並切換聯盟時，偏好保留網址的大小寫（官方清單載入失敗也一樣）', async () => {
    const loaded = await createPreferencesModule('poe2', createInMemoryPreferencesStorage());
    if (!loaded.ok) throw new Error('preferences failed to load');
    const preferences = loaded.value;
    const sources = createLiveSearchSourceController(null, createController(), {
      origin: 'https://pathofexile2.com',
      initialLeague: 'Standard',
      preferences,
      fetchLeagues: async () => {
        throw new Error('offline');
      },
    });

    const outcome = await sources.enqueueIncomingConnections!([
      { url: `${BASE}/Conquerors%20of%20Wraeclast/H4sInew`, name: 'New' },
    ]);

    expect(outcome.success).toBe(true);
    expect(sources.getSelectedLeague()).toBe('Conquerors of Wraeclast');
    expect(preferences.read().liveSearchSelectedLeague).toBe('Conquerors of Wraeclast');
    sources.dispose();
  });

  it.each([
    ['書籤', true],
    ['暫時搜尋', false],
  ])('啟用小寫網址的%s時，以主控台的官方大小寫建立連線', async (_label, isBookmark) => {
    const url = `${BASE}/conquerors%20of%20wraeclast/H4sIlower`;
    const controller = createController();
    const bookmark = {
      id: 'b1',
      searchRecordId: 'sr_b1',
      gameVersion: 'poe2' as const,
      order: 0,
      name: 'Amulet',
      url,
      groupId: 'g1',
      // 固定聯盟的書籤不會隨目前聯盟改寫網址
      leaguePinned: true as const,
    };
    const sources = createLiveSearchSourceController(
      {
        readCollection: async () => ({
          ok: true,
          value: { groups: [], bookmarks: isBookmark ? [bookmark] : [] },
        }),
        subscribe: () => () => {},
      },
      controller,
      {
        origin: 'https://pathofexile2.com',
        initialLeague: 'Conquerors of Wraeclast',
        fetchLeagues: async () => OFFICIAL_LEAGUES,
      },
    );

    const outcome = isBookmark
      ? await sources.enable('b1')
      : await sources.enqueueIncomingConnections!([{ url, name: 'New' }]);

    expect(outcome.success).toBe(true);
    expect(controller.addFromUrl).toHaveBeenCalledExactlyOnceWith(
      `${BASE}/Conquerors%20of%20Wraeclast/H4sIlower`,
      expect.anything(),
    );
    sources.dispose();
  });
});
