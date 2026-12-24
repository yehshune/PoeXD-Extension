// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  createPobBuildView,
  type PobBuildSession,
} from '@/components/sidebar/pob-build/pob-build-view';
import { parsePobBuildXml } from '@/utils/pob-build';
import { parseItemArt } from '@/utils/pob-item-art';
import { createTradeNameCatalog } from '@/utils/pob-shopping-list';

const ITEMS = [
  ['Helmet', "Alpha's Howl", 'Armoured Cap', 'Armours/Helmets/Uniques/AlphasHowl'],
  ['Body Armour', 'Test Robe', 'Old Robe', 'Armours/BodyArmours/Uniques/TestRobe'],
  ['Belt', 'Test Belt', 'Old Belt', 'Belts/Uniques/TestBelt'],
  ['Ring 1', 'Test Ring', 'Old Ring', 'Rings/Uniques/TestRing'],
  ['Weapon 1', 'Test Wand', 'Known Wand', 'Weapons/Wands/Uniques/TestWand'],
] as const;

const BUILD_XML = `<PathOfBuilding2>
<Build level="90" className="Witch" ascendClassName="None"/>
<Items activeItemSet="1">
${ITEMS.map(
  ([, name, base], index) => `<Item id="${index + 1}">
Rarity: UNIQUE
${name}
${base}
Item Level: 80
Implicits: 0
</Item>`,
).join('\n')}
<ItemSet id="1">
${ITEMS.map(([slot], index) => `<Slot name="${slot}" itemId="${index + 1}"/>`).join('\n')}
</ItemSet>
</Items>
</PathOfBuilding2>`;

describe('裝備圖片的背包格數', () => {
  it('非武器部位用部位固定的格數，底材不在圖片資料裡也不會縮成 1×1；武器依物品尺寸', () => {
    const view = createPobBuildView({
      version: 'poe2',
      catalog: createTradeNameCatalog({ englishItems: ITEMS.map(([, name]) => name) }),
      displayNames: undefined,
      matcher: undefined,
      visceraMods: undefined,
      modTranslator: undefined,
      itemArt: parseItemArt(
        {
          bases: { 'Known Wand': ['Weapons/Wands/KnownWand', 1, 3] },
          uniques: Object.fromEntries(ITEMS.map(([, name, , path]) => [name, [path]])),
        },
        'poe2',
      ),
    });
    const session: PobBuildSession = {
      id: 'b1',
      name: 'Build',
      code: 'code',
      build: parsePobBuildXml(BUILD_XML),
      collapsed: false,
      hideDone: false,
      itemSetId: '1',
      skillSetId: '',
      done: new Set(),
      removed: new Set(),
      searchSelections: {},
      searchDefaults: {},
      searchOverrides: {},
    };

    const rows = view.toView(session).groups.flatMap((group) => group.rows);
    expect(Object.fromEntries(rows.map((row) => [row.slot, row.iconSize]))).toEqual({
      Helmet: { width: 2, height: 2 },
      'Body Armour': { width: 2, height: 3 },
      Belt: { width: 2, height: 1 },
      'Ring 1': { width: 1, height: 1 },
      'Weapon 1': { width: 1, height: 3 },
    });
  });
});
