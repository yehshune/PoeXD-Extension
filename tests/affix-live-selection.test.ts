// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick, shallowRef, type App } from 'vue';
import { ConfigProvider } from 'reka-ui';
import FilterPane from '@/components/sidebar/FilterPane.vue';
import { listenPoeEvent } from '@/utils/event-contracts';
import type { StatGroupFilterEntry } from '@/utils/stat-filter-rpc';
import { installFakeStatGroups, statEntry } from './helpers/fake-stat-groups';
import { mockModsData } from './helpers/mock-mods-data';
import { useOfficialCategory } from './helpers/official-category';

const LIFE = 'explicit.stat_life';
const LIFE_KEY = '+# to maximum life';

const rawMod = (overrides: Record<string, unknown>) => ({
  key: '+# to maximum life',
  displayKey: '最大生命',
  displayTemplate: '最大生命',
  values: [['10', '19']],
  level: '1',
  generation_type: '1',
  affinities: ['normal'],
  types: ['body-armour'],
  ...overrides,
});

const lifeTiers = [
  rawMod({ id: LIFE, ids: [LIFE] }),
  rawMod({ id: LIFE, ids: [LIFE], level: '20', values: [['20', '29']] }),
];
const fireRes = rawMod({
  id: 'explicit.stat_fire',
  ids: ['explicit.stat_fire'],
  key: '+#% to fire resistance',
  displayKey: '火焰抗性',
  displayTemplate: '火焰抗性',
  generation_type: '2',
});

useOfficialCategory('body-armour');

