// @vitest-environment happy-dom
import { describe, expect, it, afterEach, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick } from 'vue';
import { provideStubFilterAffixListContext } from './helpers/context-stubs';
import ModItem from '@/components/sidebar/ModItem.vue';
import { buildAffixRows, planAdd } from '@/components/sidebar/affix-row-selection';
import { useSearchBoxFallback } from '@/components/sidebar/composables/useSearchBoxFallback';
import { listenPoeEvent } from '@/utils/event-contracts';
import type { ModGroup } from '@/components/sidebar/types';

const partialBondedMod: ModGroup = {
  id: 'adds # to # physical damage to attacks|||||adds # to # lightning damage to attacks_0_bonded',
  officialId: undefined,
  ids: ['rune.stat_3738367433', ''],
  key: 'adds # to # physical damage to attacks|||||adds # to # lightning damage to attacks',
  displayKey: '攻擊附加6至10物理傷害|||||攻擊附加1至16閃電傷害',
  displayTemplate: '攻擊附加#至#物理傷害|||||攻擊附加#至#閃電傷害',
  details: 'Lv.1',
  generation_type: '0',
  affinities: ['bonded'],
  tiers: [
    {
      level: '1',
      id: undefined,
      ids: ['rune.stat_3738367433', ''],
      key: 'Adds 6 to 10 Physical Damage to Attacks|||||Adds 1 to 16 Lightning damage to Attacks',
      displayKey: '攻擊附加6至10物理傷害|||||攻擊附加1至16閃電傷害',
      displayTemplate: '攻擊附加#至#物理傷害|||||攻擊附加#至#閃電傷害',
      values: [
        ['8', '8'],
        ['8.5', '8.5'],
      ],
      lineRolls: [
        [['6'], ['10']],
        [['1'], ['16']],
      ],
      types: ['bow'],
      generation_type: '0',
      affinities: ['bonded'],
    },
  ],
};

describe('Partial compound mod official IDs', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('ModItem 只在複合詞無官方 ID 的子行顯示「無官方ID」標籤，且允許勾選', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(
      defineComponent({
        setup() {
          provideStubFilterAffixListContext();
          return () => h(ModItem, { mod: partialBondedMod, affinity: 'bonded' });
        },
      }),
    );
    app.mount(host);
    await nextTick();

    const container = host.querySelector('.mod-item-container') as HTMLElement;
    expect(container.dataset.modOfficialId).toBe('rune.stat_3738367433');

    const checkbox = host.querySelector('[role="checkbox"]') as HTMLButtonElement;
    expect(checkbox.disabled).toBe(false);

    const sub0 = host.querySelector('[data-subline-index="0"]') as HTMLElement;
    const sub1 = host.querySelector('[data-subline-index="1"]') as HTMLElement;
    expect(sub0.dataset.sublineHasId).toBe('true');
    expect(sub0.querySelector('[data-badge="no-official-id"]')).toBeNull();
    expect(sub1.dataset.sublineHasId).toBe('false');
    expect(sub1.querySelector('[data-badge="no-official-id"]')).not.toBeNull();

    // 不應額外顯示整行無 ID 標籤
    expect(host.querySelectorAll('[data-badge="no-official-id"]').length).toBe(1);

    app.unmount();
  });

  it('ModItem 在第 1 行無 ID、第 2 行有 ID 時仍正確取用有效 ID 並標示第 1 行', async () => {
    const reverseMod: ModGroup = {
      ...partialBondedMod,
      id: 'reverse_partial_bonded',
      ids: ['', 'rune.stat_3738367433'],
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = createApp(
      defineComponent({
        setup() {
          provideStubFilterAffixListContext();
          return () => h(ModItem, { mod: reverseMod, affinity: 'bonded' });
        },
      }),
    );
    app.mount(host);
    await nextTick();

    const container = host.querySelector('.mod-item-container') as HTMLElement;
    expect(container.dataset.modOfficialId).toBe('rune.stat_3738367433');

    const sub0 = host.querySelector('[data-subline-index="0"]') as HTMLElement;
    const sub1 = host.querySelector('[data-subline-index="1"]') as HTMLElement;
    expect(sub0.querySelector('[data-badge="no-official-id"]')).not.toBeNull();
    expect(sub1.querySelector('[data-badge="no-official-id"]')).toBeNull();

    app.unmount();
  });

  it('勾選只加入有 ID 的子行，指定階級時帶該行的下限', () => {
    const [row] = buildAffixRows([partialBondedMod]);
    expect(planAdd(row!, 'bow', partialBondedMod.tiers[0])).toEqual([
      expect.objectContaining({ kind: 'add', statId: 'rune.stat_3738367433', min: '8' }),
    ]);
  });

  it('填入搜尋只處理沒有 ID 的子行', async () => {
    const events: Array<{ statId: string | null; fallbackQuery?: string }> = [];
    const off = listenPoeEvent('poexd-add-stat-filter', (detail) => events.push(detail));
    const { fillSearchBox } = useSearchBoxFallback({
      version: 'poe2',
      targetGroupIndex: 0,
      selectedType: 'bow',
    });

    fillSearchBox(partialBondedMod);
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0].statId).toBeNull();
    expect(events[0].fallbackQuery).toContain('lightning damage');
    off();
  });
});
