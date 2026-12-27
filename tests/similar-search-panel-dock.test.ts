// @vitest-environment happy-dom
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mountSimilarSearchPanelHost,
  SIMILAR_PANEL_HOST_TAG,
  type SimilarPanelHost,
} from '@/entrypoints/content/logic/similar-search-panel-host';
import type { SimilarSearchSession } from '@/entrypoints/content/logic/similar-search-session';
import { INITIAL_STATE } from '@/entrypoints/content/logic/similar-search-session-state';
import {
  createSidebarOccupancy,
  type SidebarOccupancy,
  type SidebarOccupancyStore,
} from '@/utils/sidebar-occupancy';

const floating = (width: number): SidebarOccupancy => ({ side: 'left', width, mode: 'float' });

describe('從浮動側邊欄開啟的找相似面板', () => {
  let occupancy: SidebarOccupancyStore;
  let host: SimilarPanelHost;

  const panelLeft = async () => {
    await nextTick();
    const shadow = document.querySelector(SIMILAR_PANEL_HOST_TAG)?.shadowRoot;
    return shadow?.querySelector<HTMLElement>('[data-similar-panel]')?.parentElement?.style.left;
  };

  beforeEach(async () => {
    // 視窗要夠寬，面板位置才不會被夾回
    vi.stubGlobal('innerWidth', 1600);
    occupancy = createSidebarOccupancy();
    occupancy.publish(floating(380));
    const session = {
      getState: () => ({ ...INITIAL_STATE, open: true }),
      activeView: () => undefined,
      subscribe: () => () => {},
    } as unknown as SimilarSearchSession;
    host = mountSimilarSearchPanelHost({
      ctx: undefined,
      version: 'poe1',
      session,
      loadModTranslator: async () => undefined,
      occupancy,
    });
    host.syncAppearance({ sidebarPosition: 'left' });
    await nextTick();
  });

  afterEach(() => {
    host.dispose();
    vi.unstubAllGlobals();
  });

  it('側邊欄拉寬或縮窄時跟著移動；側邊欄收起後留在原位', async () => {
    host.setOpenedFromSidebar(true);
    expect(await panelLeft()).toBe('388px');

    occupancy.publish(floating(460));
    expect(await panelLeft()).toBe('468px');
    occupancy.publish(floating(340));
    expect(await panelLeft()).toBe('348px');

    occupancy.publish(null);
    expect(await panelLeft()).toBe('348px');
  });

  it('從結果列開啟時不讓開浮動側邊欄，調整寬度也不移動', async () => {
    host.setOpenedFromSidebar(false);
    const docked = await panelLeft();
    occupancy.publish(floating(460));
    expect(await panelLeft()).toBe(docked);
  });
});