describe('詞綴選擇器：勾選與官方條件即時同步', () => {
  let host: HTMLElement;
  let officialForm: HTMLElement;
  let app: App;
  let official: ReturnType<typeof installFakeStatGroups>;
  const targetGroupIndex = shallowRef(0);
  const targetChanges: Array<number | null> = [];
  const cleanups: Array<() => void> = [];

  const mount = async (
    mods: Record<string, unknown[]>,
    initial?: StatGroupFilterEntry[][],
    fakeOptions?: Parameters<typeof installFakeStatGroups>[1],
  ) => {
    official = installFakeStatGroups(initial, fakeOptions);
    mockModsData(mods);
    officialForm = document.createElement('div');
    officialForm.className = 'search-advanced-items';
    host = document.createElement('div');
    document.body.append(officialForm, host);
    app = createApp(() =>
      h(ConfigProvider, { scrollBody: false }, () =>
        h(FilterPane, {
          isOpen: true,
          targetGroupIndex: targetGroupIndex.value,
          onTargetGroupChanged: (index: number | null) => {
            targetChanges.push(index);
            if (index !== null) targetGroupIndex.value = index;
          },
        }),
      ),
    );
    app.mount(host);
    await expect.poll(() => host.querySelector('.mod-item-container')).toBeTruthy();
  };

  const collect = <T>(
    name: 'poexd-toast' | 'poexd-add-stat-filter' | 'poexd-close-affix-modal',
  ) => {
    const received: T[] = [];
    cleanups.push(listenPoeEvent(name, (detail) => received.push(detail as T)));
    return received;
  };

  const rows = () => [...host.querySelectorAll<HTMLElement>('.mod-item-container')];
  const row = (name: string) =>
    rows().find((el) => el.querySelector('.mod-name')?.textContent?.trim() === name)!;
  const checkbox = (el: HTMLElement) => el.querySelector<HTMLElement>('[role="checkbox"]')!;
  const stateOf = (name: string) => checkbox(row(name)).dataset.state;
  const click = (el: HTMLElement, selector: string) =>
    el.querySelector<HTMLElement>(selector)!.click();
  const mins = () => official.group().map((entry) => entry.min);

  beforeEach(() => {
    targetGroupIndex.value = 0;
    targetChanges.length = 0;
  });

  afterEach(() => {
    cleanups.splice(0).forEach((stop) => stop());
    app.unmount();
    official.stop();
    host.remove();
    officialForm.remove();
  });

  it('勾選立即加入且不限數值，取消勾選就移除，過程中不關閉面板', async () => {
    await mount({ [LIFE_KEY]: lifeTiers });
    const closed = collect('poexd-close-affix-modal');

    checkbox(row('最大生命')).click();
    await expect.poll(() => stateOf('最大生命')).toBe('checked');
    expect(official.group()).toEqual([
      expect.objectContaining({
        statId: LIFE,
        category: 'body-armour',
        modGroup: '最大生命',
        min: null,
      }),
    ]);

    checkbox(row('最大生命')).click();
    await expect.poll(() => stateOf('最大生命')).toBe('unchecked');
    expect(official.group()).toEqual([]);
    expect(closed).toEqual([]);
  });

  it('點階級加入、點另一階改值、再點同一階移除', async () => {
    await mount({ [LIFE_KEY]: lifeTiers });
    click(row('最大生命'), '[data-mod-action="toggle-expand"]');
    await nextTick();
    const [best, lowest] = [...row('最大生命').querySelectorAll<HTMLElement>('.tier-row')];

    best!.click();
    await expect.poll(mins).toEqual([20]);
    lowest!.click();
    await expect.poll(mins).toEqual([10]);
    lowest!.click();
    await expect.poll(mins).toEqual([]);
  });

  it('連點依序處理，不會重複加入', async () => {
    await mount({ [LIFE_KEY]: lifeTiers });
    const box = checkbox(row('最大生命'));
    box.click();
    box.click();
    box.click();
    await expect.poll(() => stateOf('最大生命')).toBe('checked');
    expect(official.group()).toHaveLength(1);
  });

  it('可以再加一條；之後的階級只改最後加的那一條', async () => {
    await mount({ [LIFE_KEY]: lifeTiers });
    click(row('最大生命'), '[data-mod-action="toggle-expand"]');
    await nextTick();
    const tiers = [...row('最大生命').querySelectorAll<HTMLElement>('.tier-row')];
    tiers[1]!.click();
    await expect.poll(mins).toEqual([10]);

    click(row('最大生命'), '[data-mod-action="add-again"]');
    await expect.poll(mins).toEqual([10, null]);
    await expect
      .poll(() => row('最大生命').querySelector('[data-existing-note]')?.textContent)
      .toBe('已有 2 條');
    tiers[0]!.click();
    await expect.poll(mins).toEqual([10, 20]);
  });

  it('使用者在官方表單刪除條件後，勾選跟著取消', async () => {
    await mount({ [LIFE_KEY]: lifeTiers }, [[statEntry(LIFE, { modGroup: '最大生命' })]]);
    await expect.poll(() => stateOf('最大生命')).toBe('checked');

    official.replace([[]]);
    officialForm.append(document.createElement('span'));
    await expect.poll(() => stateOf('最大生命')).toBe('unchecked');
  });

  it('其他類別加入的同詞綴只標示「另有」，不算已加入也不會被改到', async () => {
    const boots = statEntry(LIFE, { category: 'boots', modGroup: '最大生命', min: 5 });
    await mount({ [LIFE_KEY]: lifeTiers }, [[boots]]);
    await expect
      .poll(() => row('最大生命').querySelector('[data-existing-note]')?.textContent)
      .toBe('另有 1 條');
    expect(stateOf('最大生命')).toBe('unchecked');

    checkbox(row('最大生命')).click();
    await expect.poll(() => official.group()).toHaveLength(2);
    checkbox(row('最大生命')).click();
    await expect.poll(() => official.group()).toEqual([boots]);
  });

  it('換目標群組後改看那一組的條件，並寫入那一組', async () => {
    await mount({ [LIFE_KEY]: lifeTiers }, [[statEntry(LIFE, { modGroup: '最大生命' })], []]);
    await expect.poll(() => stateOf('最大生命')).toBe('checked');

    targetGroupIndex.value = 1;
    await expect.poll(() => stateOf('最大生命')).toBe('unchecked');
    checkbox(row('最大生命')).click();
    await expect.poll(() => official.group(1)).toHaveLength(1);
    expect(official.group(0)).toHaveLength(1);
  });

  it('刪除前面的官方群組後，仍寫入原本那一組', async () => {
    targetGroupIndex.value = 1;
    const boots = statEntry(LIFE, { category: 'boots', modGroup: '最大生命' });
    await mount({ [LIFE_KEY]: lifeTiers }, [[], [boots], []]);
    await expect.poll(() => row('最大生命').querySelector('[data-existing-note]')).toBeTruthy();

    // 官方畫面還沒更新完就點，也不能寫到別組
    official.removeGroup(0);
    checkbox(row('最大生命')).click();
    await expect.poll(() => official.group(0)).toHaveLength(2);
    expect(official.group(1)).toEqual([]);
    expect(targetGroupIndex.value).toBe(0);
    await expect.poll(() => stateOf('最大生命')).toBe('checked');
  });

  it.each([
    ['後面沒有別組', 1, [[], []]],
    ['後面還有別組', 0, [[], []]],
  ])('目標群組被刪除時要求關閉面板，不改寫別組（%s）', async (_name, target, groups) => {
    targetGroupIndex.value = target;
    await mount({ [LIFE_KEY]: lifeTiers }, groups as StatGroupFilterEntry[][]);
    checkbox(row('最大生命')).click();
    await expect.poll(() => stateOf('最大生命')).toBe('checked');

    official.removeGroup(target);
    officialForm.append(document.createElement('span'));
    await expect.poll(() => targetChanges).toEqual([null]);
    expect(official.group(0)).toEqual([]);
  });

  it.each([
    ['沒有數值', [[], []]],
    ['下限相同', [[['10', '19']], [['10', '19']]]],
  ])('%s的階級點了就標示那一階，再點一次移除', async (_name, values) => {
    await mount({
      [LIFE_KEY]: values.map((value, index) =>
        rawMod({ id: LIFE, ids: [LIFE], level: String(index * 10 + 1), values: value }),
      ),
    });
    click(row('最大生命'), '[data-mod-action="toggle-expand"]');
    await nextTick();
    const [best, lowest] = [...row('最大生命').querySelectorAll<HTMLElement>('.tier-row')];
    const thresholds = () => [best, lowest].map((el) => el!.dataset.tierThreshold === 'true');

    lowest!.click();
    await expect.poll(thresholds).toEqual([false, true]);
    best!.click();
    await expect.poll(thresholds).toEqual([true, false]);
    expect(official.group()).toHaveLength(1);
    best!.click();
    await expect.poll(() => official.group()).toEqual([]);
  });

  it('群組裡有寫入後才補上識別的條件時，點的階級仍記在新加的那一條', async () => {
    const untagged = statEntry('explicit.stat_other', { bindingId: null, category: null });
    await mount(
      {
        [LIFE_KEY]: [
          rawMod({ id: LIFE, ids: [LIFE], level: '1', values: [['10', '19']] }),
          rawMod({ id: LIFE, ids: [LIFE], level: '11', values: [['10', '19']] }),
        ],
      },
      [[untagged]],
      { tagOnApply: true },
    );
    click(row('最大生命'), '[data-mod-action="toggle-expand"]');
    await nextTick();
    const [best, lowest] = [...row('最大生命').querySelectorAll<HTMLElement>('.tier-row')];
    const thresholds = () => [best, lowest].map((el) => el!.dataset.tierThreshold === 'true');

    lowest!.click();
    await expect.poll(() => official.group()).toHaveLength(2);
    await expect.poll(thresholds).toEqual([false, true]);
  });

  it('點選後馬上換目標群組，作廢的點選不顯示錯誤也不寫入', async () => {
    await mount({ [LIFE_KEY]: lifeTiers }, [[], []]);
    const toasts = collect<{ tone: string }>('poexd-toast');

    checkbox(row('最大生命')).click();
    targetGroupIndex.value = 1;
    await expect.poll(() => stateOf('最大生命')).toBe('unchecked');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(toasts).toEqual([]);
    expect(official.group(0)).toEqual([]);
    expect(official.group(1)).toEqual([]);
  });

  it('搜尋後可一次加入全部符合的詞綴，再按一次全部移除', async () => {
    await mount({ [LIFE_KEY]: lifeTiers, '+#% to fire resistance': [fireRes] });
    const toggleAll = () =>
      host.querySelector<HTMLElement>('[data-filter-action="toggle-all-filtered"]');
    expect(toggleAll()).toBeNull();

    const search = host.querySelector<HTMLInputElement>('.item-search input')!;
    search.value = '生命';
    search.dispatchEvent(new Event('input'));
    await expect.poll(() => rows().length).toBe(1);

    const addLabel = toggleAll()!.textContent;
    toggleAll()!.click();
    await expect.poll(() => official.group().map((entry) => entry.statId)).toEqual([LIFE]);
    await expect.poll(() => toggleAll()!.textContent).not.toBe(addLabel);
    // 同一條加了多次時，全部移除不留下任何一條
    click(row('最大生命'), '[data-mod-action="toggle-expand"]');
    await nextTick();
    click(row('最大生命'), '[data-mod-action="add-again"]');
    await expect.poll(() => official.group()).toHaveLength(2);
    toggleAll()!.click();
    await expect.poll(() => official.group()).toEqual([]);
  });

  it('官方群組已不存在時顯示錯誤，不假裝已加入', async () => {
    await mount({ [LIFE_KEY]: lifeTiers }, []);
    const toasts = collect<{ tone: string }>('poexd-toast');
    checkbox(row('最大生命')).click();
    await expect.poll(() => toasts).toEqual([expect.objectContaining({ tone: 'error' })]);
    expect(stateOf('最大生命')).toBe('unchecked');
  });

  it('複合詞綴的每一筆條件都帶完整分組', async () => {
    await mount({
      '#% increased energy shield|||||+# to maximum life': [
        rawMod({
          key: '#% increased energy shield|||||+# to maximum life',
          displayKey: '增加能量護盾|||||最大生命',
          displayTemplate: '增加能量護盾|||||最大生命',
          values: [
            ['39', '42'],
            ['18', '24'],
          ],
          ids: ['explicit.stat_es', LIFE],
        }),
      ],
    });
    checkbox(rows()[0]!).click();
    await expect
      .poll(() => official.group().map(({ statId, modGroup }) => [statId, modGroup]))
      .toEqual([
        ['explicit.stat_es', '增加能量護盾|||||最大生命'],
        [LIFE, '增加能量護盾|||||最大生命'],
      ]);
  });

  it('同詞綴分屬多個大類時，分組帶上所屬大類；精髓併入一般', async () => {
    const dexterity = (affinities: string[], level: string) =>
      rawMod({
        id: 'explicit.stat_dex',
        ids: ['explicit.stat_dex'],
        key: '#% increased dexterity',
        displayKey: '增加敏捷',
        displayTemplate: '增加敏捷',
        affinities,
        level,
      });
    await mount({
      '#% increased dexterity': [
        dexterity(['elder'], '68'),
        dexterity(['essence', 'normal'], '75'),
      ],
    });
    const groups = new Set<string | null>();
    for (const el of rows()) {
      checkbox(el).click();
      await expect.poll(() => official.group()).toHaveLength(1);
      groups.add(official.group()[0]!.modGroup);
      await expect.poll(() => checkbox(el).dataset.state).toBe('checked');
      checkbox(el).click();
      await expect.poll(() => official.group()).toHaveLength(0);
      await expect.poll(() => checkbox(el).dataset.state).toBe('unchecked');
    }
    expect([...groups].sort()).toEqual(['elder::增加敏捷', 'normal::增加敏捷']);
  });

  it('沒有官方 ID 的詞綴或階級改填官方搜尋框並關閉面板，不帶數值', async () => {
    await mount({
      '+#% compound unsupported stat': [
        rawMod({
          key: '+#% compound unsupported stat|||||+#% secondary line',
          displayKey: '無官方ID詞綴',
          displayTemplate: '無官方ID詞綴',
        }),
      ],
    });
    const filled = collect<Record<string, unknown>>('poexd-add-stat-filter');
    const toasts = collect<{ message: string }>('poexd-toast');
    const closed = collect('poexd-close-affix-modal');

    click(rows()[0]!, '[data-mod-action="fill-search"]');
    await expect.poll(() => filled).toHaveLength(1);
    expect(filled[0]).toMatchObject({
      statId: null,
      fallbackQuery: 'compound unsupported stat',
    });
    expect(toasts[0]!.message).toContain('無官方ID');
    expect(closed).toHaveLength(1);

    click(rows()[0]!, '[data-mod-action="toggle-expand"]');
    await nextTick();
    click(rows()[0]!, '[data-mod-action="fill-search-tier"]');
    await expect.poll(() => filled).toHaveLength(2);
    expect(filled[1]!.statId).toBeNull();
    expect(filled[1]).not.toHaveProperty('min');
    expect(official.group()).toEqual([]);
  });
});
