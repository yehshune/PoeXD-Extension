// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import PageGuideHost from '@/components/sidebar/page-guide/PageGuideHost.vue';
import { createPageGuideSession } from '@/components/sidebar/page-guide/usePageGuide';
import { useResumePlanState } from '@/components/sidebar/live-search/useResumePlanState';
import { createFakeResultBoardWorkspaceHost } from '@/components/result-board/workspace/fake-host';
import { createResultBoardWorkspace } from '@/components/result-board/workspace/workspace';
import { createInMemoryPreferencesStorage, createPreferencesModule } from '@/utils/preferences';
import {
  cleanupTrackedVueResources,
  flushPromises,
  mountVue,
  runInScope,
} from './helpers/vue-test';
import { projectBoardView } from '@/utils/result-board/board-projection';
import { rawResult } from './helpers/result-board-fixtures';

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanupTrackedVueResources();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

vi.mock('@/utils/result-board/board-projection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/result-board/board-projection')>();
  return { ...actual, projectBoardView: vi.fn(actual.projectBoardView) };
});

describe('Issue #70 modernization seams', () => {
  it('createPageGuideSession().dispose() unsubscribes preferences and cleans up effectScope', async () => {
    const prefsOutcome = await createPreferencesModule('poe1', createInMemoryPreferencesStorage());
    if (!prefsOutcome.ok) throw new Error('Failed to init preferences');
    const unsubscribeSpy = vi.fn();
    const prefs = {
      ...prefsOutcome.value,
      subscribe: vi.fn((listener: Parameters<typeof prefsOutcome.value.subscribe>[0]) => {
        const stop = prefsOutcome.value.subscribe(listener);
        return () => {
          unsubscribeSpy();
          stop();
        };
      }),
    };

    const session = createPageGuideSession({
      preferences: prefs,
      requestDemo: vi.fn(async () => false),
      wait: async () => {},
      scrollIntoView: vi.fn(),
      revealResults: vi.fn(),
    });

    expect(prefs.subscribe).toHaveBeenCalledTimes(1);
    expect(unsubscribeSpy).toHaveBeenCalledTimes(0);

    session.dispose();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    expect(session.state.mode).toBe('idle');
  });

  it('PageGuideHost settles without continuous 60fps rAF polling and re-measures on resize', async () => {
    const rafQueue: FrameRequestCallback[] = [];
    let rafCalls = 0;
    let nextId = 1;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCalls += 1;
      rafQueue.push(cb);
      return nextId++;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const drainRaf = () => {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const cb of batch) cb(performance.now());
    };

    const prefsOutcome = await createPreferencesModule('poe2', createInMemoryPreferencesStorage());
    if (!prefsOutcome.ok) throw new Error('Failed to init preferences');
    const guide = createPageGuideSession({
      preferences: prefsOutcome.value,
      requestDemo: vi.fn(async () => false),
      wait: async () => {},
      scrollIntoView: vi.fn(),
      revealResults: vi.fn(),
    });

    const portal = document.createElement('div');
    document.body.appendChild(portal);
    mountVue({
      render: () => h(PageGuideHost, { portalTarget: portal, guide }),
    });

    const target = document.createElement('div');
    target.className = 'search-bar';
    target.getBoundingClientRect = () =>
      ({ top: 0, left: 0, right: 10, bottom: 10, width: 10, height: 10 }) as DOMRect;
    document.body.appendChild(target);
    await guide.pointAt('search-input', '搜尋');
    await flushPromises();
    drainRaf();
    await nextTick();
    drainRaf();

    // Settled on the target: zero further rAF frames should be queued at rest
    const settledCalls = rafCalls;
    expect(rafQueue).toHaveLength(0);

    // Triggering window resize schedules exactly one coalesced measurement frame
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('resize'));
    expect(rafQueue).toHaveLength(1);
    expect(rafCalls).toBe(settledCalls + 1);
    drainRaf();
    expect(rafQueue).toHaveLength(0);

    guide.dispose();
  });

  it('useResumePlanState subscribes once without duplicate initial reads and unsubscribes on dispose', () => {
    const unsubscribeSpy = vi.fn();
    const holder: { listener: ((snap: { hasPersistedPlan: boolean }) => void) | null } = {
      listener: null,
    };
    const readSpy = vi.fn(() => ({ hasPersistedPlan: true }));
    const subscribeSpy = vi.fn((fn: (snap: { hasPersistedPlan: boolean }) => void) => {
      holder.listener = fn;
      return unsubscribeSpy;
    });
    const clearSpy = vi.fn(async () => true);

    const { result, stop } = runInScope(() =>
      useResumePlanState({
        version: 'poe1',
        sourceController: {
          read: readSpy,
          subscribe: subscribeSpy,
          clearResumePlan: clearSpy,
        } as any,
      }),
    );

    expect(readSpy).toHaveBeenCalledTimes(1);
    expect(subscribeSpy).toHaveBeenCalledTimes(1);
    expect(result.hasPersistedPlan.value).toBe(true);

    holder.listener?.({ hasPersistedPlan: false });
    expect(result.hasPersistedPlan.value).toBe(false);

    stop();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
  });

  it('Result Board Workspace short-circuits projection until a surface needs it', async () => {
    vi.mocked(projectBoardView).mockClear();
    const host = createFakeResultBoardWorkspaceHost();
    const workspace = createResultBoardWorkspace(host, { version: 'poe1' });
    host.ingest([rawResult({ id: 'a1' })]);

    expect(workspace.secondary.view.value).toBeNull();
    expect(workspace.sellers.panelView.value).toBeNull();
    expect(projectBoardView).not.toHaveBeenCalled();

    workspace.showPanel('secondary');
    expect(workspace.secondary.view.value).toMatchObject({ matchedCount: 1, totalCount: 1 });
    expect(projectBoardView).toHaveBeenCalledTimes(1);

    workspace.closePanel();
    host.ingest([rawResult({ id: 'a1' }), rawResult({ id: 'a2' })]);
    expect(workspace.secondary.view.value).toBeNull();
    expect(projectBoardView).toHaveBeenCalledTimes(1);

    host.board.filters.setOfficialFilterMode('direct');
    host.board.filters.setSellerThreshold(2);
    expect(workspace.sellers.panelView.value).not.toBeNull();
    host.board.filters.resetAllFilters();
    expect(workspace.sellers.panelView.value).toBeNull();
    vi.mocked(projectBoardView).mockClear();
    host.ingest([rawResult({ id: 'a1' }), rawResult({ id: 'a2' }), rawResult({ id: 'a3' })]);
    await nextTick();
    expect(projectBoardView).not.toHaveBeenCalled();
    workspace.dispose();
  });
});
