// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageGuideHost } from '@/components/sidebar/page-guide/page-guide-host-bridge';
import { createPageGuideSession } from '@/components/sidebar/page-guide/usePageGuide';
import type { PageGuideDemoAction } from '@/utils/cross-world-rpc';
import { listenPoeEvent } from '@/utils/event-contracts';
import { createInMemoryPreferencesStorage, createPreferencesModule } from '@/utils/preferences';
import { deferred } from './helpers/async-race-helpers';

function resize(el: Element, size: number) {
  el.getBoundingClientRect = () =>
    ({ top: 0, left: 0, width: size, height: size, right: size, bottom: size }) as DOMRect;
}

function addElement(html: string): Element {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = html;
  const el = wrapper.firstElementChild!;
  document.body.appendChild(el);
  resize(el, 10);
  return el;
}

function createFakeHost(overrides: Partial<PageGuideHost> = {}): PageGuideHost {
  return {
    requestDemo: vi.fn(async (action) => {
      if (action === 'add-stat-filter') addElement('<span class="poexd-tier-trigger"></span>');
      return true;
    }),
    notify: vi.fn(),
    wait: async () => {},
    scrollIntoView: vi.fn(),
    revealResults: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('pointAt', () => {
  it('scrolls to the element, labels it, and clears itself after a few seconds', async () => {
    const host = createFakeHost();
    const guide = createPageGuideSession(host);
    const input = addElement('<div class="search-bar"></div>');

    await guide.pointAt('search-input', '模糊搜尋');

    expect(host.scrollIntoView).toHaveBeenCalledWith(input);
    expect(guide.state.mode).toBe('point');
    expect(guide.state.label).toBe('模糊搜尋');
    expect(guide.element.value).toBe(input);

    await vi.advanceTimersByTimeAsync(3300);
    expect(guide.state.mode).toBe('idle');
    expect(guide.element.value).toBeNull();
  });

  it('asks for a search first when the target needs results', async () => {
    const host = createFakeHost();
    const guide = createPageGuideSession(host);

    await guide.pointAt('result-price', '價格換算');

    expect(guide.state.mode).toBe('idle');
    expect(host.notify).toHaveBeenCalledWith(expect.stringContaining('搜尋'));
  });

  it('does not ask for another search when results are there but lack the button', async () => {
    const host = createFakeHost();
    const guide = createPageGuideSession(host);
    addElement('<div class="results"><div class="row" data-id="a"></div></div>');

    await guide.pointAt('result-similar-search', '找相似');

    expect(host.notify).toHaveBeenCalledWith(expect.stringContaining('目前的搜尋結果裡沒有'));
  });

  it('adds a demo stat filter for the tier button and restores it afterwards', async () => {
    const host = createFakeHost();
    const guide = createPageGuideSession(host);

    await guide.pointAt('tier-trigger', 'T 階');
    expect(host.requestDemo).toHaveBeenCalledWith('add-stat-filter');
    expect(guide.state.mode).toBe('point');

    await vi.advanceTimersByTimeAsync(3300);
    expect(host.requestDemo).toHaveBeenLastCalledWith('restore');
  });

  it('restores the page when the demo went through but the target never appeared', async () => {
    const host = createFakeHost({ requestDemo: vi.fn(async () => true) });
    const guide = createPageGuideSession(host);

    await guide.pointAt('tier-trigger', 'T 階');

    expect(guide.state.mode).toBe('idle');
    expect(host.requestDemo).toHaveBeenLastCalledWith('restore');
    expect(host.notify).toHaveBeenCalledTimes(1);
  });

  it('does not touch the form when the tier button already exists', async () => {
    const host = createFakeHost();
    const guide = createPageGuideSession(host);
    addElement('<span class="poexd-tier-trigger"></span>');

    await guide.pointAt('tier-trigger', 'T 階');
    await guide.stop();

    expect(host.requestDemo).not.toHaveBeenCalled();
  });

  it.each([
    ['affix-selector', '<button class="poexd-affix-table-btn"></button>'],
    ['search-input', '<div class="search-bar"></div>'],
  ] as const)('expands a collapsed two-column pane only while pointing at %s', async (id, html) => {
    const root = document.documentElement;
    root.setAttribute('data-poexd-two-column', 'active');
    root.setAttribute('data-poexd-two-column-collapsed', 'true');
    const target = addElement(html);
    resize(target, 0);
    const stop = listenPoeEvent('poexd-reveal-two-column-filters', (revealed) => {
      if (revealed) root.removeAttribute('data-poexd-two-column-collapsed');
      else root.setAttribute('data-poexd-two-column-collapsed', 'true');
      resize(target, revealed ? 20 : 0);
    });

    try {
      const guide = createPageGuideSession(createFakeHost());
      await guide.pointAt(id, '指出位置');
      expect(guide.element.value).toBe(target);
      expect(root.hasAttribute('data-poexd-two-column-collapsed')).toBe(false);

      await guide.stop();
      expect(root.getAttribute('data-poexd-two-column-collapsed')).toBe('true');
    } finally {
      stop();
      root.removeAttribute('data-poexd-two-column');
      root.removeAttribute('data-poexd-two-column-collapsed');
    }
  });
});

describe('pointAt interrupted while the page demo is in flight', () => {
  const setup = () => {
    const showFilters = deferred<boolean>();
    const actions: PageGuideDemoAction[] = [];
    const host = createFakeHost({
      requestDemo: vi.fn(async (action) => {
        actions.push(action);
        if (action === 'show-filters') return showFilters.promise;
        if (action === 'add-stat-filter') addElement('<span class="poexd-tier-trigger"></span>');
        return true;
      }),
    });
    return { showFilters, actions, guide: createPageGuideSession(host) };
  };

  it('restores once the late demo settles after stop()', async () => {
    const { showFilters, actions, guide } = setup();
    const pointing = guide.pointAt('affix-selector', '詞綴選擇器');
    await vi.advanceTimersByTimeAsync(0);
    await guide.stop();
    expect(actions).toEqual(['show-filters']);

    showFilters.resolve(true);
    await pointing;
    expect(actions).toEqual(['show-filters', 'restore']);
    expect(guide.state.mode).toBe('idle');
  });

  it('leaves a newer demo alone and restores everything when that one ends', async () => {
    const { showFilters, actions, guide } = setup();
    const first = guide.pointAt('affix-selector', '詞綴選擇器');
    await vi.advanceTimersByTimeAsync(0);
    await guide.pointAt('tier-trigger', 'T 階');

    showFilters.resolve(true);
    await first;
    expect(actions).toEqual(['show-filters', 'add-stat-filter']);
    expect(guide.state.label).toBe('T 階');

    await guide.stop();
    expect(actions).toEqual(['show-filters', 'add-stat-filter', 'restore']);
  });
});

describe('result preview', () => {
  it('closes without disturbing an ongoing point', async () => {
    const guide = createPageGuideSession(createFakeHost());
    guide.openResultPreview();
    expect(guide.state.mode).toBe('preview');
    guide.closeResultPreview();
    expect(guide.state.mode).toBe('idle');

    addElement('<div class="search-bar"></div>');
    await guide.pointAt('search-input', '模糊搜尋');
    guide.closeResultPreview();
    expect(guide.state.mode).toBe('point');
  });

  it('follows preference changes until the host is detached', async () => {
    const outcome = await createPreferencesModule(
      'poe2',
      createInMemoryPreferencesStorage({ enableResultPobCopy: false }),
    );
    if (!outcome.ok) throw new Error('Failed to create preferences');
    const guide = createPageGuideSession(createFakeHost({ preferences: outcome.value }));
    expect(guide.previewSettings.value.features.enableResultPobCopy).toBe(false);

    await outcome.value.update({ resultModHighlightStyle: 'bar', resultModHighlightColor: 'gold' });
    expect(guide.previewSettings.value).toMatchObject({
      highlightStyle: 'bar',
      highlightColor: 'gold',
    });

    guide.detachHost();
    await outcome.value.update({ resultModHighlightStyle: 'subtle' });
    expect(guide.previewSettings.value.highlightStyle).toBe('bar');
  });
});
