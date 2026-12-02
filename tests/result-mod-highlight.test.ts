// @vitest-environment happy-dom
import { describe, expect, it, afterEach } from 'vitest';
import {
  ResultModHighlighterAdapter,
  extractEnabledStatIds,
} from '@/entrypoints/content/logic/result-mod-highlighter';
import {
  RESULT_MOD_HIGHLIGHT_COLORS,
  RESULT_MOD_HIGHLIGHT_STYLES,
} from '@/utils/preferences-contract';
import {
  RESULT_MOD_HIGHLIGHT_COLOR_ATTR,
  RESULT_MOD_HIGHLIGHT_PALETTES,
  RESULT_MOD_HIGHLIGHT_STYLE_ATTR,
  buildResultModHighlightCss,
  getResultModHighlightPreviewStyle,
} from '@/utils/result-mod-highlight';

describe('result-mod-highlight customization', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    document.documentElement.removeAttribute(RESULT_MOD_HIGHLIGHT_STYLE_ATTR);
    document.documentElement.removeAttribute(RESULT_MOD_HIGHLIGHT_COLOR_ATTR);
  });

  it('builds oklch-only CSS rules covering every highlight style and color preset including defaults', () => {
    const css = buildResultModHighlightCss();
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).toContain('.poexd-filter-mod-highlight');
    for (const style of RESULT_MOD_HIGHLIGHT_STYLES) {
      expect(css).toContain(`[${RESULT_MOD_HIGHLIGHT_STYLE_ATTR}="${style}"]`);
    }
    for (const color of RESULT_MOD_HIGHLIGHT_COLORS) {
      expect(css).toContain(`[${RESULT_MOD_HIGHLIGHT_COLOR_ATTR}="${color}"]`);
    }
    // 無外框樣式（bar／fill）以負左外距抵銷左內距，使詞綴文字左緣與其他詞綴對齊；沉浸模式維持零負外距避免破框
    expect(css).toContain('padding: 1px 0 1px 8px;\n        margin: 1px 0 1px -8px;');
    expect(css).toContain('padding: 1px 0 1px 6px;\n        margin: 1px 0 1px -6px;');
    expect(css).toContain(
      `[${RESULT_MOD_HIGHLIGHT_STYLE_ATTR}="bar"] #trade .results:not(.compact) .poexd-filter-mod-highlight`,
    );
  });

  it('produces matching preview inline styles for all style and color combinations', () => {
    for (const style of RESULT_MOD_HIGHLIGHT_STYLES) {
      for (const color of RESULT_MOD_HIGHLIGHT_COLORS) {
        const preview = getResultModHighlightPreviewStyle(style, color);
        const palette = RESULT_MOD_HIGHLIGHT_PALETTES[color];
        if (style === 'glow') {
          expect(preview.backgroundColor).toBe(palette.bg);
          expect(preview.boxShadow).toContain(palette.glow);
        } else if (style === 'subtle') {
          expect(preview.backgroundColor).toBe(palette.bgSubtle);
          expect(preview.boxShadow).toBe('none');
        } else if (style === 'bar') {
          expect(preview.backgroundColor).toBe(palette.bgSubtle);
          expect(preview.boxShadow).toContain(palette.bar);
        } else {
          expect(preview.backgroundColor).toBe(palette.bg);
          expect(preview.boxShadow).toBe('none');
          expect(preview.border).toBe('none');
        }
      }
    }
  });

  it('excludes disabled groups/filters, NOT groups, and negative-weight filters from highlight stat IDs', () => {
    const ids = extractEnabledStatIds({
      stats: [
        {
          type: 'and',
          filters: [{ id: 'explicit.stat_life' }, { id: 'explicit.stat_disabled', disabled: true }],
        },
        {
          type: 'not',
          filters: [{ id: 'explicit.stat_excluded_by_not' }],
        },
        {
          type: 'weight',
          filters: [
            { id: 'explicit.stat_weight_pos', value: { weight: 2 } },
            { id: 'explicit.stat_weight_pos_str', value: { weight: '2' } },
            { id: 'explicit.stat_weight_default', value: {} },
            { id: 'explicit.stat_weight_empty_str', value: { weight: '' } },
            { id: 'explicit.stat_weight_neg', value: { weight: -1 } },
            { id: 'explicit.stat_weight_neg_str', value: { weight: '-2' } },
          ],
        },
        {
          type: 'weight2',
          filters: [
            { id: 'explicit.stat_weight2_pos', value: { weight: 1.5 } },
            { id: 'explicit.stat_weight2_neg', value: { weight: -0.5 } },
          ],
        },
        {
          type: 'count',
          disabled: true,
          filters: [{ id: 'explicit.stat_disabled_group' }],
        },
      ],
    });

    expect(ids).toEqual(
      new Set([
        'explicit.stat_life',
        'explicit.stat_weight_pos',
        'explicit.stat_weight_pos_str',
        'explicit.stat_weight_default',
        'explicit.stat_weight_empty_str',
        'explicit.stat_weight2_pos',
      ]),
    );
  });

  it('syncs and cleans up root appearance attributes via ResultModHighlighterAdapter', () => {
    const adapter = new ResultModHighlighterAdapter(document);
    adapter.setAppearance('bar', 'emerald');
    expect(document.documentElement.getAttribute(RESULT_MOD_HIGHLIGHT_STYLE_ATTR)).toBe('bar');
    expect(document.documentElement.getAttribute(RESULT_MOD_HIGHLIGHT_COLOR_ATTR)).toBe('emerald');

    adapter.setAppearance('subtle', 'gold');
    expect(document.documentElement.getAttribute(RESULT_MOD_HIGHLIGHT_STYLE_ATTR)).toBe('subtle');
    expect(document.documentElement.getAttribute(RESULT_MOD_HIGHLIGHT_COLOR_ATTR)).toBe('gold');

    adapter.cleanup();
    expect(document.documentElement.hasAttribute(RESULT_MOD_HIGHLIGHT_STYLE_ATTR)).toBe(false);
    expect(document.documentElement.hasAttribute(RESULT_MOD_HIGHLIGHT_COLOR_ATTR)).toBe(false);
  });
});
