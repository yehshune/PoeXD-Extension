// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPinyinTableReceiver,
  installSmartSearchDropdownTakeover,
} from '@/entrypoints/main-world/smart-search-dropdown-takeover';
import {
  SMART_SEARCH_ENABLED_ATTRIBUTE,
  SMART_SEARCH_TAKEOVER_ATTRIBUTE,
} from '@/utils/smart-search-dom';

interface FakeOption {
  text: string;
}

const GROUPS = [
  { label: '偽屬性', entries: [{ text: '+# 最大生命' }] },
  {
    label: '隨機屬性',
    entries: [{ text: '最大能量護盾增加 #%，生命回復' }, { text: '+#% 火焰抗性' }],
  },
];

/** 官方 multiselect 的 filterOptions：沒有 `~` 時整串當一個子字串 */
function officialFilterOptions(
  this: unknown,
  options: FakeOption[],
  search: string,
  label: string,
  customLabel: (option: FakeOption, label: string) => string,
) {
  if (!search) return options;
  return options.filter((option) => customLabel(option, label).toLowerCase().includes(search));
}

function officialUnderline(text: string, search: string) {
  return `official:${text}:${search}`;
}

/**
 * 建立帶有一個官方詞綴下拉的假頁面：`#trade.__vue_app__` → 根元件 → 擁有者元件 → multiselect 元件。
 * multiselect 的 `ctx` 方法以 proxy 為 this 呼叫，與 Vue 正式版相同。
 */
function mountFakeTradePage({
  filterOptions = officialFilterOptions as unknown,
}: { filterOptions?: unknown } = {}) {
  document.body.innerHTML = `
    <div id="trade">
      <div class="owner">
        <div class="multiselect filter-select"><input class="multiselect__input"></div>
      </div>
    </div>`;
  const trade = document.getElementById('trade')!;
  const multiselectEl = trade.querySelector('.multiselect')!;
  const ownerCtx: Record<string, unknown> = { underline: officialUnderline };
  const owner = { ctx: ownerCtx, proxy: ownerCtx, vnode: { el: trade.querySelector('.owner') } };
  const ctx: Record<string, unknown> = filterOptions ? { filterOptions } : {};
  const proxy = { options: GROUPS, groupValues: 'entries', ctx };
  const multiselect = { ctx, proxy, parent: owner, vnode: { el: multiselectEl }, subTree: null };
  (owner as Record<string, unknown>).subTree = { component: multiselect };
  const root = { subTree: { children: [{ component: owner }] } };
  (trade as unknown as { __vue_app__: unknown }).__vue_app__ = {
    _container: { _vnode: { component: root } },
  };

  const input = multiselectEl.querySelector('input')!;
  const customLabel = (option: FakeOption, label: string) =>
    (option as unknown as Record<string, string>)[label];
  /** 模擬官方 filterAndFlat：每個分組各自呼叫一次 filterOptions */
  const filterGroups = (search: string) =>
    GROUPS.flatMap((group) =>
      (ctx.filterOptions as typeof officialFilterOptions)
        .call(proxy, group.entries, search, 'text', customLabel)
        .map((option) => option.text),
    );
  return { input, multiselectEl, ctx, ownerCtx, filterGroups };
}

const setEnabled = (enabled: boolean) => {
  if (enabled) document.documentElement.setAttribute(SMART_SEARCH_ENABLED_ATTRIBUTE, '');
  else document.documentElement.removeAttribute(SMART_SEARCH_ENABLED_ATTRIBUTE);
};

