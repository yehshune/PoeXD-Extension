// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import {
  createPageGuideSession,
  type PageGuideHost,
} from '@/components/sidebar/page-guide/usePageGuide';
import {
  PAGE_GUIDE_TOUR_STEPS,
  type PageGuideTourStep,
} from '@/components/sidebar/page-guide/page-guide-tour';
import { getPageGuideTarget } from '@/components/sidebar/page-guide/page-guide-targets';
import {
  createInMemoryPreferencesStorage,
  createPreferencesModule,
  type PreferencesModule,
} from '@/utils/preferences';

async function createTestPreferences(
  initial: Record<string, unknown> = {},
): Promise<PreferencesModule> {
  const outcome = await createPreferencesModule('poe2', createInMemoryPreferencesStorage(initial));
  if (!outcome.ok) throw new Error('Failed to create test preferences module');
  return outcome.value;
}

function createFakeHost(
  preferences: PreferencesModule,
  pageUrl = 'https://www.pathofexile.com/trade2/search/poe2/Standard',
): PageGuideHost {
  return {
    preferences,
    getEnvironment: () => ({ hostname: 'www.pathofexile.com', browserLocale: 'zh-TW', pageUrl }),
    requestDemo: vi.fn(async () => true),
    notify: vi.fn(),
    wait: async () => {},
    scrollIntoView: vi.fn(),
    revealResults: vi.fn(),
  };
}

const filterShortcutsStep = PAGE_GUIDE_TOUR_STEPS.find((step) => step.id === 'filter-shortcuts')!;

const steps: PageGuideTourStep[] = [
  {
    id: 'sidebar',
    targetId: 'sidebar-nav',
    titleKey: 'pageGuide.tour.sidebar.title',
    bodyKey: 'pageGuide.tour.sidebar.body',
  },
  filterShortcutsStep,
];

describe('filter shortcuts tour step', () => {
  it('points at the filter shortcut bar host and follows the tier step', () => {
    expect(filterShortcutsStep.targetId).toBe('filter-shortcut-bar');
    expect(getPageGuideTarget('filter-shortcut-bar').selectors).toEqual([
      'poexd-filter-shortcut-bar',
    ]);
    const ids = PAGE_GUIDE_TOUR_STEPS.map((step) => step.id);
    expect(ids.indexOf('filter-shortcuts')).toBe(ids.indexOf('tier') + 1);
  });

  it('is shown while the bar is enabled and skipped once it is turned off', async () => {
    const preferences = await createTestPreferences();
    const guide = createPageGuideSession(createFakeHost(preferences), { steps });

    await guide.startTour();
    expect(guide.stepCount.value).toBe(2);

    await preferences.update({ enableFilterShortcuts: false });
    await nextTick();
    expect(guide.stepCount.value).toBe(1);

    guide.dispose();
  });

  it('is skipped from the start when the bar is disabled', async () => {
    const preferences = await createTestPreferences({ enableFilterShortcuts: false });
    const guide = createPageGuideSession(createFakeHost(preferences), { steps });

    await guide.startTour();
    expect(guide.stepCount.value).toBe(1);

    guide.dispose();
  });

  it('is skipped on pages without the bar, such as bulk exchange', async () => {
    const preferences = await createTestPreferences();
    const host = createFakeHost(
      preferences,
      'https://www.pathofexile.com/trade2/exchange/poe2/Standard',
    );
    const guide = createPageGuideSession(host, { steps });

    await guide.startTour();
    expect(guide.stepCount.value).toBe(1);

    guide.dispose();
  });
});
