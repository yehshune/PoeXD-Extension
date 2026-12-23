import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildSearchCriteriaTitle,
  deriveSearchTitleFromUrl,
  formatStatCondition,
} from '../utils/search-criteria-title';
import { resetTradeLabelsForTests, setTradeLabelTestData } from '../utils/trade-label-resolver';

const STATS: Record<string, string> = {
  'explicit.int': '+# 點智慧',
  'explicit.armour': '+# 點護甲 (部分)',
  'explicit.light': '+#% 閃電抗性',
  'explicit.cold': '附加 # 至 # 冰冷傷害',
  'explicit.speed': '增加 #% 攻擊速度',
  'explicit.proc': '擊殺時有 #% 機率觸發等級 18 的召喚幽狼',
  'explicit.life': '+# to maximum Life',
  'explicit.level': '+# to Level of all Skills',
  'explicit.presence': '你無法被冰凍',
  'explicit.onslaught': '使用撲殺時獲得猛攻 # 秒',
  'explicit.projectile': '# 個額外投射物',
  'explicit.recovery': '解放冷卻時間為 # 毫秒',
  'explicit.regen': '每 # 秒獲得 # 點生命',
  'explicit.ignite': '附加 #% 點燃機率',
};

const chest = {
  type_filters: { filters: { category: { option: 'armour.chest' } } },
};
const stats = (...filters: unknown[]) => [{ type: 'and', filters }];
const urlOf = (query: unknown) =>
  `https://www.pathofexile.com/trade2/search/poe2/Standard/${gzipSync(
    Buffer.from(JSON.stringify({ query })),
  ).toString('base64url')}`;

describe('search-criteria-title', () => {
  beforeEach(() => {
    setTradeLabelTestData({
      version: 'poe2',
      officialStats: { 'zh-TW': { stats: STATS } },
      filters: {
        fields: { gem_level: '寶石等級', corrupted: '已汙染' },
        options: {
          category: { 'armour.chest': '胸甲' },
          price: { divine: '神聖石' },
        },
      },
    });
  });
  afterEach(() => resetTradeLabelsForTests());

  it.each([
    ['explicit.int', { min: 25 }, '智慧 ≥ 25'],
    ['explicit.armour', { min: 128 }, '護甲 ≥ 128'],
    ['explicit.light', { min: 30 }, '閃電抗性 ≥ 30%'],
    ['explicit.light', {}, '閃電抗性'],
    ['explicit.cold', { min: 10, max: 20 }, '附加冰冷傷害 10–20'],
    ['explicit.speed', { max: 12 }, '增加攻擊速度 ≤ 12%'],
    ['explicit.proc', { min: 10 }, '擊殺時有機率觸發等級 18 的召喚幽狼 ≥ 10%'],
    ['explicit.life', { min: 80 }, 'maximum Life ≥ 80'],
    ['explicit.level', { min: 2 }, 'Level of all Skills ≥ 2'],
    ['explicit.presence', {}, '你無法被冰凍'],
    ['explicit.int', { min: '', max: null }, '智慧'],
    ['explicit.onslaught', { min: 5 }, '使用撲殺時獲得猛攻 ≥ 5 秒'],
    ['explicit.onslaught', {}, '使用撲殺時獲得猛攻 # 秒'],
    ['explicit.projectile', { min: 2 }, '額外投射物 ≥ 2'],
    ['explicit.recovery', { min: 5 }, '解放冷卻時間為 ≥ 5 毫秒'],
    ['explicit.regen', { min: 3 }, '每 # 秒獲得 # 點生命 ≥ 3'],
    ['explicit.ignite', { min: 10 }, '附加點燃機率 ≥ 10%'],
  ])('把 %s %o 寫成通順的條件', (id, range, expected) => {
    expect(formatStatCondition({ id, ...range } as never, 'poe2')).toBe(expected);
  });

  it('類別加上前兩條詞綴，並略過停用與空的群組', () => {
    const query = {
      stats: [
        { type: 'and', filters: [] },
        ...stats(
          { id: 'explicit.light', disabled: true },
          { id: 'explicit.int', value: { min: 25 } },
          { id: 'explicit.armour', value: { min: 128 } },
          { id: 'explicit.life', value: { min: 80 } },
        ),
      ],
      filters: chest,
    };
    expect(buildSearchCriteriaTitle({ query }, 'poe2')).toBe('胸甲 · 智慧 ≥ 25 · 護甲 ≥ 128');
  });

  it('排除的詞綴標明排除，並排在要有的詞綴後面', () => {
    const excluded = {
      type: 'not',
      filters: [{ id: 'explicit.light', value: { min: 30 } }],
    };
    expect(buildSearchCriteriaTitle({ query: { stats: [excluded], filters: chest } }, 'poe2')).toBe(
      '胸甲 · 排除「閃電抗性 ≥ 30%」',
    );
    const wanted = stats({ id: 'explicit.int', value: { min: 25 } });
    expect(buildSearchCriteriaTitle({ query: { stats: [excluded, ...wanted] } }, 'poe2')).toBe(
      '智慧 ≥ 25 · 排除「閃電抗性 ≥ 30%」',
    );
  });

  it('有設價格時接在詞綴後面', () => {
    const query = {
      stats: stats({ id: 'explicit.int', value: { min: 25 } }),
      filters: {
        ...chest,
        trade_filters: { filters: { price: { max: 5, option: 'divine' } } },
      },
    };
    expect(buildSearchCriteriaTitle({ query }, 'poe2')).toBe('胸甲 · 智慧 ≥ 25 · ≤ 5 神聖石');
  });

  it.each([
    ['通貨包成物件', { max: 5, option: { option: 'divine' } }, '≤ 5 神聖石'],
    ['無效的數值', { min: Number.NaN, max: 5 }, '≤ 5'],
  ])('價格條件%s時仍寫成可讀的文字', (_name, price, expected) => {
    const query = { filters: { trade_filters: { filters: { price } } } };
    expect(buildSearchCriteriaTitle({ query }, 'poe2')).toBe(expected);
  });

  it('沒有詞綴時改用其他篩選條件', () => {
    const query = {
      stats: stats(),
      filters: {
        misc_filters: {
          filters: { gem_level: { min: 20 }, corrupted: { option: 'true' } },
        },
      },
    };
    expect(buildSearchCriteriaTitle({ query }, 'poe2')).toBe('寶石等級 ≥ 20 · 已汙染 是');
  });

  it('只有關鍵字時用關鍵字，完全沒有條件時回傳空字串', () => {
    expect(buildSearchCriteriaTitle({ query: { term: ' Headhunter ' } }, 'poe2')).toBe(
      'Headhunter',
    );
    expect(
      buildSearchCriteriaTitle({ query: { status: { option: 'online' }, stats: stats() } }, 'poe2'),
    ).toBe('');
  });

  it('從搜尋網址取得標題；舊版短網址回傳空字串', async () => {
    const query = { name: '魔血', type: '重型腰帶', stats: stats() };
    expect(await deriveSearchTitleFromUrl(urlOf(query))).toBe('魔血 (重型腰帶)');
    expect(
      await deriveSearchTitleFromUrl('https://www.pathofexile.com/trade/search/Standard/X8QWk6'),
    ).toBe('');
  });
});
