/**
 * 第一次有搜尋結果、視窗又夠寬時，在結果標題下方提示一次可以改成雙欄（只有新安裝的使用者）。
 * 試用後同一列改成「保留／還原」；回答過或在其他分頁處理過就不再出現。
 */
import { listenPoeEvent } from '@/utils/event-contracts';
import { t, type I18nKey } from '@/utils/i18n';
import {
  createChromeOnboardingStore,
  markTwoColumnHintSeen,
  NO_ONBOARDING,
  type OnboardingState,
  type OnboardingStore,
} from '@/utils/onboarding';
import type { PreferencesModule } from '@/utils/preferences';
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
  preferences: Pick<PreferencesModule, 'read' | 'update' | 'subscribe'>;
  doc?: Document;
  store?: OnboardingStore;
  /** 官方頁框目前的可用寬度 */
  getContentWidth?: () => number;
}

type HintAction = 'try' | 'decline' | 'keep' | 'restore';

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
      ['restore', 'onboarding.twoColumn.restore'],
    ],
  },
} as const satisfies Record<
  string,
  { text: I18nKey; actions: readonly (readonly [HintAction, I18nKey])[] }
>;

export function installTwoColumnHint(options: TwoColumnHintOptions): () => void {
  const { preferences, doc = document, store = createChromeOnboardingStore() } = options;
  const getContentWidth =
    options.getContentWidth ?? (() => queryPageFrame(doc)?.getBoundingClientRect().width ?? 0);

  let state: OnboardingState = NO_ONBOARDING;
  let phase: keyof typeof PHASES | 'done' = 'offer';
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const findHint = () => doc.querySelector<HTMLElement>(`.${TWO_COLUMN_HINT_CLASS}`);

  /** 首次使用卡片結束後才提示，不同時問兩件事 */
  const canOffer = () => {
    if (!state.twoColumnHintPending || state.tourPending) return false;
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

  const markSeen = () => {
    void store
      .update(markTwoColumnHintSeen)
      .catch((error) => console.error('[PoeXD] 無法記錄雙欄提示:', error));
  };

  const setTwoColumn = async (enabled: boolean): Promise<boolean> => {
    const outcome = await preferences.update({ enableTwoColumnLayout: enabled });
    if (!outcome.ok) console.error('[PoeXD] 無法切換雙欄:', outcome.error);
    return outcome.ok;
  };

  const act = async (action: HintAction) => {
    if (action === 'try') {
      phase = 'applied';
      if (await setTwoColumn(true)) markSeen();
      else phase = 'offer';
      render();
      return;
    }
    if (action === 'decline') markSeen();
    if (action === 'restore' && !(await setTwoColumn(false))) return;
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
    const hint = findHint() ?? doc.createElement('div');
    hint.className = TWO_COLUMN_HINT_CLASS;
    hint.setAttribute('role', 'status');
    const message = doc.createElement('span');
    message.textContent = t(text);
    const buttons = doc.createElement('div');
    buttons.append(
      ...actions.map(([action, label]) => {
        const button = doc.createElement('button');
        button.type = 'button';
        button.dataset.twoColumnHint = action;
        button.textContent = t(label);
        button.addEventListener('click', () => void act(action));
        return button;
      }),
    );
    hint.replaceChildren(message, buttons);
    if (!hint.isConnected) heading.after(hint);
    return true;
  };

  const renderWhenReady = (retries = RENDER_RETRIES) => {
    clearTimeout(retryTimer);
    if (render() || retries <= 0) return;
    retryTimer = setTimeout(() => renderWhenReady(retries - 1), RENDER_RETRY_MS);
  };

  /** 使用者自己開過雙欄就不必再介紹，之後關掉也不提示 */
  const skipIfUsed = () => {
    if (phase !== 'offer' || !state.twoColumnHintPending) return;
    if (!preferences.read().enableTwoColumnLayout) return;
    phase = 'done';
    markSeen();
  };

  const applyState = (next: OnboardingState) => {
    if (disposed) return;
    state = next;
    skipIfUsed();
    renderWhenReady();
  };

  const cleanups = [
    listenPoeEvent('poexd-fetch-response', () => renderWhenReady()),
    preferences.subscribe(() => {
      // 使用者自己關掉雙欄時，「保留／還原」就不再適用
      if (phase === 'applied' && !preferences.read().enableTwoColumnLayout) phase = 'done';
      skipIfUsed();
      renderWhenReady();
    }),
    // 官方清空結果時提示不能獨自留著；有新結果再顯示
    listenPoeEvent('poexd-results-cleared', () => {
      clearTimeout(retryTimer);
      findHint()?.remove();
    }),
    store.subscribe(applyState),
  ];
  void store
    .read()
    .then(applyState)
    .catch((error) => console.error('[PoeXD] 無法讀取雙欄提示狀態:', error));

  return () => {
    disposed = true;
    clearTimeout(retryTimer);
    cleanups.forEach((cleanup) => cleanup());
    findHint()?.remove();
    doc.getElementById(STYLE_ID)?.remove();
  };
}
