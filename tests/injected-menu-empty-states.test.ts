// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, ref, shallowRef, type App } from 'vue';
import { ConfigProvider } from 'reka-ui';
import StatGroupTemplateHost from '@/components/injected/StatGroupTemplateHost.vue';
import TierDropdownHost from '@/components/injected/TierDropdownHost.vue';
import {
  cleanStatGroupTemplateSlots,
  injectStatGroupTemplateSlots,
} from '@/entrypoints/content/logic/stat-group-template-slots';
import { clearTierSlots, syncTierSlots } from '@/utils/tier-slot-registry';
import { flushPromises } from './helpers/vue-test';

const manager = {
  version: 'poe2',
  templates: ref<unknown[]>([]),
  canUndo: ref(false),
  busy: ref(false),
  saveDialog: { open: shallowRef(false), parts: shallowRef([]), setOpen: vi.fn() },
};

vi.mock('@/entrypoints/content/logic/criteria-overlay-manager', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useCriteriaOverlayManager: () => manager,
}));

let app: App | undefined;

async function openMenu(): Promise<HTMLElement> {
  document.body.innerHTML = `
    <div class="search-advanced-pane brown"><div class="filter filter-padded">
      <span class="filter-body"><div class="multiselect filter-select filter-group-select">
        <input class="multiselect__input" placeholder="+ 新增屬性組合" />
      </div></span>
    </div></div><div id="root"></div><div id="portal"></div>`;
  injectStatGroupTemplateSlots();
  const portal = document.querySelector<HTMLElement>('#portal')!;
  app = createApp({
    render: () =>
      h(ConfigProvider, { teleportTo: portal, scrollBody: false }, () => h(StatGroupTemplateHost)),
  });
  app.mount('#root');
  await flushPromises();
  document.querySelector<HTMLButtonElement>('[data-test="stat-group-template-trigger"]')!.click();
  await flushPromises();
  return portal;
}

const has = (root: HTMLElement, name: string) =>
  root.querySelector(`[data-test="stat-group-template-${name}"]`) !== null;

afterEach(() => {
  app?.unmount();
  cleanStatGroupTemplateSlots();
  clearTierSlots();
  document.body.innerHTML = '';
  manager.templates.value = [];
  manager.canUndo.value = false;
});

describe('常用詞綴群組選單', () => {
  it('還沒存過群組時，不顯示無項目可點的提示與無法使用的復原', async () => {
    const menu = await openMenu();
    expect(menu.textContent).toContain('尚未儲存任何常用詞綴群組');
    expect(menu.textContent).not.toContain('點選加入目前搜尋');
    expect(has(menu, 'undo')).toBe(false);
    expect(has(menu, 'save-current')).toBe(true);
    // 管理頁提供匯入，沒存過群組也用得到
    expect(has(menu, 'manage')).toBe(true);
  });

  it('套用後把群組刪光，仍可復原上次套用', async () => {
    manager.canUndo.value = true;
    expect(has(await openMenu(), 'undo')).toBe(true);
  });

  it('有群組時顯示套用提示', async () => {
    manager.templates.value = [{ id: 'a', name: '生命抗性', statGroups: [] }];
    const menu = await openMenu();
    expect(menu.textContent).toContain('點選加入目前搜尋');
    expect(has(menu, 'menu-item')).toBe(true);
  });
});

describe('詞綴階級選單', () => {
  it('還沒選類別時，說明為什麼只有「選擇物品類別」一顆按鈕', async () => {
    document.body.innerHTML = '<span id="slot"></span><div id="root"></div><div id="portal"></div>';
    const portal = document.querySelector<HTMLElement>('#portal')!;
    const targetEl = document.querySelector<HTMLElement>('#slot')!;
    const item = { id: 'trigger_modal', type: 'trigger_modal', label: '選擇物品類別' } as const;
    const onSelect = vi.fn();
    syncTierSlots([{ key: 'slot', targetEl, items: [item], onSelect }]);
    app = createApp({
      render: () =>
        h(ConfigProvider, { teleportTo: portal, scrollBody: false }, () => h(TierDropdownHost)),
    });
    app.mount('#root');
    await flushPromises();
    targetEl.querySelector<HTMLButtonElement>('.poexd-tier-trigger')!.click();
    await flushPromises();

    expect(portal.textContent).toContain('先選物品類別，才能列出這條詞綴的階級');
    portal.querySelector<HTMLElement>('[data-slot="dropdown-menu-item"]')!.click();
    await flushPromises();
    expect(onSelect).toHaveBeenCalledWith(item);
  });
});
