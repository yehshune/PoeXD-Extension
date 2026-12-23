/**
 * 官方只改類別名稱、結構沒變時的備用找法：依結構特徵找回元素並補上原本的類別，
 * 讓依賴該類別的功能與樣式一起恢復。
 *
 * 官方沒改版時不得介入，所以：整頁都沒有原類別才找（只少一處是官方的暫時狀態，不是改名）、
 * 候選必須唯一、條件不再成立就收回先前補上的類別。
 *
 * 補過的元素帶有 {@link OFFICIAL_CLASS_COMPAT_ATTR}，實機金絲雀據此仍能發現官方改版。
 */
import { resolveTradePageKind } from './trade-page-kind';

export const OFFICIAL_CLASS_COMPAT_ATTR = 'data-poexd-restored-class';

interface CompatRule {
  readonly className: string;
  /** 原類別所在的範圍 */
  readonly scope: string;
  /** 依結構找出應有此類別的元素，不看是否已補過；認不出來或不只一個候選時回傳空陣列 */
  readonly find: (doc: Document) => readonly Element[];
}

const onlyOne = (candidates: readonly Element[]): readonly Element[] =>
  candidates.length === 1 ? candidates : [];

const COMPAT_RULES: readonly CompatRule[] = [
  {
    // 搜尋按鈕列：同時包含「線上搜尋」與「搜尋」按鈕的最內層容器
    className: 'controls',
    scope: '.search-panel',
    find: (doc) => {
      const panel = doc.querySelector('.search-panel');
      let element = panel?.querySelector('.livesearch-btn')?.parentElement ?? null;
      while (element && element !== panel) {
        if (element.querySelector('.search-btn')) return [element];
        element = element.parentElement;
      }
      return [];
    },
  },
  {
    // 結果數列：結果區裡排在結果清單之前、帶標題的那一列（中間可能有擴充插入的橫條）
    className: 'row-total',
    scope: '.results',
    find: (doc) => {
      const children = Array.from(
        doc.querySelector('.results > .resultset')?.parentElement?.children ?? [],
      );
      const firstList = children.findIndex((child) => child.matches('.resultset'));
      return onlyOne(
        children
          .slice(0, firstList)
          .filter((child) => child.matches('.row') && child.querySelector('h3')),
      );
    },
  },
  {
    // 群組最後的「新增數值過濾」列；點擊名稱改選中的詞綴列也有同樣的控制項，但帶有移除鈕
    className: 'filter-padded',
    scope: '.search-panel',
    find: (doc) =>
      Array.from(doc.querySelectorAll('.filter-group-body')).flatMap((body) =>
        onlyOne(
          Array.from(body.querySelectorAll('.filter')).filter(
            (row) =>
              row.querySelector('.filter-select-mutate') && !row.querySelector('.remove-btn'),
          ),
        ),
      ),
  },
];

export function restoreOfficialClasses(doc: Document = document): void {
  // 以物易物頁的版面不同，結構特徵不適用
  const isExchange = resolveTradePageKind(doc.location?.href ?? '') === 'exchange';
  for (const { className, scope, find } of COMPAT_RULES) {
    const restoredSelector = `[${OFFICIAL_CLASS_COMPAT_ATTR}="${className}"]`;
    const isRenamed =
      !isExchange && !doc.querySelector(`${scope} .${className}:not(${restoredSelector})`);
    const targets = new Set(isRenamed ? find(doc) : []);

    for (const element of Array.from(doc.querySelectorAll(restoredSelector))) {
      if (targets.has(element)) continue;
      element.classList.remove(className);
      element.removeAttribute(OFFICIAL_CLASS_COMPAT_ATTR);
    }
    for (const element of targets) {
      if (element.classList.contains(className)) continue;
      element.classList.add(className);
      element.setAttribute(OFFICIAL_CLASS_COMPAT_ATTR, className);
    }
  }
}
