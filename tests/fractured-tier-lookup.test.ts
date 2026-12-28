import { afterEach, describe, expect, it } from 'vitest';
import { findModTiersByStatId as findTiersInRawMods } from '@/entrypoints/content/logic/tier-domain-service';
import {
  findModTiersByStatId,
  resetAffixLexiconCacheForTests,
  setAffixLexiconMockData,
  type ModsTiersArtifact,
} from '@/utils/affix-lexicon';

const tier = (level: number, affinity: string, id: string) => ({
  level,
  params: [level],
  values: [[String(level)]],
  groupIdx: 0,
  typeIdx: 0,
  affinities: [affinity],
  generation_type: '2',
  id,
});

/** stat_1 一般與血鍛共用；stat_2 只有血鍛；stat_3 只有一般；stat_4 一般與工藝共用 */
const artifact = {
  typeTable: [['shield']],
  groups: ['# test'],
  tiers: [
    tier(1, 'normal', 'explicit.stat_1'),
    tier(65, 'bloodforged', 'fractured.stat_1'),
    tier(66, 'bloodforged', 'fractured.stat_2'),
    tier(3, 'normal', 'explicit.stat_3'),
    tier(4, 'normal', 'explicit.stat_4'),
    tier(5, 'essence', 'crafted.stat_4'),
  ],
} as unknown as ModsTiersArtifact;

const rawMods = Object.fromEntries(
  Object.entries(Object.groupBy(artifact.tiers, ({ id }) => id ?? '')),
);
const byGroup = { '# test': artifact.tiers } as unknown as Record<string, any>;

const lexiconLookup = (data: ModsTiersArtifact | Record<string, any>) => (statId: string) => {
  setAffixLexiconMockData('poe2', data);
  return findModTiersByStatId(statId, 'poe2', 'en');
};

afterEach(() => resetAffixLexiconCacheForTests());

describe.each([
  ['精簡格式', lexiconLookup(artifact)],
  ['以代碼分組的資料', lexiconLookup(rawMods)],
  ['以詞綴分組的資料', lexiconLookup(byGroup)],
  ['T 階服務的原始資料', (statId: string) => findTiersInRawMods(statId, rawMods)],
])('破裂代碼的階級查詢：%s', (_name, lookup) => {
  const levels = (statId: string) => lookup(statId)?.map((found) => Number(found.level)) ?? null;

  it('一般與破裂條件都列出一般詞綴與血鍛的階級，一般詞綴在前', () => {
    expect(levels('explicit.stat_1')).toEqual([1, 65]);
    expect(levels('fractured.stat_1')).toEqual([1, 65]);
  });

  it('只有其中一種時照樣查得到', () => {
    expect(levels('fractured.stat_2')).toEqual([66]);
    expect(levels('explicit.stat_2')).toEqual([66]);
    expect(levels('fractured.stat_3')).toEqual([3]);
    expect(levels('fractured.stat_9')).toBeNull();
  });

  it('其他前綴命中自己的階級後不併入一般詞綴', () => {
    expect(levels('crafted.stat_4')).toEqual([5]);
  });
});
