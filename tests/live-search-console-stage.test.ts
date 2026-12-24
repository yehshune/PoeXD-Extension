// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LiveSearchPrimaryPane from '@/components/sidebar/LiveSearchPrimaryPane.vue';
import { createLiveSearchHitTracker } from '@/entrypoints/content/logic/live-search-hit-tracker';
import type {
  LiveSearchSourceController,
  LiveSearchSourceItem,
  LiveSearchSourceSnapshot,
} from '@/entrypoints/content/logic/live-search-sources';
import { resetI18nStateForTests } from '@/utils/i18n';
import type {
  LiveSearchPrimaryController,
  LiveSearchPrimaryViewSnapshot,
} from '@/utils/live-search-contract';
import { flushPromises, mountVue, trackCleanup } from './helpers/vue-test';

type Status = LiveSearchSourceItem['status'];

function makeItem(id: string, status: Status, groupId: string): LiveSearchSourceItem {
  return {
    id,
    name: `搜尋 ${id}`,
    url: `https://www.pathofexile.com/trade/search/Standard/${id}`,
    kind: 'custom',
    groupId,
    groupName: groupId,
    compatibility: 'compatible',
    status,
    removable: true,
    canonicalKey: `key-${id}`,
    canonicalIdentity: null,
    pending: false,
  };
}

/** 可從測試推送新快照的假控制器 */
function createSource<T>(initial: T) {
  let current = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    read: () => current,
    subscribe: (listener: (value: T) => void) => {
      listeners.add(listener);
      listener(current);
      return () => listeners.delete(listener);
    },
    push: (value: T) => {
      current = value;
      listeners.forEach((listener) => listener(value));
    },
  };
}

function sourceSnapshot(
  session: LiveSearchSourceItem[],
  previous: LiveSearchSourceItem[] = [],
  overrides: Partial<LiveSearchSourceSnapshot> = {},
): LiveSearchSourceSnapshot {
  const group = (id: string, name: string, order: number, items: LiveSearchSourceItem[]) =>
    items.length > 0 ? [{ id, name, kind: 'custom' as const, order, depth: 0, items }] : [];
  return {
    selectedLeague: 'Standard',
    availableLeagues: ['Standard'],
    isSwitchingLeague: false,
    loading: false,
    leagueResolved: true,
    groups: [
      ...group('session_connections', '本次連線', 0, session),
      ...group('previous_connections', '上次連線', 1, previous),
    ],
    ...overrides,
  };
}

function runtimeSnapshot(
  activeIds: string[],
  displayedResultCount = 0,
  status = 'active',
): LiveSearchPrimaryViewSnapshot {
  return {
    subscriptions: activeIds.map((id, index) => ({
      id,
      canonicalKey: `key-${id}`,
      status,
      createdAt: new Date(2026, 11, 24, 19, 4 + index).getTime(),
    })),
    displayedResultCount,
  } as unknown as LiveSearchPrimaryViewSnapshot;
}

async function mountPane(sources: LiveSearchSourceSnapshot, runtime = runtimeSnapshot([])) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  trackCleanup(() => target.remove());

  const source = createSource(sources);
  const live = createSource(runtime);
  const enableMany = vi.fn(async () => ({}));
  const retry = vi.fn(() => ({ success: true }));
  const stop = vi.fn();
  const hitTracker = createLiveSearchHitTracker();
  const onOpenAddConnection = vi.fn();
  const { container } = mountVue(LiveSearchPrimaryPane, {
    props: {
      controller: live as unknown as LiveSearchPrimaryController,
      sourceController: {
        ...source,
        enableMany,
        retry,
        stop,
        stopMany: vi.fn(),
      } as unknown as LiveSearchSourceController,
      hitTracker,
      stageTarget: target,
      onOpenAddConnection,
    },
  });
  await flushPromises();
  const text = (root: ParentNode, name: string) =>
    root.querySelector(`[data-test="${name}"]`)?.textContent?.trim();
  return {
    container,
    source,
    live,
    enableMany,
    retry,
    stop,
    hitTracker,
    onOpenAddConnection,
    stage: () => target.querySelector<HTMLElement>('[data-test="console-stage"]'),
    stageText: (name: string) => text(target, name),
    paneText: (name: string) => text(container, name),
    click: async (root: ParentNode, name: string) => {
      root.querySelector<HTMLButtonElement>(`[data-test="${name}"]`)!.click();
      await flushPromises();
    },
    target,
  };
}

const SESSION = 'session_connections';
const PREVIOUS = 'previous_connections';

