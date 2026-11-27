// @vitest-environment happy-dom
import { nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import {
  ResultSimilarButtonAdapter,
  ResultSimilarMarksAdapter,
} from '@/entrypoints/content/logic/result-similar-search';
import {
  createPriceInDivineConverter,
  loadEnglishStatText,
} from '@/entrypoints/content/logic/similar-search-feature';
import {
  mountSimilarSearchPanelHost,
  panelPosition,
  SIMILAR_PANEL_HOST_TAG,
} from '@/entrypoints/content/logic/similar-search-panel-host';
import type {
  SimilarSearchSession,
  SimilarSessionState,
} from '@/entrypoints/content/logic/similar-search-session';
import { resetI18nStateForTests, setActiveDisplayLocale } from '@/utils/i18n';
import { TradeResultCache } from '@/utils/trade-result-cache';
import { chestResult, englishStatText } from './helpers/similar-search-fixtures';

describe('找相似面板位置', () => {
  const viewport = { width: 1600, height: 1000 };

  it('下方空間夠時放在列的下方，最大高度是到視窗底部的空間', () => {
    expect(panelPosition({ top: 100, left: 300, bottom: 180, right: 900 }, viewport)).toEqual({
      top: 186,
      left: 300,
      maxHeight: 806,
    });
  });

  it('列靠近視窗底部時改往上開，貼齊列的上緣，右邊不超出視窗並尊重縮放寬度', () => {
    expect(panelPosition({ top: 900, left: 1500, bottom: 980, right: 1590 }, viewport)).toEqual({
      bottom: 106,
      left: 1152,
      maxHeight: 886,
    });
    expect(
      panelPosition({ top: 900, left: 1500, bottom: 980, right: 1590 }, viewport, 528),
    ).toEqual({
      bottom: 106,
      left: 1064,
      maxHeight: 886,
    });
  });

  it('上下都放不下時佔滿視窗高度，面板內捲動', () => {
    const small = { width: 1600, height: 500 };
    expect(panelPosition({ top: 150, left: 10, bottom: 330, right: 600 }, small)).toEqual({
      top: 8,
      left: 10,
      maxHeight: 484,
    });
  });

  it('觸發列位於視窗外（捲出或視窗縮小）時仍夾在視窗邊界內，不會出現負的 top／bottom', () => {
    expect(
      panelPosition(
        { top: 1272, left: 1053, bottom: 1500, right: 1600 },
        { width: 2217, height: 1090 },
      ),
    ).toEqual({
      bottom: 8,
      left: 1053,
      maxHeight: 1074,
    });
    expect(panelPosition({ top: 1000, left: 300, bottom: 1120, right: 900 }, viewport)).toEqual({
      bottom: 8,
      left: 300,
      maxHeight: 984,
    });
    expect(panelPosition({ top: -300, left: 300, bottom: -50, right: 900 }, viewport)).toEqual({
      top: 8,
      left: 300,
      maxHeight: 984,
    });
  });

  it('從左側邊欄開啟時貼齊側邊欄右緣並與被點列上緣對齊；靠近底部時改對齊下緣往上開', () => {
    expect(
      panelPosition(
        { top: 180, left: 14, bottom: 250, right: 440, placement: 'sidebar' },
        viewport,
        440,
        { left: 380, right: 0 },
      ),
    ).toEqual({
      top: 180,
      left: 386,
      maxHeight: 812,
    });
    expect(
      panelPosition(
        { top: 820, left: 14, bottom: 900, right: 440, placement: 'sidebar' },
        viewport,
        440,
        { left: 380, right: 0 },
      ),
    ).toEqual({
      bottom: 100,
      left: 386,
      maxHeight: 892,
    });
  });

  it('從右側邊欄開啟時貼齊側邊欄左緣；視窗過窄時仍不超出視窗邊界', () => {
    expect(
      panelPosition(
        { top: 180, left: 1240, bottom: 250, right: 1580, placement: 'sidebar' },
        viewport,
        440,
        { left: 0, right: 380 },
      ),
    ).toEqual({
      top: 180,
      left: 774,
      maxHeight: 812,
    });
    expect(
      panelPosition(
        { top: 180, left: 14, bottom: 250, right: 360, placement: 'sidebar' },
        { width: 700, height: 1000 },
        440,
        { left: 380, right: 0 },
      ),
    ).toEqual({
      top: 180,
      left: 252,
      maxHeight: 812,
    });
  });
});

describe('英文市集 stat 寫法', () => {
  it('依版本載入，同一代碼有多種寫法時取第一個', async () => {
    const paths: string[] = [];
    const lookup = await loadEnglishStatText('poe2', async (path) => {
      paths.push(path);
      return {
        stats: {
          'explicit.stat_1': ['+# to Strength', 'other'],
          'explicit.stat_2': '+#% to Fire Resistance',
        },
      };
    });
    expect(paths).toEqual(['json/poe2/locales/en/trade-stats.json']);
    expect(lookup('explicit.stat_1')).toBe('+# to Strength');
    expect(lookup('explicit.stat_2')).toBe('+#% to Fire Resistance');
    expect(lookup('missing')).toBeUndefined();
  });
});

describe('價格換算成神聖石（價格感知排序用）', () => {
  it('支援 PoE1 混沌石、PoE2 崇高石與直接神聖石標價，缺少匯率或無標價回傳 undefined', () => {
    const poe1 = createPriceInDivineConverter({
      primary: 'chaos',
      rates: { chaos: 1, alch: 0.1, divine: 150 },
    })!;
    expect(poe1({ id: 'a', item: {}, listing: { price: { amount: 2, currency: 'divine' } } })).toBe(
      2,
    );
    expect(poe1({ id: 'b', item: {}, listing: { price: { amount: 75, currency: 'chaos' } } })).toBe(
      0.5,
    );
    expect(
      poe1({ id: 'c', item: {}, listing: { price: { amount: 150, currency: 'alch' } } }),
    ).toBeCloseTo(0.1);
    expect(poe1({ id: 'd', item: {}, listing: {} })).toBeUndefined();
    expect(createPriceInDivineConverter({ primary: 'chaos', rates: { chaos: 1 } })).toBeUndefined();
  });
});

describe('結果列按鈕與列標記樣式隔離與屬性標記', () => {
  it('離開合成批次只移除標記樣式，保留常駐按鈕樣式，且會標記可見的屬性行並忽略 invisible', () => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <div id="trade">
        <div class="results">
          <div class="resultset">
            <div class="row" data-id="r1">
              <div class="left"><button class="copy"></button></div>
              <div class="middle">
                <div class="item-popup">
                  <div class="item-property"><span data-field="ev">Evasion Rating: 500</span></div>
                  <div class="item-mod"><span data-field="stat.explicit.stat_3299347043">+90 to maximum Life</span></div>
                  <div class="itemPopupAdditional">
                    <span data-field="ar" class="s lc s invisible">Armour</span>
                    <span data-field="ev" class="s lc s aug">Evasion 600</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    const cache = new TradeResultCache();
    cache.ingestResult(chestResult('r1', { life: 90, evasion: 50 }));
    const buttonAdapter = new ResultSimilarButtonAdapter('poe1', document, cache);
    const marksAdapter = new ResultSimilarMarksAdapter(document);
    buttonAdapter.setOpener(() => {});

    expect(document.getElementById('poexd-result-similar-search-button-style')).not.toBeNull();
    expect(document.querySelector('.poexd-similar-btn')).not.toBeNull();

    const draft = {
      version: 'poe1' as const,
      category: 'armour.chest',
      baseType: 'Coronal Leather',
      scope: 'category' as const,
      goal: 'comparable' as const,
      tolerance: 80,
      status: 'securable',
      stats: [],
      properties: [
        { id: 'ev' as const, value: 600, enabled: true, threshold: 480, customized: false },
      ],
    };
    marksAdapter.setView({
      draft,
      englishStatText,
      batch: {
        key: 'strict',
        kind: 'strict',
        total: 1,
        inexact: false,
        results: [
          {
            id: 'r1',
            entry: chestResult('r1', { life: 90, evasion: 50 }),
            similarity: 0.96,
            excess: 0,
            marks: {
              'pseudo.pseudo_total_life': 'within',
              ev: 'met',
              ar: 'missing',
            },
          },
        ],
      },
    });

    expect(document.getElementById('poexd-result-similar-search-marks-style')).not.toBeNull();
    expect(document.querySelector('.item-property')?.getAttribute('data-poexd-similar-mark')).toBe(
      'met',
    );
    expect(
      document
        .querySelector('.itemPopupAdditional [data-field="ev"]')
        ?.getAttribute('data-poexd-similar-mark'),
    ).toBe('met');
    expect(
      document
        .querySelector('.itemPopupAdditional [data-field="ar"]')
        ?.getAttribute('data-poexd-similar-mark'),
    ).toBeNull();
    expect(document.querySelector('.item-mod')?.getAttribute('data-poexd-similar-mark')).toBe(
      'within',
    );

    // 全面達標（100%）且平均高出 ≥ 5% 時標章補顯示 (+XX%)；低於 5% 則維持純 100%
    marksAdapter.setView({
      draft,
      englishStatText,
      batch: {
        key: 'similarity',
        kind: 'similarity',
        total: 1,
        inexact: false,
        results: [
          {
            id: 'r1',
            entry: chestResult('r1', { life: 135, fire: 120, evasion: 70 }),
            similarity: 1,
            excess: 0.35,
            marks: { 'pseudo.pseudo_total_life': 'met' },
          },
        ],
      },
    });
    expect(document.querySelector('.poexd-similar-badge')?.textContent).toBe('相似 100% (+35%)');

    marksAdapter.setView({
      draft,
      englishStatText,
      batch: {
        key: 'similarity',
        kind: 'similarity',
        total: 1,
        inexact: false,
        results: [
          {
            id: 'r1',
            entry: chestResult('r1', { life: 102, fire: 92, evasion: 51 }),
            similarity: 1,
            excess: 0.02,
            marks: { 'pseudo.pseudo_total_life': 'met' },
          },
        ],
      },
    });
    expect(document.querySelector('.poexd-similar-badge')?.textContent).toBe('相似 100%');

    // 切回使用者搜尋：只移除標記樣式與 DOM，常駐按鈕與其樣式必須保留
    marksAdapter.setView(undefined);
    expect(document.getElementById('poexd-result-similar-search-marks-style')).toBeNull();
    expect(document.getElementById('poexd-result-similar-search-button-style')).not.toBeNull();
    expect(document.querySelector('.poexd-similar-badge')).toBeNull();
    expect(document.querySelector('[data-poexd-similar-mark]')).toBeNull();
    expect(document.querySelector('.poexd-similar-btn')).not.toBeNull();

    buttonAdapter.cleanup();
    expect(document.getElementById('poexd-result-similar-search-button-style')).toBeNull();
  });
});

