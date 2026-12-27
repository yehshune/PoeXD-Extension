// @vitest-environment happy-dom
import { createApp, nextTick, shallowRef, type App } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OfficialSellerStrip from '@/components/result-board-overlay/OfficialSellerStrip.vue';
import {
  RESULT_BOARD_WORKSPACE_KEY,
  SELLER_PANEL_FRAME_KEY,
} from '@/components/result-board-overlay/overlay-context';
import {
  createResultBoardWorkspace,
  type ResultBoardWorkspace,
} from '@/components/result-board/workspace/workspace';
import { createFakeResultBoardWorkspaceHost } from '@/components/result-board/workspace/fake-host';
import type { SellerFinderState } from '@/entrypoints/content/logic/result-board-seller-finder';
import { setActiveDisplayLocalePreference } from '@/utils/i18n';
import { rawResult } from './helpers/result-board-fixtures';

const entry = (id: string, account: string, stashName: string) =>
  rawResult({ id, account, stash: { name: stashName, x: 0, y: 0 } });

const ENTRIES = [
  entry('a1', 'Alpha#1', 'One'),
  entry('a2', 'Alpha#1', 'One'),
  entry('a3', 'Alpha#1', 'Two'),
  entry('b1', 'Beta#2', 'Bulk'),
  entry('b2', 'Beta#2', 'Bulk'),
];

describe('seller panel', () => {
  let app: App | undefined;
  let workspace: ResultBoardWorkspace | undefined;
  let root: HTMLElement;

  async function mount(options: {
    mode?: 'side' | 'cover';
    selected?: string;
    /** 官方回報這位賣家的件數（來自「找大量賣家」） */
    reported?: { account: string; count: number };
    bulkPhase?: SellerFinderState['phase'];
  }) {
    const { mode = 'side', selected, reported, bulkPhase = 'idle' } = options;
    const host = createFakeResultBoardWorkspaceHost();
    workspace = createResultBoardWorkspace(host, { version: 'poe2' });
    host.ingest(ENTRIES);
    workspace.sellers.toggleFilter();
    if (selected) workspace.sellers.select(selected);
    host.setSellerFinder({
      phase: bulkPhase,
      done: 0,
      total: 0,
      remaining: 0,
      league: 'Standard',
      sellers: reported
        ? [{ ...reported, searchId: 's', resultIds: [], pricedCount: 0, prices: [] }]
        : [],
    });
    root = document.createElement('div');
    document.body.append(root);
    app = createApp(OfficialSellerStrip);
    app.provide(RESULT_BOARD_WORKSPACE_KEY, workspace);
    app.provide(SELLER_PANEL_FRAME_KEY, {
      portal: shallowRef(null),
      panelMode: shallowRef(mode),
      restoreOfficial: vi.fn(),
    });
    app.mount(root);
    await nextTick();
  }

  const q = (selector: string) => root.querySelector<HTMLElement>(selector);
  const click = async (selector: string) => {
    q(selector)!.click();
    await nextTick();
    await nextTick();
  };
  const text = (selector: string) => q(selector)?.textContent?.replace(/\s+/g, ' ').trim();

  beforeEach(() => setActiveDisplayLocalePreference('zh-TW'));
  afterEach(() => {
    app?.unmount();
    workspace?.dispose();
    document.body.innerHTML = '';
  });

  it('lists every stash tab with its count, so nothing looks missing', async () => {
    await mount({ selected: 'Alpha#1' });
    expect(text('[data-board-strip-stash-summary]')).toBe('2 個倉庫・3 件');
    expect(text('[data-board-stash-name="One"] [data-board-strip-pick-toggle]')).toBe(
      '「One」2 件',
    );
    expect(text('[data-board-stash-name="Two"] [data-board-strip-pick-toggle]')).toBe(
      '「Two」1 件',
    );
    expect(root.querySelectorAll('[data-board-strip-stash-travel]')).toHaveLength(2);
  });

  it('says so when the official site lists fewer items than the seller has', async () => {
    const reported = { account: 'Alpha#1', count: 54 };
    await mount({ selected: 'Alpha#1', reported });
    expect(text('[data-board-strip-stash-summary]')).toBe('2 個倉庫・已列出 3/54 件');
  });

  it('opens the stash tabs right under the seller that was picked', async () => {
    await mount({});
    await click('[data-board-strip-seller="Beta#2"]');
    const row = q('[data-board-strip-seller="Beta#2"]')!;
    expect(row.nextElementSibling?.hasAttribute('data-board-strip-selected-seller')).toBe(true);
    // 名單仍完整，可以直接換人
    expect(q('[data-board-strip-seller="Alpha#1"]')).not.toBeNull();
  });

  it('can be folded only when it covers the results', async () => {
    await mount({ mode: 'side' });
    expect(q('[data-board-strip-collapse]')).toBeNull();
    app!.unmount();
    workspace!.dispose();
    await mount({ mode: 'cover' });
    await click('[data-board-strip-collapse]');
    expect(q('[data-board-strip-sellers]')).toBeNull();
    await click('[data-board-strip-collapse]');
    expect(q('[data-board-strip-sellers]')).not.toBeNull();
  });

  it('switches between the ranking and the bulk seller results', async () => {
    await mount({ bulkPhase: 'done' });
    expect(text('[data-board-strip-summary]')).toBe('2 位賣家 · 共 5 件');
    await click('[data-board-bulk-find]');
    expect(text('[data-board-strip-summary]')).toBe('找大量賣家');
    expect(q('[data-board-strip-sellers]')).toBeNull();
    await click('[data-board-bulk-back]');
    expect(q('[data-board-strip-sellers]')).not.toBeNull();
  });
});