describe('線上搜尋主控台：待命、監聽中、有命中', () => {
  beforeEach(() => resetI18nStateForTests('zh-TW'));

  it('待命：列出上次連線，並可一鍵恢復', async () => {
    const pane = await mountPane(
      sourceSnapshot([], [makeItem('a', 'idle', PREVIOUS), makeItem('b', 'idle', PREVIOUS)]),
    );
    expect(pane.paneText('summary-count')).toBe('尚未監聽');
    expect(pane.stage()?.dataset.mode).toBe('previous');
    expect(pane.stageText('console-stage-title')).toBe('尚未監聽任何搜尋');
    expect(pane.stageText('console-stage-hint')).toContain('2 條搜尋');
    expect(pane.target.querySelectorAll('[data-test="console-stage-row"]')).toHaveLength(2);
    expect(pane.stageText('btn-stage-resume')).toBe('恢復上次連線');

    await pane.click(pane.target, 'btn-stage-resume');
    expect(pane.enableMany).toHaveBeenCalledWith(['a', 'b']);
  });

  it('待命：本次連線全部停止時改列本次連線', async () => {
    const pane = await mountPane(
      sourceSnapshot([makeItem('a', 'idle', SESSION)], [makeItem('b', 'idle', PREVIOUS)]),
    );
    expect(pane.stage()?.dataset.mode).toBe('paused');
    expect(pane.stageText('btn-stage-resume')).toBe('全部啟用');
    await pane.click(pane.target, 'btn-stage-resume');
    expect(pane.enableMany).toHaveBeenCalledWith(['a']);
  });

  it('沒有任何連線時只提供新增，且會開啟新增對話框', async () => {
    const pane = await mountPane(sourceSnapshot([]));
    expect(pane.stage()?.dataset.mode).toBe('empty');
    expect(pane.target.querySelector('[data-test="btn-stage-resume"]')).toBeNull();
    await pane.click(pane.target, 'btn-stage-add');
    expect(pane.onOpenAddConnection).toHaveBeenCalledTimes(1);
  });

  it('來源仍在載入時不顯示右側畫面，避免閃過「尚未監聽」', async () => {
    const pane = await mountPane(sourceSnapshot([], [], { loading: true }));
    expect(pane.stage()).toBeNull();
    pane.source.push(sourceSnapshot([]));
    await flushPromises();
    expect(pane.stage()).not.toBeNull();
  });

  it('來源載入失敗時不顯示右側畫面，但仍可新增連線', async () => {
    const pane = await mountPane(sourceSnapshot([], [], { error: '讀取失敗' }));
    expect(pane.stage()).toBeNull();
    expect(pane.paneText('connections-source-error')).toContain('讀取失敗');
    await pane.click(pane.container, 'btn-add-connection');
    expect(pane.onOpenAddConnection).toHaveBeenCalledTimes(1);
  });

  it('因錯誤停止：說明原因，重試只針對異常的搜尋', async () => {
    const failed = (id: string, errorMessage: string) => ({
      ...makeItem(id, 'error', SESSION),
      errorMessage,
    });
    const pane = await mountPane(
      sourceSnapshot([failed('a', '帳號被限速'), makeItem('b', 'idle', SESSION)]),
    );
    expect(pane.stage()?.dataset.mode).toBe('error');
    expect(pane.stageText('console-stage-title')).toBe('監聽已中斷');
    expect(pane.stageText('console-stage-hint')).toBe('帳號被限速');
    await pane.click(pane.target, 'btn-stage-retry');
    expect(pane.retry.mock.calls).toEqual([['a']]);

    pane.source.push(sourceSnapshot([failed('a', '帳號被限速'), failed('b', '連線失敗')]));
    await flushPromises();
    expect(pane.stageText('console-stage-hint')).toContain('2 條搜尋因錯誤停止');
  });

  it('曾經命中的搜尋停止後，右側仍寫出異常狀態', async () => {
    const pane = await mountPane(sourceSnapshot([makeItem('a', 'error', SESSION)]));
    pane.hitTracker.record('key-a');
    await flushPromises();
    expect(pane.stageText('console-stage-row-status')).toBe('異常，剛剛命中');
  });

  it('重試後以重新連上的時間為準，不沿用建立時間', async () => {
    const runtime = runtimeSnapshot(['a']);
    const [sub] = runtime.subscriptions;
    const activeSince = new Date(2026, 11, 24, 21, 0).getTime();
    const pane = await mountPane(sourceSnapshot([makeItem('a', 'active', SESSION)]), {
      ...runtime,
      subscriptions: [{ ...sub, activeSince }],
    });
    expect(pane.stageText('console-stage-hint')).toContain('21:00 開始監聽');
  });

  it('監聽中：顯示最早的開始時間，命中後更新清單列；有結果時右側讓位，清空後仍保留命中時間', async () => {
    const pane = await mountPane(
      sourceSnapshot([makeItem('a', 'active', SESSION), makeItem('b', 'active', SESSION)]),
      runtimeSnapshot(['a', 'b']),
    );
    expect(pane.paneText('summary-count')).toBe('監聽中 2 條');
    expect(pane.stage()?.dataset.mode).toBe('watching');
    expect(pane.stageText('console-stage-hint')).toContain('19:04 開始監聽');
    expect(pane.stageText('console-stage-row-status')).toBe('尚無命中');
    expect(pane.target.querySelector('[data-test="btn-stage-resume"]')).toBeNull();

    const row = pane.container.querySelector('[data-source-id="a"]')!;
    const rowStatus = () =>
      row.querySelector('[data-test="connection-item-status"]')?.textContent?.trim();
    const lamp = row.querySelector('[data-test="connection-lamp"]')!;
    expect(rowStatus()).toBe('監聽中，尚無命中');
    expect(lamp.getAttribute('data-lamp')).toBe('on');
    expect(lamp.hasAttribute('data-fresh')).toBe(false);

    pane.hitTracker.record('key-a');
    pane.live.push(runtimeSnapshot(['a', 'b'], 1));
    await flushPromises();
    expect(rowStatus()).toBe('監聽中，剛剛命中');
    expect(lamp.getAttribute('data-fresh')).toBe('true');
    expect(pane.stage()).toBeNull();

    pane.live.push(runtimeSnapshot(['a', 'b'], 0));
    await flushPromises();
    expect(pane.stageText('console-stage-row-status')).toBe('剛剛命中');
  });

  it('都還沒連上官方時顯示連線中，不宣稱正在監聽', async () => {
    const pane = await mountPane(
      sourceSnapshot([makeItem('a', 'reconnecting', SESSION)]),
      runtimeSnapshot(['a'], 0, 'reconnecting'),
    );
    expect(pane.paneText('summary-count')).toBe('連線中 1 條');
    expect(pane.stage()?.dataset.mode).toBe('connecting');
    expect(pane.stageText('console-stage-title')).toBe('正在連線');
    expect(pane.target.querySelector('[data-test="btn-stage-resume"]')).toBeNull();

    pane.live.push(runtimeSnapshot(['a']));
    await flushPromises();
    expect(pane.paneText('summary-count')).toBe('監聽中 1 條');
    expect(pane.stage()?.dataset.mode).toBe('watching');
  });

  it('重連中可直接按下停止單一連線；還在排隊的項目不可按', async () => {
    const pane = await mountPane(
      sourceSnapshot([
        { ...makeItem('a', 'reconnecting', SESSION), reconnectInSeconds: 5 },
        makeItem('b', 'connecting', SESSION),
        { ...makeItem('c', 'idle', SESSION), pending: true },
      ]),
      runtimeSnapshot(['a', 'b'], 0, 'reconnecting'),
    );
    const button = pane.container.querySelector<HTMLButtonElement>(
      '[data-test="btn-connecting-a"]',
    )!;
    expect(button.getAttribute('aria-label')).toBe('停止連線');
    expect(button.title).toContain('點擊停止連線');

    await pane.click(pane.container, 'btn-connecting-a');
    expect(pane.stop.mock.calls).toEqual([['a']]);
    expect(
      pane.container.querySelector<HTMLButtonElement>('[data-test="btn-enable-c"]')!.disabled,
    ).toBe(true);
  });

  it('全部監聽中時，分組按鈕改為全部停止', async () => {
    const pane = await mountPane(
      sourceSnapshot([makeItem('a', 'active', SESSION)]),
      runtimeSnapshot(['a']),
    );
    const has = (name: string) => pane.container.querySelector(`[data-test="${name}"]`) !== null;
    expect(has('btn-group-quick-stop-session_connections')).toBe(true);
    expect(has('btn-group-quick-enable-session_connections')).toBe(false);
  });
});

