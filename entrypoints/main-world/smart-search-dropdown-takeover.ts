import {
  matchesSmartSearchPlan,
  planSmartSearch,
  smartSearchHighlightRanges,
  type SmartSearchPlan,
} from '@/utils/smart-search';
import { isSmartSearchEnabled, SMART_SEARCH_TAKEOVER_ATTRIBUTE } from '@/utils/smart-search-dom';
import { getVue3RootComponent } from './poe-runtime-reader';

/**
 * Smart Search 接管官方可搜尋下拉的比對步驟（ADR-0024）。
 *
 * 官方 multiselect 的 `filteredOptions` 每次輸入都呼叫實例上的 `filterOptions`（分組下拉逐組呼叫），
 * 正式版會快取合併後的元件選項，改共用定義無效，所以在下拉聚焦時改寫該實例 `ctx` 上的方法。
 * 改寫後的方法每次呼叫都檢查偏好，關閉時直接交回官方原函式。
 */

type CustomLabel = (option: unknown, label: string) => unknown;
type FilterOptions = (
  this: MultiselectProxy,
  options: unknown[],
  search: string,
  label: string,
  customLabel: CustomLabel,
) => unknown[];

interface MultiselectProxy {
  options?: unknown;
  groupValues?: string;
}

interface ComponentLike {
  ctx?: Record<string, unknown>;
  proxy?: unknown;
  parent?: ComponentLike | null;
  vnode?: { el?: unknown };
  subTree?: unknown;
}

interface VNodeLike {
  component?: ComponentLike | null;
  children?: unknown;
  suspense?: { activeBranch?: unknown } | null;
}

/** 官方元件樹走訪上限；必須去重並設上限，否則循環參照會卡死頁面 */
const MAX_VISITED_NODES = 50_000;

function findComponentByElement(root: unknown, element: Element): ComponentLike | null {
  const visited = new Set<unknown>();
  const queue: unknown[] = [root];
  while (queue.length > 0 && visited.size < MAX_VISITED_NODES) {
    const node = queue.shift();
    if (!node || typeof node !== 'object' || visited.has(node)) continue;
    visited.add(node);
    const vnode = node as VNodeLike;
    const component = vnode.component ?? (node as ComponentLike);
    if (component.vnode?.el === element) return component;
    if (vnode.component) queue.push(vnode.component);
    if ('subTree' in component) queue.push(component.subTree);
    if (vnode.suspense?.activeBranch) queue.push(vnode.suspense.activeBranch);
    if (Array.isArray(vnode.children)) queue.push(...vnode.children);
  }
  return null;
}

function labelText(option: unknown, label: string, customLabel: CustomLabel): string {
  const text = customLabel(option, label);
  return text === undefined || text === null ? '' : String(text);
}

function allOptions(proxy: MultiselectProxy): unknown[] {
  const options = Array.isArray(proxy.options) ? proxy.options : [];
  const groupKey = proxy.groupValues;
  if (!groupKey) return options;
  return options.flatMap((group) => {
    const entries = (group as Record<string, unknown> | null)?.[groupKey];
    return Array.isArray(entries) ? entries : [];
  });
}

interface Takeover {
  restore(): void;
}

/** 最近一次下拉比對所決定的級別，讓擁有者元件的 underline 依同一級標示 */
interface LastPlan {
  search: string;
  plan: SmartSearchPlan | null;
}

type Underline = (this: unknown, text: string, search: string, ...rest: unknown[]) => string;

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);

/** 官方 underline 的輸出經 v-html 渲染，所以這裡同樣產生 HTML，並先跳脫選項文字 */
function renderHighlight(text: string, plan: SmartSearchPlan | null): string {
  let html = '';
  let cursor = 0;
  for (const [start, end] of smartSearchHighlightRanges(plan, text)) {
    html += `${escapeHtml(text.slice(cursor, start))}<u>${escapeHtml(text.slice(start, end))}</u>`;
    cursor = end;
  }
  return html + escapeHtml(text.slice(cursor));
}

/** 官方 underline 掛在擁有該下拉的元件上（選項 slot 在那裡編譯），一個擁有者只接管一次 */
function takeOverUnderline(
  doc: Document,
  owner: ComponentLike | null | undefined,
  lastPlan: () => LastPlan | null,
): Takeover | null {
  const ctx = owner?.ctx;
  const original = ctx?.underline;
  if (!ctx || typeof original !== 'function') return null;
  const officialUnderline = original as Underline;

  const smartUnderline: Underline = function (text, search, ...rest) {
    if (!isSmartSearchEnabled(doc) || !text || !search) {
      return officialUnderline.call(this, text, search, ...rest);
    }
    try {
      const normalized = String(search).toLowerCase().trim();
      const last = lastPlan();
      const plan =
        last && last.search === normalized ? last.plan : planSmartSearch(normalized, [text]);
      return renderHighlight(String(text), plan);
    } catch (error) {
      console.error('[PoeXD] Smart Search 標示失敗，改用官方標示:', error);
      return officialUnderline.call(this, text, search, ...rest);
    }
  };

  ctx.underline = smartUnderline;
  return {
    restore() {
      if (ctx.underline === smartUnderline) ctx.underline = original;
    },
  };
}

