// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  PAGE_GUIDE_REVEAL_ATTR,
  clearResultReveal,
  revealResultWith,
} from '@/utils/page-guide-reveal';

afterEach(() => {
  document.body.innerHTML = '';
});

function renderResults() {
  document.body.innerHTML = `
    <div class="results">
      <div class="row" data-id="a">
        <div class="poexd-result-mod-host" id="a1"></div>
        <div class="poexd-result-mod-host poexd-filter-mod-highlight" id="a2"></div>
      </div>
      <div class="row" data-id="b"><div class="poexd-result-mod-host" id="b1"></div></div>
    </div>`;
}

describe('page guide result reveal', () => {
  it('reveals the first row and prefers its highlighted stat line', () => {
    renderResults();
    expect(revealResultWith([])).toBe(true);
    const revealed = Array.from(document.querySelectorAll(`[${PAGE_GUIDE_REVEAL_ATTR}]`));
    expect(revealed.map((el) => el.getAttribute('data-id') ?? el.id)).toEqual(['a', 'a2']);
  });

  it('picks a visible row that has the button to point at', () => {
    document.body.innerHTML = `
      <div class="results">
        <div class="row" data-id="hidden" style="display: none"><button class="find"></button></div>
        <div class="row" data-id="plain"></div>
        <div class="row" data-id="target"><button class="find"></button></div>
      </div>`;
    const revealed = () =>
      document.querySelector(`.row[${PAGE_GUIDE_REVEAL_ATTR}]`)?.getAttribute('data-id');
    revealResultWith(['.missing', '.find']);
    expect(revealed()).toBe('target');
    revealResultWith(['.missing']);
    expect(revealed()).toBe('plain');
  });

  it('returns false without results and clears every revealed element', () => {
    expect(revealResultWith([])).toBe(false);
    renderResults();
    revealResultWith([]);
    clearResultReveal();
    expect(document.querySelector(`[${PAGE_GUIDE_REVEAL_ATTR}]`)).toBeNull();
  });
});

describe('clearResultReveal with the guide mock row', () => {
  it('keeps the mock row revealed', () => {
    document.body.innerHTML =
      '<div class="results" data-poexd-guide-mock><div class="row" data-poexd-guide-reveal></div></div>' +
      '<div class="results"><div class="row" data-id="a" data-poexd-guide-reveal></div></div>';
    clearResultReveal();
    expect(
      document
        .querySelector('[data-poexd-guide-mock] .row')!
        .hasAttribute('data-poexd-guide-reveal'),
    ).toBe(true);
    expect(
      document.querySelector('.row[data-id="a"]')!.hasAttribute('data-poexd-guide-reveal'),
    ).toBe(false);
  });
});
