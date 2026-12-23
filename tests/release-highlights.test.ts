import { describe, expect, it } from 'vitest';
import {
  MAX_RELEASE_HIGHLIGHTS,
  RELEASE_HIGHLIGHTS,
  getReleaseHighlights,
  toReleaseSeries,
  type ReleaseHighlight,
} from '@/utils/release-highlights';

const TEXT = {
  labelKey: 'onboarding.update.highlight.runeOverride',
  descriptionKey: 'onboarding.update.highlight.runeOverride.description',
} as const;

const FIXTURE: readonly ReleaseHighlight[] = [
  {
    id: 'a',
    release: '1.12',
    section: 'appearance',
    ...TEXT,
  },
  { id: 'b', release: '1.13', section: 'modules', ...TEXT },
];

describe('release highlights', () => {
  it('parses the major.minor release series from version strings', () => {
    expect(toReleaseSeries('1.12.0')).toBe('1.12');
    expect(toReleaseSeries('v1.12.3')).toBe('1.12');
    expect(toReleaseSeries('1.12')).toBe('1.12');
    expect(toReleaseSeries('01.012.0')).toBe('1.12');
    expect(toReleaseSeries('')).toBeNull();
    expect(toReleaseSeries(undefined)).toBeNull();
    expect(toReleaseSeries('next')).toBeNull();
  });

  it('returns highlights of a new series, and nothing for a patch update within it', () => {
    expect(getReleaseHighlights('v1.12.0', FIXTURE, '1.11.0').map((h) => h.id)).toEqual(['a']);
    expect(getReleaseHighlights('1.12.4', FIXTURE, '1.12.3')).toEqual([]);
    expect(getReleaseHighlights('1.13.0', FIXTURE, '1.12.1').map((h) => h.id)).toEqual(['b']);
    expect(getReleaseHighlights('1.14.0', FIXTURE, '1.13.0')).toEqual([]);
    expect(getReleaseHighlights(undefined, FIXTURE, '1.12.0')).toEqual([]);
  });

  it('includes every series after the version the user upgraded from', () => {
    const multi: readonly ReleaseHighlight[] = [
      ...FIXTURE,
      {
        id: 'c',
        release: '1.11',
        section: 'localization',
        ...TEXT,
      },
      {
        id: 'd',
        release: '1.14',
        section: 'modules',
        ...TEXT,
      },
    ];
    // 1.11 直接升到 1.13：補上 1.12 的項目，較新的在前，不含已看過的 1.11 與未來的 1.14
    expect(getReleaseHighlights('1.13.0', multi, '1.11.2').map((h) => h.id)).toEqual(['b', 'a']);
    // 1.12 升到 1.13：只顯示 1.13
    expect(getReleaseHighlights('1.13.0', multi, '1.12.1').map((h) => h.id)).toEqual(['b']);
  });

  it('shows every series up to the current one when the upgrade source is unknown', () => {
    expect(getReleaseHighlights('1.13.0', FIXTURE, undefined).map((h) => h.id)).toEqual(['b', 'a']);
    expect(getReleaseHighlights('1.12.0', FIXTURE, 'garbage').map((h) => h.id)).toEqual(['a']);
  });

  it('keeps every shipped series within the notice limit', () => {
    const perSeries = Map.groupBy(RELEASE_HIGHLIGHTS, (highlight) => highlight.release);
    for (const [release, highlights] of perSeries) {
      expect(release).toMatch(/^\d+\.\d+$/);
      expect(highlights.length).toBeLessThanOrEqual(MAX_RELEASE_HIGHLIGHTS);
    }
  });

  it('surfaces the 1.18 rune override entry only on PoE 2 when upgrading from 1.17', () => {
    const upgrade = (game: 'poe1' | 'poe2') =>
      getReleaseHighlights('1.18.0', RELEASE_HIGHLIGHTS, '1.17.1', game).map((h) => h.id);
    expect(upgrade('poe2')).toEqual(['rune-override']);
    expect(upgrade('poe1')).toEqual([]);
  });

  it('points every shipped entry at a settings row', () => {
    const rows = getReleaseHighlights('1.19.0', RELEASE_HIGHLIGHTS, '1.18.1').map(
      ({ section, rowId }) => [section, rowId],
    );
    expect(rows).toEqual([
      ['pageLayout', 'sidebar-pinned'],
      ['searchHotkeys', 'enable-affix-selector'],
      ['resultDisplay', 'enable-price-comparison'],
    ]);
  });
});
