// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResultEnhancementHost } from '@/entrypoints/content/logic/result-enhancement-pipeline';
import { resetI18nStateForTests } from '@/utils/i18n';
import {
  RARE_ITEM,
  createFakeHostHarness,
  makeFetchDetail,
  makePrefs,
  makeRowHtml,
  mountTradeDom,
} from './helpers/result-enhancement-harness';

const label = (id: string) =>
  document.querySelector<HTMLElement>(`[data-id="${id}"] .poexd-price-comparison`);

describe('Converted Price on official result rows', () => {
  let activeHost: ResultEnhancementHost | undefined;

  beforeEach(() => {
    resetI18nStateForTests('zh-TW');
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  afterEach(() => {
    activeHost?.cleanup();
    activeHost = undefined;
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    vi.restoreAllMocks();
  });

  async function showResults() {
    const harness = createFakeHostHarness({
      rates: { primary: 'chaos', rates: { chaos: 1, divine: 200 } },
    });
    activeHost = harness.host;
    mountTradeDom(makeRowHtml('chaos') + makeRowHtml('half-div') + makeRowHtml('div'));
    await harness.host.applyPreferences(makePrefs({ enablePriceComparison: true }));
    await harness.host.handleFetchResponse(
      makeFetchDetail('ctrl-conversion', [
        {
          id: 'chaos',
          listing: { price: { amount: 50, currency: 'chaos' } },
          item: RARE_ITEM,
        },
        {
          id: 'half-div',
          listing: { price: { amount: 0.5, currency: 'divine' } },
          item: RARE_ITEM,
        },
        {
          id: 'div',
          listing: { price: { amount: 3, currency: 'divine' } },
          item: RARE_ITEM,
        },
      ]),
      'Standard',
    );
    return harness;
  }

  it('converts sub-divine Divine Orb listings in auto mode and lists other main currencies on hover', async () => {
    await showResults();

    expect(label('chaos')).toBeNull();
    expect(label('div')).toBeNull();
    expect(label('half-div')?.textContent).toContain('≈ 100');
    expect(label('half-div')?.querySelector('img')?.alt).toBe('混沌石');
    expect(label('half-div')?.hasAttribute('title')).toBe(false);

    label('half-div')!.dispatchEvent(new MouseEvent('mouseenter'));
    const card = document.querySelector('.poexd-hover-card.poexd-converted-price-card');
    const rows = Array.from(card?.querySelectorAll('.poexd-converted-price-card-row') ?? []);
    expect(rows.map((row) => row.textContent)).toEqual(['100 混沌石']);
    expect(rows[0]?.querySelector('img')?.getAttribute('src')).toBeTruthy();
    expect(card?.querySelector('.poexd-converted-price-card-source')?.textContent).toBe(
      '依 poe.ninja Currency Exchange 匯率換算；原始價格保留不變',
    );

    label('half-div')!.dispatchEvent(new MouseEvent('mouseleave'));
    expect(document.querySelector('.poexd-hover-card')).toBeNull();
  });

  it('redraws every row when the Conversion Currency changes', async () => {
    const harness = await showResults();

    await harness.host.applyPreferences(
      makePrefs({
        enablePriceComparison: true,
        priceConversionCurrency: 'divine',
      }),
    );
    expect(label('chaos')?.textContent).toContain('≈ 0.25');
    expect(label('chaos')?.querySelector('img')?.alt).toBe('神聖石');
    expect(label('half-div')).toBeNull();
    expect(label('div')).toBeNull();

    await harness.host.applyPreferences(
      makePrefs({
        enablePriceComparison: true,
        priceConversionCurrency: 'chaos',
      }),
    );
    expect(label('chaos')).toBeNull();
    expect(label('half-div')?.textContent).toContain('≈ 100');
    expect(label('div')?.textContent).toContain('≈ 600');
  });
});