describe('Smart Search dropdown takeover', () => {
  let dispose: () => void;

  beforeEach(() => {
    setEnabled(true);
    dispose = installSmartSearchDropdownTakeover(document);
  });

  afterEach(() => {
    dispose();
    setEnabled(false);
    document.body.innerHTML = '';
  });

  it('takes over a focused official dropdown so reordered Chinese finds the stat', () => {
    const page = mountFakeTradePage();
    expect(page.filterGroups('生命最大')).toEqual([]);

    page.input.focus();

    expect(page.multiselectEl.hasAttribute(SMART_SEARCH_TAKEOVER_ATTRIBUTE)).toBe(true);
    expect(page.filterGroups('火抗')).toEqual(['+#% 火焰抗性']);
  });

  it('decides one Match Tier for the whole dropdown, not per group', () => {
    const page = mountFakeTradePage();
    page.input.focus();
    // 偽屬性組有連續命中，所以隨機屬性組不會混入逐字命中的選項
    expect(page.filterGroups('最大生命')).toEqual(['+# 最大生命']);
    expect(page.filterGroups('生命最大')).toEqual(['+# 最大生命', '最大能量護盾增加 #%，生命回復']);
  });

  it('hands matching back to the official filter while Smart Search is turned off', () => {
    const page = mountFakeTradePage();
    page.input.focus();
    setEnabled(false);
    expect(page.filterGroups('火抗')).toEqual([]);
    expect(page.filterGroups('火焰')).toEqual(['+#% 火焰抗性']);
  });

  it('leaves dropdowns without the official filterOptions alone', () => {
    const page = mountFakeTradePage({ filterOptions: null });
    page.input.focus();
    expect(page.multiselectEl.hasAttribute(SMART_SEARCH_TAKEOVER_ATTRIBUTE)).toBe(false);
    expect(page.ctx.filterOptions).toBeUndefined();
  });

  it('leaves a filterOptions with a different signature alone', () => {
    const changed = (options: FakeOption[]) => options;
    const page = mountFakeTradePage({ filterOptions: changed });
    page.input.focus();
    expect(page.multiselectEl.hasAttribute(SMART_SEARCH_TAKEOVER_ATTRIBUTE)).toBe(false);
    expect(page.ctx.filterOptions).toBe(changed);
  });

  it('does not take over while Smart Search is off', () => {
    setEnabled(false);
    const page = mountFakeTradePage();
    page.input.focus();
    expect(page.multiselectEl.hasAttribute(SMART_SEARCH_TAKEOVER_ATTRIBUTE)).toBe(false);
    expect(page.ctx.filterOptions).toBe(officialFilterOptions);
  });

  it('falls back to the official filter when Smart Search throws', () => {
    const page = mountFakeTradePage();
    page.input.focus();
    const brokenProxy = {
      groupValues: 'entries',
      get options(): unknown {
        throw new Error('boom');
      },
    };
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = (page.ctx.filterOptions as typeof officialFilterOptions).call(
      brokenProxy,
      GROUPS[1].entries,
      '火焰',
      'text',
      (option: FakeOption, label: string) => (option as unknown as Record<string, string>)[label],
    );
    expect(errorSpy).toHaveBeenCalled();
    expect(result).toEqual([{ text: '+#% 火焰抗性' }]);
    errorSpy.mockRestore();
  });

  it('restores the official methods and marker on dispose', () => {
    const page = mountFakeTradePage();
    page.input.focus();
    dispose();
    expect(page.ctx.filterOptions).toBe(officialFilterOptions);
    expect(page.multiselectEl.hasAttribute(SMART_SEARCH_TAKEOVER_ATTRIBUTE)).toBe(false);
    dispose = () => undefined;
  });

  describe('underline', () => {
    const underline = (page: ReturnType<typeof mountFakeTradePage>, text: string, search: string) =>
      (page.ownerCtx.underline as (text: string, search: string) => string)(text, search);

    it('marks the characters matched by the dropdown tier, HTML-escaped', () => {
      const page = mountFakeTradePage();
      page.input.focus();
      page.filterGroups('火抗');
      expect(underline(page, '+#% 火焰抗性', '火抗')).toBe(
        '+#% <strong>火</strong>焰<strong>抗</strong>性',
      );
      expect(underline(page, '<b>火</b> 抗', '火抗')).toBe(
        '&lt;b&gt;<strong>火</strong>&lt;/b&gt; <strong>抗</strong>',
      );
    });

    it('uses the official underline while Smart Search is off, and again after dispose', () => {
      const page = mountFakeTradePage();
      page.input.focus();
      setEnabled(false);
      expect(underline(page, '+#% 火焰抗性', '火抗')).toBe('official:+#% 火焰抗性:火抗');
      setEnabled(true);
      dispose();
      dispose = () => undefined;
      expect(page.ownerCtx.underline).toBe(officialUnderline);
    });
  });
});

describe('Smart Search dropdown takeover with the pinyin table (Match Tier 4)', () => {
  const TABLE_JSON = JSON.stringify({
    schemaVersion: 1,
    readings: { 最: ['zui'], 大: ['da', 'dai'], 生: ['sheng'], 命: ['ming'] },
  });
  let dispose: () => void;
  let receiver: ReturnType<typeof createPinyinTableReceiver>;

  beforeEach(() => {
    setEnabled(true);
    receiver = createPinyinTableReceiver();
    dispose = installSmartSearchDropdownTakeover(document, { getPhonetic: receiver.current });
  });

  afterEach(() => {
    dispose();
    setEnabled(false);
    document.body.innerHTML = '';
  });

  it('skips pinyin until the table arrives, then uses it on the next keystroke', () => {
    const page = mountFakeTradePage();
    page.input.focus();
    expect(page.filterGroups('zdsm')).toEqual([]);

    receiver.receive(TABLE_JSON);

    expect(page.filterGroups('zdsm')).toEqual(['+# 最大生命']);
    expect(page.filterGroups('yjo284g/au/')).toEqual(['+# 最大生命']);
  });

  it('marks the characters matched by pinyin', () => {
    receiver.receive(TABLE_JSON);
    const page = mountFakeTradePage();
    page.input.focus();
    page.filterGroups('zdsm');
    const underline = page.ownerCtx.underline as (text: string, search: string) => string;
    expect(underline('+# 最大生命', 'zdsm')).toBe('+# <strong>最大生命</strong>');
  });

  it('keeps Tiers 1–3 working when the table is malformed', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    receiver.receive('{"schemaVersion":99}');
    const page = mountFakeTradePage();
    page.input.focus();
    expect(page.filterGroups('zdsm')).toEqual([]);
    expect(page.filterGroups('火抗')).toEqual(['+#% 火焰抗性']);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
