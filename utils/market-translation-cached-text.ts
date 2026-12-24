/**
 * 開頁後才啟用市集漢化時，更新官方元件已快取的文字（MAIN world）。
 *
 * 官方的翻譯函式與 `static_` 都不是 reactive，用到它們的 computed 會一直保留第一次算出的英文，
 * `$forceUpdate()` 也不會重算。開頁時就漢化的頁面沒有這個問題。
 */
import { getVue3RootComponent, walkVue3ComponentTree } from './vue3-host-tree';

type LabelOf = (...args: unknown[]) => unknown;

/** 讓已掛載的 vue-multiselect 重算選項、群組標題與已選值：換掉它依賴的 props，內容不變 */
export function refreshCachedSelects(doc: Document): void {
  for (const host of Array.from(doc.querySelectorAll('[data-v-app]'))) {
    const root = getVue3RootComponent(host);
    if (!root) continue;
    walkVue3ComponentTree(root, ({ props }) => {
      if (!props || !Array.isArray(props.options)) return;
      props.options = [...props.options];
      if (typeof props.customLabel === 'function') {
        const labelOf = props.customLabel as LabelOf;
        props.customLabel = (...args: unknown[]) => labelOf(...args);
      }
    });
  }
}

/**
 * 換掉畫面上整段等於介面字串的文字（例如搜尋鈕、「Stat Filters」）。
 * 官方之後重算時會經 `localeContext` 取得同一份譯文。
 * 結果列有賣家與物品名稱，下拉選項由元件重算，都不在這裡處理。
 */
export function localizeCachedUiText(doc: Document, strings: Record<string, string>): number {
  const root = doc.querySelector('#trade');
  if (!root) return 0;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const pending: [Text, string][] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    const key = text.trim();
    if (!key || !Object.hasOwn(strings, key)) continue;
    const translated = strings[key];
    if (!translated || translated === key) continue;
    if (node.parentElement?.closest('.results, .multiselect__content')) continue;
    pending.push([node as Text, text.replace(key, () => translated)]);
  }
  for (const [node, text] of pending) node.nodeValue = text;
  return pending.length;
}