describe('找相似面板草稿詞綴共用漢化', () => {
  const flush = async () => {
    await Promise.resolve();
    await nextTick();
    await Promise.resolve();
    await nextTick();
  };

  it('未開面板不載入翻譯器；開啟後依顯示語系即時翻譯草稿詞綴，重開不重複載入', async () => {
    resetI18nStateForTests('zh-TW');
    const listeners = new Set<(state: SimilarSessionState) => void>();
    let state: SimilarSessionState = {
      open: false,
      phase: 'editing',
      batches: [],
      activeKey: 'home',
      replaced: false,
      dropped: [],
      priceOrderAvailable: false,
      sortMode: 'similarity',
    };
    const emitState = (next: SimilarSessionState) => {
      state = next;
      listeners.forEach((listener) => listener(state));
    };
    const fakeSession = {
      getState: () => state,
      subscribe: (listener: (next: SimilarSessionState) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      updateDraft: () => undefined,
      start: async () => undefined,
      activate: async () => undefined,
      setSortMode: async () => undefined,
      backToMySearch: async () => undefined,
      close: async () => undefined,
    } as unknown as SimilarSearchSession;

    const loads: string[] = [];
    const host = mountSimilarSearchPanelHost({
      ctx: undefined,
      version: 'poe1',
      session: fakeSession,
      loadModTranslator: async (version, locale) => {
        loads.push(`${version}:${locale}`);
        if (locale === 'zh-TW') {
          return {
            translate: (line) => (line === '+128 to maximum Life' ? '+128 最大生命' : undefined),
          };
        }
        if (locale === 'zh-CN') {
          return {
            translate: (line) => (line === '+128 to maximum Life' ? '+128 最大生命值' : undefined),
          };
        }
        return undefined;
      },
    });

    try {
      await flush();
      expect(loads).toEqual([]);

      const openState: SimilarSessionState = {
        ...state,
        open: true,
        anchor: { top: 100, left: 200, bottom: 160, right: 600 },
        sourceName: 'Test Chest',
        draft: {
          version: 'poe1',
          category: 'armour.chest',
          baseType: 'Astral Plate',
          scope: 'category',
          goal: 'comparable',
          tolerance: 80,
          status: 'securable',
          stats: [
            {
              key: 'pseudo.pseudo_total_life',
              id: 'pseudo.pseudo_total_life',
              text: '+128 to maximum Life',
              value: 128,
              role: 'reference',
              domain: 'any',
              threshold: 102,
              customized: false,
              pseudo: true,
            },
          ],
          properties: [],
        },
      };
      emitState(openState);
      await flush();

      const shadow = document.querySelector(SIMILAR_PANEL_HOST_TAG)?.shadowRoot;
      const statLineText = () => shadow?.querySelector('.stat-line')?.textContent?.trim();
      expect(loads).toEqual(['poe1:zh-TW']);
      expect(statLineText()).toBe('+128 最大生命');

      // 關閉再重開同一語系不重複載入
      emitState({ ...openState, open: false });
      await flush();
      emitState(openState);
      await flush();
      expect(loads).toEqual(['poe1:zh-TW']);
      expect(statLineText()).toBe('+128 最大生命');

      // 切到英文語系時退回原文
      setActiveDisplayLocale('en');
      await flush();
      expect(loads).toEqual(['poe1:zh-TW', 'poe1:en']);
      expect(statLineText()).toBe('+128 to maximum Life');

      // 切到簡體中文時即時換成簡中譯文
      setActiveDisplayLocale('zh-CN');
      await flush();
      expect(loads).toEqual(['poe1:zh-TW', 'poe1:en', 'poe1:zh-CN']);
      expect(statLineText()).toBe('+128 最大生命值');
    } finally {
      host.dispose();
      resetI18nStateForTests('zh-TW');
    }
  });
});
