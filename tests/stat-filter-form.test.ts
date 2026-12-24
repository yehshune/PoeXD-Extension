// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMainWorldSearchForm } from '@/entrypoints/main-world/main-world-search-form';
import { STAT_FILTER_RPC_CODECS } from '@/utils/stat-filter-rpc';

interface FakeFilter {
  id: string;
  value?: Record<string, unknown>;
}

/** 官方 mutation 會複製 payload，外掛的隱藏屬性必須自己補回 */
function createForm(filters: FakeFilter[] = []) {
  const stats = [{ type: 'and', filters }];
  const store = {
    state: { persistent: { stats } },
    _withCommit: (fn: () => void) => fn(),
    commit: vi.fn((mutation: string, payload: any) => {
      const target = stats[payload.group]!.filters;
      if (mutation === 'setStatFilter') target[payload.index] = { ...payload.value };
      if (mutation === 'removeStatFilter') target.splice(payload.index, 1);
    }),
  };
  const persist = vi.fn();
  const form = createMainWorldSearchForm({
    getStore: () => store as never,
    getRoot: () => null,
    persist,
    retag: vi.fn(),
    schedule: (task) => task(),
  });
  return { form, stats, persist };
}

const add = (statId: string, min?: string) =>
  ({ kind: 'add', statId, category: 'boots', modGroup: 'life', min }) as const;

afterEach(() => sessionStorage.clear());

describe('官方詞綴群組的即時讀寫', () => {
  it('新增後讀回分類、分組與數值；同一條可以重複加入', () => {
    const { form } = createForm([{ id: 'explicit.manual', value: { max: '5' } }]);
    form.applyStatFilterOps(0, [add('explicit.life', '100'), add('explicit.life')]);

    const filters = form.readStatGroup(0)!;
    expect(filters[0]).toMatchObject({ statId: 'explicit.manual', category: null, max: 5 });
    expect(filters.slice(1)).toEqual([
      expect.objectContaining({ category: 'boots', modGroup: 'life', min: 100, max: null }),
      expect.objectContaining({ category: 'boots', modGroup: 'life', min: null, max: null }),
    ]);
    expect(filters[1]!.bindingId).not.toBe(filters[2]!.bindingId);
  });

  it('改值時保留標記與選項，只動指定的那一條', () => {
    const { form, stats, persist } = createForm();
    form.applyStatFilterOps(0, [add('explicit.life', '100'), add('explicit.life', '50')]);
    const [first, second] = form.readStatGroup(0)!;
    stats[0]!.filters[1]!.value = { min: 50, max: 80, option: 3 };
    persist.mockClear();

    form.applyStatFilterOps(0, [{ kind: 'update', bindingId: second!.bindingId!, min: '120' }]);

    expect(form.readStatGroup(0)).toEqual([first, { ...second, min: 120, max: null }]);
    expect(stats[0]!.filters[1]!.value).toEqual({ min: 120, option: 3 });
    expect(persist).toHaveBeenCalledOnce();
  });

  it('移除指定的那一條；已不存在的條件略過；群組不存在時回傳 null', () => {
    const { form } = createForm();
    form.applyStatFilterOps(0, [add('explicit.life'), add('explicit.life')]);
    const [first, second] = form.readStatGroup(0)!;
    const remove = { kind: 'remove', bindingId: first!.bindingId! } as const;

    form.applyStatFilterOps(0, [remove, remove]);

    expect(form.readStatGroup(0)).toEqual([second]);
    expect(form.readStatGroup(3)).toBeNull();
  });

  it('群組識別跟著群組走，寫入條件或刪除別組都不會改變', () => {
    const { form, stats } = createForm();
    stats.push({ type: 'and', filters: [] });
    const [first, second] = form.readStatGroupIds();
    expect(first).not.toBe(second);
    form.applyStatFilterOps(1, [add('explicit.life')]);
    stats.splice(0, 1);
    expect(form.readStatGroupIds()).toEqual([second]);
  });
});

describe('stat-group RPC 驗證', () => {
  const { validateRequest, validateResponse } = STAT_FILTER_RPC_CODECS['stat-group.apply'];

  it('接受合法操作，拒絕缺少識別或型別不符的內容', () => {
    expect(validateRequest({ groupIndex: 0, ops: [add('explicit.life', '1')] }).ok).toBe(true);
    expect(validateRequest({ groupIndex: -1, ops: [] }).ok).toBe(false);
    expect(validateRequest({ groupIndex: 0, ops: [{ kind: 'remove' }] }).ok).toBe(false);
    expect(validateRequest({ groupIndex: 0, ops: [{ kind: 'other', min: '1' }] }).ok).toBe(false);
    expect(validateResponse({ filters: null, groupIds: ['a'] }).ok).toBe(true);
    expect(validateResponse({ filters: null }).ok).toBe(false);
    expect(validateResponse({ filters: [{ statId: 'a' }], groupIds: ['a'] }).ok).toBe(false);
  });
});
