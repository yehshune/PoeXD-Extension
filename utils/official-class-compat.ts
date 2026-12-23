/**
 * 官方只改類別名稱、結構沒變時的備用找法：依結構特徵找回元素並補上原本的類別，
 * 讓依賴該類別的功能與樣式一起恢復。原類別還在時不做任何事。
 *
 * 補過的元素帶有 {@link OFFICIAL_CLASS_COMPAT_ATTR}，實機金絲雀據此仍能發現官方改版。
 */
export const OFFICIAL_CLASS_COMPAT_ATTR = 'data-poexd-restored-class';

interface CompatRule {
  readonly className: string;
  /** 回傳缺少類別的元素；結構認不出來時回傳空陣列 */
  readonly find: (doc: Document) => readonly Element[];
}

const COMPAT_RULES: readonly CompatRule[] = [
  {
    // 搜尋按鈕列：同時包含「線上搜尋」與「搜尋」按鈕的最內層容器
    className: 'controls',
    find: (doc) => {
      const panel = doc.querySelector('.search-panel');
      if (!panel || panel.querySelector('.controls')) return [];
      let element = panel.querySelector('.livesearch-btn')?.parentElement ?? null;
      while (element && element !== panel) {
        if (element.querySelector('.search-btn')) return [element];
        element = element.parentElement;
      }
      return [];
    },
  },
  {
    // 結果數列：結果區裡緊鄰結果清單之前、帶標題的那一列
    className: 'row-total',
    find: (doc) => {
      if (doc.querySelector('.results .row-total')) return [];
      const row = doc.querySelector('.results > .resultset')?.previousElementSibling;
      return row?.matches('.row') && row.querySelector('h3') ? [row] : [];
    },
  },
  {
    // 群組最後的「新增數值過濾」列；點擊名稱改選中的詞綴列也有同樣的控制項，但帶有移除鈕
    className: 'filter-padded',
    find: (doc) =>
      Array.from(doc.querySelectorAll('.filter-group-body')).flatMap((body) => {
        if (body.querySelector('.filter-padded')) return [];
        return Array.from(body.querySelectorAll('.filter')).filter(
          (row) => row.querySelector('.filter-select-mutate') && !row.querySelector('.remove-btn'),
        );
      }),
  },
];

export function restoreOfficialClasses(doc: Document = document): void {
  for (const { className, find } of COMPAT_RULES) {
    for (const element of find(doc)) {
      element.classList.add(className);
      element.setAttribute(OFFICIAL_CLASS_COMPAT_ATTR, className);
    }
  }
}