describe('連線搜尋列', () => {
  beforeEach(() => resetI18nStateForTests('zh-TW'));

  const isOpen = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-test="search-connections-toolbar"]')!.style
      .display !== 'none';

  it('連線少時預設收起，收起時清除篩選', async () => {
    const pane = await mountPane(
      sourceSnapshot([], [makeItem('a', 'idle', PREVIOUS), makeItem('b', 'idle', PREVIOUS)]),
    );
    const { container } = pane;
    const rows = () => container.querySelectorAll('[data-test="connection-item"]').length;
    expect(isOpen(container)).toBe(false);

    await pane.click(container, 'btn-toggle-search');
    expect(isOpen(container)).toBe(true);
    await pane.click(container, 'filter-status-enabled');
    expect(rows()).toBe(0);

    await pane.click(container, 'btn-toggle-search');
    expect(isOpen(container)).toBe(false);
    expect(rows()).toBe(2);
  });

  it('連線超過 8 條時預設展開', async () => {
    const items = Array.from({ length: 9 }, (_, i) => makeItem(`i${i}`, 'idle', PREVIOUS));
    const { container } = await mountPane(sourceSnapshot([], items));
    expect(isOpen(container)).toBe(true);
    // 篩選包含連線中與重連中，標籤不能寫「監聽中」
    expect(container.querySelector('[data-test="filter-status-enabled"]')?.textContent).toContain(
      '已啟用',
    );
  });
});
