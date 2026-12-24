import { describe, expect, it } from 'vitest';
import {
  clampGuideRectToViewport,
  padGuideRect,
  placeGuideLabel,
} from '@/components/sidebar/page-guide/page-guide-geometry';

const viewport = { width: 1000, height: 800 };
const label = { width: 200, height: 30 };

describe('padGuideRect', () => {
  it('grows the rect evenly on every side', () => {
    expect(padGuideRect({ top: 10, left: 20, width: 100, height: 40 }, 6)).toEqual({
      top: 4,
      left: 14,
      width: 112,
      height: 52,
    });
  });
});

describe('placeGuideLabel', () => {
  const place = (target: Parameters<typeof placeGuideLabel>[0]) =>
    placeGuideLabel(target, label, viewport);

  it('goes below the target, centered', () => {
    expect(place({ top: 100, left: 400, width: 200, height: 50 })).toEqual({ top: 162, left: 400 });
  });

  it('goes above when there is no room below', () => {
    expect(place({ top: 740, left: 400, width: 200, height: 50 }).top).toBe(698);
  });

  it('stays inside the viewport for targets at the edge or taller than the viewport', () => {
    expect(place({ top: 100, left: 0, width: 20, height: 20 }).left).toBe(8);
    expect(place({ top: 0, left: 950, width: 50, height: 800 })).toEqual({ top: 762, left: 792 });
  });
});

describe('clampGuideRectToViewport', () => {
  it('clamps negative edge padding back into the viewport', () => {
    expect(
      clampGuideRectToViewport({ top: 264, left: -6, width: 79, height: 46 }, viewport),
    ).toEqual({
      top: 264,
      left: 0,
      width: 73,
      height: 46,
    });
  });
});