/** 官方 filterOptions 的簽名：(options, search, label, customLabel)；改版後簽名不同就不接管 */
const OFFICIAL_FILTER_OPTIONS_ARITY = 4;

/** 同一次查詢在整份清單上只決定一次級別，各分組共用（ADR-0024 決策 2） */
function createWholeDropdownPlanner(rememberPlan: (lastPlan: LastPlan) => void) {
  let memo: { search: string; options: unknown; plan: SmartSearchPlan | null } | null = null;
  return (proxy: MultiselectProxy, search: string, getLabel: (option: unknown) => string) => {
    if (!memo || memo.search !== search || memo.options !== proxy.options) {
      memo = {
        search,
        options: proxy.options,
        plan: planSmartSearch(search, allOptions(proxy).map(getLabel)),
      };
    }
    rememberPlan({ search, plan: memo.plan });
    return memo.plan;
  };
}

function takeOverMultiselect(
  doc: Document,
  component: ComponentLike,
  rememberPlan: (lastPlan: LastPlan) => void,
): Takeover | null {
  const ctx = component.ctx;
  const original = ctx?.filterOptions;
  if (!ctx || typeof original !== 'function' || original.length !== OFFICIAL_FILTER_OPTIONS_ARITY) {
    return null;
  }
  const officialFilterOptions = original as FilterOptions;
  const planFor = createWholeDropdownPlanner(rememberPlan);

  // 結果維持官方傳入的順序，只換掉比對規則
  const smartFilterOptions: FilterOptions = function (options, search, label, customLabel) {
    if (!isSmartSearchEnabled(doc)) {
      return officialFilterOptions.call(this, options, search, label, customLabel);
    }
    try {
      const getLabel = (option: unknown) => labelText(option, label, customLabel);
      const plan = planFor(this, search, getLabel);
      return plan
        ? options.filter((option) => matchesSmartSearchPlan(plan, getLabel(option)))
        : options;
    } catch (error) {
      console.error('[PoeXD] Smart Search 比對失敗，改用官方比對:', error);
      return officialFilterOptions.call(this, options, search, label, customLabel);
    }
  };

  ctx.filterOptions = smartFilterOptions;
  const element = component.vnode?.el;
  if (element instanceof Element) element.setAttribute(SMART_SEARCH_TAKEOVER_ATTRIBUTE, '');

  return {
    restore() {
      if (ctx.filterOptions === smartFilterOptions) ctx.filterOptions = original;
      if (element instanceof Element) element.removeAttribute(SMART_SEARCH_TAKEOVER_ATTRIBUTE);
    },
  };
}

export function installSmartSearchDropdownTakeover(doc: Document = document): () => void {
  const takeovers = new Map<Element, Takeover>();
  const underlineTakeovers = new Map<object, Takeover>();
  let lastPlan: LastPlan | null = null;
  const rememberPlan = (next: LastPlan) => {
    lastPlan = next;
  };

  const handleFocusIn = (event: FocusEvent) => {
    if (!isSmartSearchEnabled(doc)) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.matches('.multiselect__input')) return;
    const multiselectEl = target.closest('.multiselect');
    if (!multiselectEl || takeovers.has(multiselectEl)) return;
    const root = getVue3RootComponent(doc.querySelector('#trade'));
    const component = root ? findComponentByElement(root, multiselectEl) : null;
    const takeover = component ? takeOverMultiselect(doc, component, rememberPlan) : null;
    if (!takeover) return;
    takeovers.set(multiselectEl, takeover);
    const ownerCtx = component?.parent?.ctx;
    if (ownerCtx && !underlineTakeovers.has(ownerCtx)) {
      const underlineTakeover = takeOverUnderline(doc, component?.parent, () => lastPlan);
      if (underlineTakeover) underlineTakeovers.set(ownerCtx, underlineTakeover);
    }
  };

  doc.addEventListener('focusin', handleFocusIn, true);
  return () => {
    doc.removeEventListener('focusin', handleFocusIn, true);
    takeovers.forEach((takeover) => takeover.restore());
    takeovers.clear();
    underlineTakeovers.forEach((takeover) => takeover.restore());
    underlineTakeovers.clear();
    lastPlan = null;
  };
}
