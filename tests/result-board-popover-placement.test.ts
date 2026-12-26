import { describe, expect, it } from 'vitest';
import { computePopoverPlacement } from '@/entrypoints/content/logic/result-board-overlay-placement';

describe('computePopoverPlacement', () => {
  it('clamps popover placement within viewport and sidebar safe insets', () => {
    const placed = computePopoverPlacement(
      { left: 1050, right: 1180, top: 20, bottom: 50 },
      { width: 1280, height: 800 },
      368,
      { left: 0, right: 320 },
    );
    expect(placed.left + 368).toBeLessThanOrEqual(1280 - 320 - 8);
    expect(placed.top).toBe(56);
    expect(placed.maxHeight).toBe(800 - 56 - 8);
  });

  it.each([
    { side: 'left', insets: { left: 840, right: 0 } },
    { side: 'right', insets: { left: 0, right: 840 } },
  ])('stays on screen when it does not fit beside a wide $side sidebar', ({ insets }) => {
    const { left } = computePopoverPlacement(
      { left: 1000, right: 1100, top: 20, bottom: 50 },
      { width: 1200, height: 800 },
      383,
      insets,
    );
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + 383).toBeLessThanOrEqual(1192);
  });
});
