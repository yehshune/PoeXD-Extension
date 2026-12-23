// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref } from 'vue';
import PobEntryPreviewPopover from '@/components/sidebar/pob-build/PobEntryPreviewPopover.vue';
import type { ShoppingRow } from '@/components/sidebar/pob-build/pob-build-view';
import PreviewStatRow from '@/components/sidebar/item-preview/PreviewStatRow.vue';
import type { OverlayCriteria } from '@/utils/criteria-overlay';
import { loadStatTierLookup, statTierLadder, tierTargetOfCriteria } from '@/utils/stat-tier-lookup';
import type { TierLadder } from '@/utils/similar-item-search';
import { flushPromises, pickRekaSelectItem, trackMountedApp } from './helpers/vue-test';

const readJson = vi.hoisted(() => async (path: string): Promise<unknown> => {
  const { readFile } = await import('node:fs/promises');
  return JSON.parse(await readFile(`public/${path.replace(/^\//, '')}`, 'utf8'));
});
vi.mock('@/utils/affix-lexicon', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/affix-lexicon')>()),
  loadModsTiersArtifact: (version: string) => readJson(`json/${version}/mods-tiers.json`),
}));
vi.mock('@/utils/extension-json-cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/extension-json-cache')>()),
  loadExtensionJson: readJson,
}));

const criteria = (patch: Partial<OverlayCriteria>): OverlayCriteria => ({
  statGroups: [],
  fields: [],
  sectionDisabled: {},
  ...patch,
});
const typeField = (field: string, option: string) => ({
  section: 'type_filters',
  field,
  value: { option },
});
const item = (name: string | null, type: string | null) => ({ name, type, disc: null, term: null });
/** 最大生命 */
const LIFE = 'explicit.stat_3299347043';

describe('搜尋條件的 T 階資料', () => {
  it('由類別或基底推出裝備；傳奇與只有詞綴的搜尋沒有階級', () => {
    expect(
      tierTargetOfCriteria(criteria({ fields: [typeField('category', 'armour.helmet')] })),
    ).toEqual({ category: 'armour.helmet' });
    expect(tierTargetOfCriteria(criteria({ item: item(null, 'Royal Burgonet') }))).toEqual({
      baseType: 'Royal Burgonet',
    });
    expect(tierTargetOfCriteria(criteria({ item: item('Headhunter', 'Heavy Belt') }))).toBe(
      undefined,
    );
    expect(
      tierTargetOfCriteria(
        criteria({
          fields: [typeField('category', 'armour.helmet'), typeField('rarity', 'unique')],
        }),
      ),
    ).toBeUndefined();
    expect(tierTargetOfCriteria(criteria({}))).toBeUndefined();
  });

  it.each(['poe1', 'poe2'] as const)('%s：頭盔的生命有遞減的階級表', async (version) => {
    const lookup = await loadStatTierLookup(version, { category: 'armour.helmet' });
    const ladder = statTierLadder(lookup, LIFE, 60, false)!;
    const floors = ladder.steps.map((step) => step.floor);
    expect(floors.length).toBeGreaterThan(3);
    expect(floors).toEqual([...floors].sort((left, right) => right - left));
    expect(ladder.sourceTier).toBeUndefined();
    expect(statTierLadder(lookup, LIFE, 60, true)?.sourceTier).toBeGreaterThan(0);
    expect(statTierLadder(lookup, LIFE.replace('explicit', 'fractured'), 60, false)).toEqual(
      ladder,
    );
    expect(statTierLadder(lookup, LIFE.replace('explicit', 'pseudo'), 60, false)).toBeUndefined();
  });

  it('只有基底名稱時以圖示認出類別，結果和指定類別相同', async () => {
    const byBase = await loadStatTierLookup('poe1', { baseType: 'Royal Burgonet' });
    const byCategory = await loadStatTierLookup('poe1', { category: 'armour.helmet' });
    expect(byBase).toBeDefined();
    expect(byBase).toBe(byCategory);
    expect(await loadStatTierLookup('poe1', { baseType: '不存在的基底' })).toBeUndefined();
  });
});

