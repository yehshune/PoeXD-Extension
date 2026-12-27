/**
 * 有搜尋結果、視窗又夠寬時，在結果標題下方提示可以改成雙欄；自己開關過雙欄的使用者不提示。
 * 試用後同一列改成「保留／一併收起頂部／還原」；回答過、或連續幾次搜尋都沒回答，就不再出現。
 */
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import { t, type I18nKey } from '@/utils/i18n';
import {
  countTwoColumnHintSearch,
  createChromeOnboardingStore,
  markTwoColumnHintDone,
  MAX_TWO_COLUMN_HINT_SEARCHES,
  NO_ONBOARDING,
  shouldOfferTwoColumn,
  type OnboardingState,
  type OnboardingStore,
} from '@/utils/onboarding';
import type { Preferences, PreferencesModule } from '@/utils/preferences';
import { queryPageFrame } from '@/utils/trade-page-dom';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';
import { resolveTwoColumnGeometry } from '@/utils/two-column-layout';

export const TWO_COLUMN_HINT_CLASS = 'poexd-two-column-hint';
const STYLE_ID = 'poexd-two-column-hint-style';

/** 結果資料送達後，等官方把結果列畫出來的重試次數與間隔 */
const RENDER_RETRIES = 20;
const RENDER_RETRY_MS = 100;

const HINT_STYLES = `
  .${TWO_COLUMN_HINT_CLASS} {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin: 0;
    padding: 8px 12px;
    border: 1px solid oklch(0.34 0.018 78);
    background: oklch(0.215 0.009 78);
    color: oklch(0.92 0.03 82);
    font-family: Verdana, Arial, Helvetica, sans-serif;
    font-size: 13px;
    line-height: 1.4;
  }
  .${TWO_COLUMN_HINT_CLASS} > div {
    display: flex;
    gap: 8px;
  }
  .${TWO_COLUMN_HINT_CLASS} button {
    min-height: 28px;
    padding: 4px 12px;
    border: 1px solid oklch(0.42 0.025 78);
    border-radius: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .${TWO_COLUMN_HINT_CLASS} button:first-child {
    border-color: oklch(0.62 0.09 78);
    background: oklch(0.34 0.055 72);
  }
  .${TWO_COLUMN_HINT_CLASS} button:hover {
    border-color: oklch(0.72 0.09 80);
  }
  .${TWO_COLUMN_HINT_CLASS} button:focus-visible {
    outline: 2px solid oklch(0.72 0.09 80);
    outline-offset: 1px;
  }
`;

export interface TwoColumnHintOptions {
  preferences: Pick<PreferencesModule, 'read' | 'update'>;
  doc?: Document;
  store?: OnboardingStore;
  /** 官方頁框目前的可用寬度 */
  getContentWidth?: () => number;
}

type HintAction = 'try' | 'decline' | 'keep' | 'hideHeader' | 'restore';

const PHASES = {
  offer: {
    text: 'onboarding.twoColumn.offer',
    actions: [
      ['try', 'onboarding.twoColumn.try'],
      ['decline', 'onboarding.twoColumn.decline'],
    ],
  },
  applied: {
    text: 'onboarding.twoColumn.applied',
    actions: [
      ['keep', 'onboarding.twoColumn.keep'],
      ['hideHeader', 'onboarding.twoColumn.hideHeader'],
      ['restore', 'onboarding.twoColumn.restore'],
    ],
  },
  headerHidden: {
    text: 'onboarding.twoColumn.headerHidden',
    actions: [
      ['keep', 'onboarding.twoColumn.keep'],
      ['restore', 'onboarding.twoColumn.restore'],
    ],
  },
} as const satisfies Record<
  string,
  { text: I18nKey; actions: readonly (readonly [HintAction, I18nKey])[] }
>;

export interface TwoColumnHint {
  /** 偏好改變後重新判斷要不要提示 */
  refresh(): void;
  dispose(): void;
}

