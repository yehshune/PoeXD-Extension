// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  createPobBuildView,
  type PobBuildSession,
} from '@/components/sidebar/pob-build/pob-build-view';
import { parsePobBuildXml } from '@/utils/pob-build';
import { createTradeNameCatalog } from '@/utils/pob-shopping-list';
import { pobBuildXml } from './helpers/pob-workspace-fixtures';

const englishItems = ['Rise of the Phoenix', 'Mosaic Kite Shield', 'Plate Vest'];

describe('PoB 項目的基底名稱', () => {
  it('以顯示語系書寫，搜尋條件仍用市集的名稱', () => {
    const view = createPobBuildView({
      version: 'poe1',
      catalog: createTradeNameCatalog({ englishItems }),
      displayNames: createTradeNameCatalog({
        englishItems,
        localizedItems: ['浴火重生', '鑲嵌鳶盾', '鎧甲背心'],
      }),
      matcher: undefined,
      visceraMods: undefined,
      modTranslator: undefined,
      itemArt: undefined,
    } as never);
    const session: PobBuildSession = {
      id: 'b1',
      name: 'Build',
      code: 'code',
      build: parsePobBuildXml(pobBuildXml()),
      collapsed: false,
      hideDone: false,
      itemSetId: '1',
      skillSetId: '1',
      done: new Set(),
      removed: new Set(),
      searchSelections: {},
      searchDefaults: {},
      searchOverrides: {},
    } as never;

    const rows = view.toView(session).groups.flatMap((group) => group.rows);
    const shield = rows.find((row) => row.label.includes('浴火重生'));
    expect(shield?.baseLabel).toBe('鑲嵌鳶盾');
    expect(shield?.query?.type).toBe('Mosaic Kite Shield');
    // 寶石、對不到市集物品的項目沒有指定基底
    expect(rows.filter((row) => row.query === null).every((row) => !row.baseLabel)).toBe(true);
  });
});
