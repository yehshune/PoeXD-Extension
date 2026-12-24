import { describe, expect, it } from 'vitest';
import { criteriaFromTradeQuery, sliceOverlayCriteria } from '@/utils/criteria-overlay';
import { toEntrySearchSelection } from '@/utils/pob-build-store';
import {
  applyResolvedEntrySearch,
  cloneEntrySearchSelection,
  isSelectionDraftModified,
  normalizeSelectionForEntry,
  resolveEntrySearch,
  selectionFromRowState,
} from '@/utils/pob-entry-search';
import {
  normalizeTradePrice,
  tradePriceCurrencies,
  tradePriceFilterValue,
  tradePriceOfFilterValue,
} from '@/utils/trade-price-filter';
import { areTradeQueriesEqual, setTradeFilterField } from '@/utils/trade-query-tuning';

describe('直購價條件', () => {
  it('去掉無效金額與等值通貨，沒有條件時為 undefined', () => {
    expect(normalizeTradePrice({ min: 0, max: -1, currency: 'equivalent' })).toBeUndefined();
    expect(normalizeTradePrice({ min: '2', max: Number.NaN, currency: 'divine' })).toEqual({
      min: 2,
      currency: 'divine',
    });
    expect(normalizeTradePrice({ max: 5, currency: '<script>' })).toEqual({ max: 5 });
    expect(normalizeTradePrice([1])).toBeUndefined();
    expect(normalizeTradePrice({ max: 2_000_000_000 })).toEqual({ max: 2_000_000_000 });
  });

  it('和 query 的欄位值互轉，保留只有通貨的條件', () => {
    expect(tradePriceFilterValue({ max: 5, currency: 'divine' })).toEqual({
      max: 5,
      option: 'divine',
    });
    expect(tradePriceFilterValue({})).toBeNull();
    expect(tradePriceOfFilterValue({ option: 'divine' })).toEqual({ currency: 'divine' });
    expect(tradePriceOfFilterValue({ min: 1, max: 3 })).toEqual({ min: 1, max: 3 });
  });

  it('目前用了選單沒有的通貨時補進選單', () => {
    expect(tradePriceCurrencies('poe2', 'mirror').at(-1)).toBe('mirror');
    expect(tradePriceCurrencies('poe2', 'divine')).toEqual(tradePriceCurrencies('poe2'));
  });
});

describe('setTradeFilterField', () => {
  it('新增後再移除會回到原本的搜尋，且不改到原物件', () => {
    const raw = { query: { status: { option: 'any' }, filters: {} }, sort: { price: 'asc' } };
    const added = setTradeFilterField(raw, 'trade_filters', 'price', { max: 5 });
    expect(added).toMatchObject({
      query: { filters: { trade_filters: { filters: { price: { max: 5 } } } } },
      sort: { price: 'asc' },
    });
    expect(raw.query.filters).toEqual({});
    const removed = setTradeFilterField(added, 'trade_filters', 'price', null);
    expect(areTradeQueriesEqual(removed, raw)).toBe(true);
    expect(areTradeQueriesEqual(added, raw)).toBe(false);
  });

  it('官方表單留下的 null 界線，改回原值後視為未修改', () => {
    const price = (value: Record<string, unknown>) => ({
      filters: { trade_filters: { filters: { price: value } } },
    });
    const raw = price({ min: null, max: 5 });
    expect(areTradeQueriesEqual(price({ max: 5 }), raw)).toBe(true);
    expect(areTradeQueriesEqual(price({ max: 6 }), raw)).toBe(false);
  });

  it('保留同區塊其他條件；區塊停用時不會連帶啟用原本沒生效的條件', () => {
    const query = (disabled: boolean) => ({
      filters: {
        type_filters: {
          disabled,
          filters: { rarity: { option: 'rare' }, category: { option: 'armour' } },
        },
      },
    });
    const set = (disabled: boolean) =>
      setTradeFilterField(query(disabled), 'type_filters', 'category', { option: 'weapon' });
    expect(set(false).filters).toMatchObject({
      type_filters: { filters: { rarity: { option: 'rare' }, category: { option: 'weapon' } } },
    });
    expect(set(true).filters).toEqual({
      type_filters: { filters: { category: { option: 'weapon' } } },
    });
  });

  it('移除停用區塊或不存在的欄位時不更動，停用區塊的其他條件照樣保留', () => {
    const disabled = {
      filters: {
        type_filters: {
          disabled: true,
          filters: { rarity: { option: 'rare' }, category: { option: 'armour' } },
        },
      },
    };
    expect(setTradeFilterField(disabled, 'type_filters', 'category', null)).toEqual(disabled);
    const active = { filters: { trade_filters: { filters: { price: { max: 5 } } } } };
    expect(setTradeFilterField(active, 'trade_filters', 'sale_type', null)).toEqual(active);
  });
});

describe('疊加單一欄位', () => {
  const criteria = criteriaFromTradeQuery({
    filters: {
      type_filters: { filters: { category: { option: 'armour' }, rarity: { option: 'rare' } } },
    },
  });
  const fieldsOf = (target: Parameters<typeof sliceOverlayCriteria>[1]) =>
    sliceOverlayCriteria(criteria, target).fields.map((entry) => entry.field);

  it('可以只取一個欄位，或取整個區塊但排除另外顯示的欄位', () => {
    expect(fieldsOf({ kind: 'field', section: 'type_filters', field: 'category' })).toEqual([
      'category',
    ]);
    expect(fieldsOf({ kind: 'section', section: 'type_filters', except: ['category'] })).toEqual([
      'rarity',
    ]);
  });
});

describe('PoB 項目的價格條件', () => {
  const ring = {
    kind: 'equipment' as const,
    searchBase: { status: { option: 'securable' }, type: 'Ruby Ring' },
  };
  const gem = {
    kind: 'gem' as const,
    level: 20,
    searchBase: { status: { option: 'securable' }, type: 'Fireball' },
  };
  const price = { max: 5, currency: 'divine' };

  it('裝備與寶石都會帶入 query，沒設定時不變', () => {
    const expected = { trade_filters: { filters: { price: { max: 5, option: 'divine' } } } };
    expect(resolveEntrySearch(ring, { price }).query).toMatchObject({ filters: expected });
    expect(resolveEntrySearch(gem, { price }).query).toMatchObject({
      filters: { ...expected, misc_filters: { filters: { gem_level: { min: 20 } } } },
    });
    expect(resolveEntrySearch(ring).query).toEqual(ring.searchBase);
  });

  it('存檔、草稿與還原都保留價格，清掉後不殘留', () => {
    expect(toEntrySearchSelection({ price })).toEqual({ price });
    expect(toEntrySearchSelection({ price: { max: -1 } })).toBeUndefined();
    expect(cloneEntrySearchSelection({ price })).toEqual({ price });
    expect(normalizeSelectionForEntry(ring, { price })).toEqual({ price });
    const row = applyResolvedEntrySearch(
      { ...ring, filters: [] },
      resolveEntrySearch(ring, { price }),
    );
    expect(selectionFromRowState(row)).toEqual({ price });
    const cleared = applyResolvedEntrySearch(row, resolveEntrySearch(ring, {}));
    expect(cleared).not.toHaveProperty('price');
    expect(isSelectionDraftModified(row, cleared)).toBe(true);
    expect(isSelectionDraftModified(row, { ...row, price: { ...price } })).toBe(false);
  });
});