describe('詞綴列的 T 階選單', () => {
  async function mountRow(initial: { min?: number; max?: number }, ladder: TierLadder) {
    const bounds = ref(initial);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp({
      render: () =>
        h(PreviewStatRow, {
          lines: ['+# 最大生命'],
          bounds: bounds.value,
          ladder,
          onCommitBound: (bound: 'min' | 'max', value: number | null) => {
            bounds.value = { ...bounds.value, [bound]: value ?? undefined };
          },
        }),
    });
    app.mount(host);
    trackMountedApp(app, host);
    await nextTick();
    const trigger = host.querySelector<HTMLElement>('[data-similar-tier-select]')!;
    const label = trigger.textContent?.trim();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await pickRekaSelectItem('1', { matchText: 'T1' });
    await flushPromises();
    return { label, bounds: bounds.value };
  }

  it('顯示目前下限的階級，選一階就改下限，矛盾的上限一併清掉', async () => {
    const steps = [
      { tier: 1, lo: 80, hi: 89, floor: 80 },
      { tier: 2, lo: 70, hi: 79, floor: 70 },
    ];
    const { label, bounds } = await mountRow({ min: 72, max: 75 }, { steps });
    expect(label).toBe('T2');
    expect(bounds).toEqual({ min: 80 });
  });

  it('負數詞綴改的是上限', async () => {
    const steps = [{ tier: 1, lo: -20, hi: -15, floor: -15 }];
    const { bounds } = await mountRow({ max: -10 }, { steps });
    expect(bounds).toEqual({ max: -15 });
  });
});

describe('PoB 的搜尋條件面板', () => {
  it('標出裝備原值與原物品的階級，搜尋按鈕固定在底部；多行合計的詞綴不給階級', async () => {
    const life = { id: LIFE, defaultEnabled: true };
    const other = { id: 'explicit.stat_3372524247', defaultEnabled: true };
    const row: ShoppingRow = {
      key: 'k',
      kind: 'equipment',
      label: 'Royal Burgonet',
      englishName: 'Royal Burgonet',
      slot: 'Helmet',
      rarity: 'RARE',
      category: { id: 'armour.helmet' },
      mods: [
        { text: '+60 to maximum Life', kind: 'explicit', searched: true, stat: life },
        { text: '+20% to Fire Resistance', kind: 'explicit', searched: true, stat: other },
        { text: '+15% to Fire Resistance', kind: 'explicit', searched: true, stat: other },
      ],
      filters: [
        { id: life.id, key: life.id, value: 60, min: 48, enabled: true, customized: false },
        { id: other.id, key: other.id, value: 35, min: 28, enabled: true, customized: false },
      ],
      searchBase: { type: 'Royal Burgonet' },
      query: { type: 'Royal Burgonet' },
      done: false,
      pseudo: false,
      searchCustomized: false,
      searchOverride: false,
    };
    const anchor = document.createElement('div');
    const host = document.createElement('div');
    document.body.append(anchor, host);
    const app = createApp({
      render: () => h(PobEntryPreviewPopover, { open: true, reference: anchor, effectiveRow: row }),
    });
    app.mount(host);
    trackMountedApp(app, host);
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-similar-tier-select]')).toHaveLength(1),
    );
    await flushPromises();
    expect(
      [...document.querySelectorAll('[data-stat-source-value]')].map((el) => el.textContent),
    ).toEqual(['原 60', '原 35']);
    expect(document.querySelector('[data-similar-tier-select]')?.textContent).toMatch(/T\d/);
    const footer = document.querySelector('[data-test="preview-footer"]')!;
    expect(footer.querySelector('[data-test="preview-open-current"]')).not.toBeNull();
    expect(footer.nextElementSibling).toBeNull();
  });
});
