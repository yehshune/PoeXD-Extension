// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  createResultTranslator,
  type ResultTranslatorData,
} from '@/utils/market-result-translator';

const DATA: ResultTranslatorData = {
  modLines: {
    '3639275092': [['{0:n}% reduced Attribute Requirements', '減少{0:n}%能力值需求']],
  },
  items: {},
  labels: { listed: '清單' },
  locale: 'zh-TW',
};

const hoursAgo = (hours: number) =>
  new Intl.RelativeTimeFormat('zh-TW', { numeric: 'auto' }).format(-hours, 'hour');
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let stop: (() => void) | null = null;

afterEach(() => {
  stop?.();
  stop = null;
  document.body.className = '';
  document.body.innerHTML = '';
});

describe('官方重繪後的補翻', () => {
  it('body 掛著 poexd class（純黑背景）時，官方換掉整個文字節點仍會重翻', async () => {
    document.body.className = 'poexd-pure-bg';
    document.body.innerHTML = `<div class="row">
      <div data-field="indexed"><small>清單 4 hours ago</small></div>
      <div class="item-mod"><span data-field="stat.explicit.stat_3639275092" class="s lc"><span id="mod">30% reduced Attribute Requirements</span></span></div>
    </div>`;
    stop = createResultTranslator(DATA).observe(document.documentElement);
    const time = document.querySelector('small')!;
    expect(time.textContent).toBe(hoursAgo(4));

    time.textContent = '清單 5 hours ago';
    document.querySelector('#mod')!.textContent = '25% reduced Attribute Requirements';
    await flush();

    expect(time.textContent).toBe(hoursAgo(5));
    expect(document.querySelector('#mod')!.textContent).toBe('減少25%能力值需求');
  });

  it('官方屬性行被標示（掛上 poexd class）後，重繪仍會重翻', async () => {
    document.body.innerHTML =
      '<div class="item-property poexd-filter-mod-highlight"><span class="lc"><span id="label">Quality</span>: <span>20</span></span></div>';
    stop = createResultTranslator({ ...DATA, labels: { Quality: '品質', Armour: '護甲' } }).observe(
      document.documentElement,
    );
    const label = document.querySelector('#label')!;
    expect(label.textContent).toBe('品質');

    label.textContent = 'Armour';
    await flush();

    expect(label.textContent).toBe('護甲');
  });

  it('官方目標裡由 PoeXD 插入的節點不翻譯', async () => {
    document.body.innerHTML =
      '<div data-field="indexed"><small><span class="poexd-note">note</span></small></div>';
    stop = createResultTranslator(DATA).observe(document.documentElement);
    const note = document.querySelector('.poexd-note')!;

    note.textContent = '清單 5 hours ago';
    await flush();

    expect(note.textContent).toBe('清單 5 hours ago');
  });
});
