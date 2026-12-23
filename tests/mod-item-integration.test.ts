import { describe, expect, it } from 'vitest';
import { createUiRuntimeTokenValues } from '@/lib/tokens';

describe('ModItem Scale & Density Integration Contracts', () => {
  it('verifies Scale 1.2 and Density 0.8 / 1.2 layout token decoupling for ModItem', () => {
    // 1. Scale 1.2 (default density)：幾何四捨五入到整數 px，字級取到 0.5px
    const tScale12 = createUiRuntimeTokenValues({ scale: 1.2, density: 1.0 });
    expect(tScale12['--control-height-sm']).toBe('34px'); // 28 * 1.2 = 33.6
    expect(tScale12['--checkbox-size']).toBe('22px'); // 18 * 1.2 = 21.6
    expect(tScale12['--checkbox-indicator-size']).toBe('14px'); // 12 * 1.2 = 14.4
    expect(tScale12['--pxd-mod-tier-level-width']).toBe('46px'); // 38 * 1.2 = 45.6
    expect(tScale12['--pxd-font-micro']).toBe('13px'); // 11 * 1.2 = 13.2
    expect(tScale12['--pxd-font-caption']).toBe('14.5px'); // 12 * 1.2 = 14.4
    expect(tScale12['--pxd-font-secondary']).toBe('15.5px'); // 13 * 1.2 = 15.6
    expect(tScale12['--pxd-font-body']).toBe('17px'); // 14 * 1.2 = 16.8

    // 2. Compact / comfortable
    const tCompact = createUiRuntimeTokenValues({ scale: 1.2, density: 0.8 });
    const tComfortable = createUiRuntimeTokenValues({ scale: 1.2, density: 1.2 });

    // 控制項高度由密度表決定：緊湊 sm 26px * 1.2 = 31.2 -> 31px；寬鬆沿用標準高度
    expect(tCompact['--control-height-sm']).toBe('31px');
    expect(tComfortable['--control-height-sm']).toBe('34px');

    // Checkbox、階級欄寬、字級與密度無關
    for (const tokens of [tCompact, tComfortable]) {
      expect(tokens['--checkbox-size']).toBe('22px');
      expect(tokens['--checkbox-indicator-size']).toBe('14px');
      expect(tokens['--pxd-mod-tier-level-width']).toBe('46px');
      expect(tokens['--pxd-font-micro']).toBe('13px');
      expect(tokens['--pxd-font-caption']).toBe('14.5px');
      expect(tokens['--pxd-font-secondary']).toBe('15.5px');
      expect(tokens['--pxd-font-body']).toBe('17px');
    }

    // 留白依密度查表後乘 Scale：緊湊 xs 2 / sm 4 / lg 8，寬鬆 xs 6 / sm 8 / lg 16
    expect(tCompact['--pxd-space-xs']).toBe('2px'); // 2 * 1.2 = 2.4
    expect(tComfortable['--pxd-space-xs']).toBe('7px'); // 6 * 1.2 = 7.2
    expect(tCompact['--pxd-space-sm']).toBe('5px'); // 4 * 1.2 = 4.8
    expect(tComfortable['--pxd-space-sm']).toBe('10px'); // 8 * 1.2 = 9.6
    expect(tCompact['--pxd-space-lg']).toBe('10px'); // 8 * 1.2 = 9.6
    expect(tComfortable['--pxd-space-lg']).toBe('19px'); // 16 * 1.2 = 19.2
  });
});
