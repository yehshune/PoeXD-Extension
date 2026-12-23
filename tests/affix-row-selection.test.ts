import { describe, expect, it } from 'vitest';
import {
  buildAffixRows,
  indexRowsByStatId,
  planAdd,
  planRemove,
  planSetTier,
  projectRowSelections,
} from '@/components/sidebar/affix-row-selection';
import type { ModGroup, ModTier } from '@/components/sidebar/types';
import type { StatGroupFilterEntry } from '@/utils/stat-filter-rpc';

const tier = (key: string, ids: string[], values: string[][]): ModTier => ({
  affinities: ['normal'],
  generation_type: '1',
  key,
  displayTemplate: key,
  level: '1',
  values,
  types: ['boots'],
  ids,
});

const makeMod = (id: string, key: string, ids: string[], tierValues: string[][][]): ModGroup => ({
  id,
  ids,
  key,
  displayTemplate: key,
  details: '',
  generation_type: '1',
  affinities: ['normal'],
  tiers: tierValues.map((values) => tier(key, ids, values)),
});

const life = makeMod('life', '# Life', ['explicit.life'], [[['10', '19']], [['20', '29']]]);
const hybrid = makeMod(
  'hybrid',
  '# Armour|||||# Life',
  ['explicit.armour', 'explicit.life'],
  [
    [
      ['5', '9'],
      ['1', '4'],
    ],
  ],
);

let nextBinding = 0;
const entry = (
  statId: string,
  modGroup: string | null,
  overrides: Partial<StatGroupFilterEntry> = {},
): StatGroupFilterEntry => ({
  statId,
  bindingId: `b${++nextBinding}`,
  category: 'boots',
  modGroup,
  min: null,
  max: null,
  ...overrides,
});

const rows = buildAffixRows([life, hybrid]);
const rowsByStatId = indexRowsByStatId(rows);
const project = (entries: StatGroupFilterEntry[], owners = new Map<string, string>()) =>
  projectRowSelections(entries, rowsByStatId, 'boots', owners);

describe('官方條件對應到詞綴列', () => {
  it('同一列加入多次時，以最後加的那一條為準並回報總數', () => {
    const entries = [
      entry('explicit.life', '# Life', { min: 10 }),
      entry('explicit.life', '# Life', { min: 20 }),
    ];
    const selection = project(entries).selections.get('life_normal')!;
    expect(selection).toMatchObject({ count: 2, tierIndex: 1, current: [entries[1]] });
  });

  it('不限數值與自訂數值都算已加入，但不對應任何階級', () => {
    for (const min of [null, 15]) {
      const { selections } = project([entry('explicit.life', '# Life', { min })]);
      expect(selections.get('life_normal')).toMatchObject({ count: 1, tierIndex: null });
    }
  });

  it('複合詞綴的多筆條件算同一條，且不影響共用同一條件的單一詞綴', () => {
    const { selections, others } = project([
      entry('explicit.armour', '# Armour|||||# Life', { min: 5 }),
      entry('explicit.life', '# Armour|||||# Life', { min: 1 }),
    ]);
    expect(selections.get('hybrid_normal')).toMatchObject({ count: 1, tierIndex: 0 });
    expect(selections.has('life_normal')).toBe(false);
    expect(others.size).toBe(0);
  });

  it('其他類別或沒有類別紀錄的同詞綴只列入另有，不算已加入', () => {
    const { selections, others } = project([
      entry('explicit.life', '# Life', { category: 'gloves' }),
      entry('explicit.life', null, { category: null }),
    ]);
    expect(selections.size).toBe(0);
    expect(others.get('life_normal')).toEqual({ count: 2, categories: ['gloves', null] });
    expect(others.has('hybrid_normal')).toBe(false);
  });

  it('條件改標成目前類別後，分組有沒有大類前綴都認得；沒有分組時對應唯一可能的列', () => {
    for (const modGroup of ['normal::# Life', null]) {
      expect(project([entry('explicit.life', modGroup)]).selections.has('life_normal')).toBe(true);
    }
  });

  it('分組相同的兩列以加入它的那一列為準', () => {
    const twin = { ...life, id: 'twin' };
    const index = indexRowsByStatId(buildAffixRows([life, twin]));
    const added = entry('explicit.life', '# Life');
    const owners = new Map([[added.bindingId!, 'twin_normal']]);
    const { selections } = projectRowSelections([added], index, 'boots', owners);
    expect([...selections.keys()]).toEqual(['twin_normal']);
  });
});

describe('寫入官方條件的操作', () => {
  it('加入時預設不限數值，指定階級時帶入下限', () => {
    const [lifeRow] = rows;
    expect(planAdd(lifeRow!, 'boots')).toEqual([
      expect.objectContaining({ kind: 'add', statId: 'explicit.life', min: undefined }),
    ]);
    expect(planAdd(lifeRow!, 'boots', life.tiers[1])).toEqual([
      expect.objectContaining({ kind: 'add', min: '20', category: 'boots', modGroup: '# Life' }),
    ]);
  });

  it('改階級只改值；使用者刪掉其中一筆時補回；移除時整組移除', () => {
    const armour = entry('explicit.armour', '# Armour|||||# Life');
    const selection = project([armour]).selections.get('hybrid_normal')!;
    expect(planSetTier(selection, 'boots', hybrid.tiers[0]!)).toEqual([
      expect.objectContaining({ kind: 'update', bindingId: armour.bindingId, min: '5' }),
      expect.objectContaining({ kind: 'add', statId: 'explicit.life', min: '1' }),
    ]);
    expect(planRemove(selection)).toEqual([{ kind: 'remove', bindingId: armour.bindingId }]);
  });

  it('沒有官方 ID 的子行略過', () => {
    const partial = makeMod('partial', '# A|||||# B', ['explicit.a', ''], []);
    const [row] = buildAffixRows([partial]);
    expect(planAdd(row!, 'boots').map((op) => op.kind === 'add' && op.statId)).toEqual([
      'explicit.a',
    ]);
  });
});