export function installTwoColumnHint(options: TwoColumnHintOptions): TwoColumnHint {
  const { preferences, doc = document, store = createChromeOnboardingStore() } = options;
  const getContentWidth =
    options.getContentWidth ?? (() => queryPageFrame(doc)?.getBoundingClientRect().width ?? 0);

  let state: OnboardingState = NO_ONBOARDING;
  let phase: keyof typeof PHASES | 'done' = 'offer';
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  /** 目前這次搜尋已計入提示次數；計滿的那一次仍顯示到下次搜尋 */
  let isSearchCounted = false;
  /** 試用後「保留／還原」看過幾次搜尋；和提示一樣到上限仍沒回答就收起，視為保留 */
  let appliedSearches = 0;
  /** 提示已依目前這次搜尋畫好；載入更多結果時不必重算版面與重建按鈕 */
  let isHintCurrent = false;
  /** 側邊欄回報收合前先當作展開，免得和首次使用卡片同時出現 */
  let isSidebarOpen = true;

  const findHint = () => doc.querySelector<HTMLElement>(`.${TWO_COLUMN_HINT_CLASS}`);

  /** 首次使用卡片正顯示在側邊欄時先不提示，不同時問兩件事 */
  const canOffer = () => {
    if (state.twoColumnHintDone || (state.tourPending && isSidebarOpen)) return false;
    if (!isSearchCounted && !shouldOfferTwoColumn(state)) return false;
    const snapshot = preferences.read();
    if (snapshot.enableTwoColumnLayout) return false;
    return resolveTwoColumnGeometry({
      enabled: true,
      pageRole: 'normal',
      pathname: doc.defaultView?.location.pathname ?? '',
      contentWidth: getContentWidth(),
      preferredFilterWidth: snapshot.twoColumnFilterWidth,
      maxWidth: snapshot.twoColumnMaxWidth,
      filtersCollapsed: false,
    }).active;
  };

  const updateState = (mutate: (current: OnboardingState) => OnboardingState) => {
    void store.update(mutate).catch((error) => console.error('[PoeXD] 無法記錄雙欄提示:', error));
  };

  const updateLayout = async (patch: Partial<Preferences>): Promise<boolean> => {
    const outcome = await preferences.update(patch);
    if (!outcome.ok) console.error('[PoeXD] 無法切換雙欄或頂部:', outcome.error);
    return outcome.ok;
  };

  const act = async (action: HintAction) => {
    if (action === 'try') {
      phase = 'applied';
      appliedSearches = 1;
      if (await updateLayout({ enableTwoColumnLayout: true })) updateState(markTwoColumnHintDone);
      else phase = 'offer';
      render();
      return;
    }
    if (action === 'hideHeader') {
      if (!(await updateLayout({ enableAutoHideOfficialHeader: true })) || disposed) return;
      phase = 'headerHidden';
      appliedSearches = 1;
      render();
      return;
    }
    if (action === 'decline') {
      updateState(markTwoColumnHintDone);
      dispatchPoeEvent('poexd-toast', { message: t('onboarding.twoColumn.declined') });
    }
    if (action === 'restore') {
      // 頂部只還原在這裡收起的；原本就收起的不動
      const patch: Partial<Preferences> = {
        enableTwoColumnLayout: false,
        ...(phase === 'headerHidden' ? { enableAutoHideOfficialHeader: false } : {}),
      };
      if (!(await updateLayout(patch))) return;
    }
    phase = 'done';
    render();
  };

  /** 依目前階段重畫；回傳 false 代表該顯示但官方結果還沒畫出來 */
  const render = (): boolean => {
    if (disposed) return true;
    if (phase === 'done' || (phase === 'offer' && !canOffer())) {
      findHint()?.remove();
      return true;
    }
    const root = doc.querySelector(TRADE_RESULTS_SELECTOR);
    const heading = root?.querySelector('.row.row-total');
    if (!heading || !root?.querySelector('.resultset .row')) return false;

    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = HINT_STYLES;
      doc.head.append(style);
    }
    const { text, actions } = PHASES[phase];
    const isHeaderHidden = preferences.read().enableAutoHideOfficialHeader;
    const hint = findHint() ?? doc.createElement('div');
    hint.className = TWO_COLUMN_HINT_CLASS;
    hint.setAttribute('role', 'status');
    const message = doc.createElement('span');
    message.textContent = t(text);
    const buttons = doc.createElement('div');
    buttons.append(
      ...actions.flatMap(([action, label]) => {
        if (action === 'hideHeader' && isHeaderHidden) return [];
        const button = doc.createElement('button');
        button.type = 'button';
        button.dataset.twoColumnHint = action;
        button.textContent = t(label);
        button.addEventListener('click', () => void act(action));
        return [button];
      }),
    );
    hint.replaceChildren(message, buttons);
    if (!hint.isConnected) heading.after(hint);
    isHintCurrent = true;
    countSearchWhenSeen();
    return true;
  };

  /** 在背景分頁畫出來的不算看過，切到這個分頁才計次 */
  const countSearchWhenSeen = () => {
    if (isSearchCounted || !findHint()) return;
    if (doc.visibilityState === 'hidden') return;
    isSearchCounted = true;
    if (phase === 'offer') updateState(countTwoColumnHintSearch);
    else appliedSearches += 1;
  };

  const renderWhenReady = (retries = RENDER_RETRIES) => {
    clearTimeout(retryTimer);
    if (render() || retries <= 0) return;
    retryTimer = setTimeout(() => renderWhenReady(retries - 1), RENDER_RETRY_MS);
  };

  /** 使用者自己開過雙欄就不必再介紹，之後關掉也不提示 */
  const skipIfUsed = () => {
    if (phase !== 'offer' || state === NO_ONBOARDING || state.twoColumnHintDone) return;
    if (!preferences.read().enableTwoColumnLayout) return;
    phase = 'done';
    updateState(markTwoColumnHintDone);
  };

  const applyState = (next: OnboardingState) => {
    if (disposed) return;
    state = next;
    skipIfUsed();
    renderWhenReady();
  };

  // 最先訂閱：儲存空間可能拋錯，這時還沒有其他監聽要清理
  const stopStore = store.subscribe(applyState);
  doc.addEventListener('visibilitychange', countSearchWhenSeen);
  const cleanups = [
    stopStore,
    () => doc.removeEventListener('visibilitychange', countSearchWhenSeen),
    listenPoeEvent('poexd-fetch-response', () => {
      // 官方可能重畫結果標題而連提示一起移除，這時要補回來
      if (!isHintCurrent || !findHint()) renderWhenReady();
    }),
    listenPoeEvent('poexd-search-result-summary', () => {
      isSearchCounted = false;
      isHintCurrent = false;
      if (appliedSearches < MAX_TWO_COLUMN_HINT_SEARCHES) return;
      phase = 'done';
      findHint()?.remove();
    }),
    listenPoeEvent('poexd-sidebar-collapsed-changed', (collapsed) => {
      isSidebarOpen = !collapsed;
      renderWhenReady();
    }),
    // 官方清空結果時提示不能獨自留著；有新結果再顯示
    listenPoeEvent('poexd-results-cleared', () => {
      clearTimeout(retryTimer);
      findHint()?.remove();
    }),
  ];
  void store
    .read()
    .then(applyState)
    .catch((error) => console.error('[PoeXD] 無法讀取雙欄提示狀態:', error));

  return {
    refresh() {
      // 使用者自己關掉雙欄時，「保留／還原」就不再適用
      if (phase !== 'offer' && !preferences.read().enableTwoColumnLayout) phase = 'done';
      skipIfUsed();
      renderWhenReady();
    },
    dispose() {
      disposed = true;
      clearTimeout(retryTimer);
      cleanups.forEach((cleanup) => cleanup());
      findHint()?.remove();
      doc.getElementById(STYLE_ID)?.remove();
    },
  };
}
