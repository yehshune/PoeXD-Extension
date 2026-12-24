import type { I18nKey } from '@/utils/i18n';
import type { PageGuideScope, PageGuideTargetId } from './page-guide-targets';

/**
 * 介紹功能時可以直接調整的設定；說明框裡會放對應的控制項（見 PageGuideSetupControls）。
 */
export type PageGuideSetupKind = 'demo-replay' | 'filter-shortcuts' | 'result-features';

/**
 * 步驟顯示後自動播放的示範：
 * affix-selector 示範開啟詞綴面板挑選胸甲與生命詞綴；
 * tier-menu 示範點擊 T 按鈕並展開清單，外框改框住清單。
 */
export type PageGuideStepDemo = 'affix-selector' | 'tier-menu';

/**
 * 只在特定條件下出現的步驟（見 usePageGuide 的 isConditionMet）：
 * trade-search-form 是一般搜尋頁（快捷篩選列只出現在這裡）。
 */
export type PageGuideStepCondition = 'trade-search-form';

/** 結果步驟要顯示示意結果列（PageGuideOfficialResult），值為說明框要列出的功能開關組 */
export type PageGuideDemoFocus = 'actions' | 'mods' | 'price';

export interface PageGuideTourStep {
  id: string;
  /** 不指定時說明框置中，沒有外框高亮 */
  targetId?: PageGuideTargetId;
  /** 覆寫目標所屬的範圍（側欄或官方頁面），決定導覽自動展開或收合側邊欄 */
  scope?: PageGuideScope;
  titleKey: I18nKey;
  bodyKey: I18nKey;
  demoFocus?: PageGuideDemoFocus;
  demo?: PageGuideStepDemo;
  /** 示範播放後外框改指向的位置 */
  demoTargetId?: PageGuideTargetId;
  setup?: PageGuideSetupKind;
  /** 開放直接操作擴充側欄／微縮拉耳，於側欄下方蓋整面無挖洞黑幕封鎖官方頁面 */
  interactive?: 'sidebar';
  when?: PageGuideStepCondition;
}

/** 「工具與資訊」裡可單獨觀看的功能介紹 */
export type PageGuideTourId = 'sidebar' | 'affixes' | 'filter-shortcuts' | 'results';

/**
 * 功能介紹由使用者自己挑，不會自動開始；首次使用要問的設定在 WelcomeCard。
 * 結果列一律用示意結果列說明，不依賴目前頁面有沒有搜尋結果。
 */
export const PAGE_GUIDE_TOURS = Object.freeze<
  Record<PageGuideTourId, readonly PageGuideTourStep[]>
>({
  sidebar: [
    {
      id: 'sidebar',
      targetId: 'sidebar-nav',
      titleKey: 'pageGuide.tour.sidebar.title',
      bodyKey: 'pageGuide.tour.sidebar.body',
    },
    {
      id: 'collapse',
      targetId: 'sidebar-collapse',
      // 進入步驟時直接收合側邊欄，讓使用者實際看到貼邊 20px 微縮拉耳並可直接移入、點擊或上下拖曳
      scope: 'page',
      titleKey: 'pageGuide.tour.collapse.title',
      bodyKey: 'pageGuide.tour.collapse.body',
      interactive: 'sidebar',
    },
  ],
  affixes: [
    {
      id: 'affix-selector',
      targetId: 'affix-selector',
      titleKey: 'pageGuide.tour.affixSelector.title',
      bodyKey: 'pageGuide.tour.affixSelector.body',
      setup: 'demo-replay',
      demo: 'affix-selector',
    },
    {
      id: 'tier',
      targetId: 'tier-trigger',
      titleKey: 'pageGuide.tour.tier.title',
      bodyKey: 'pageGuide.tour.tier.body',
      demo: 'tier-menu',
      demoTargetId: 'tier-menu',
    },
  ],
  'filter-shortcuts': [
    {
      id: 'filter-shortcuts',
      targetId: 'filter-shortcut-bar',
      titleKey: 'pageGuide.tour.filterShortcuts.title',
      bodyKey: 'pageGuide.tour.filterShortcuts.body',
      // 關閉時仍顯示此步，讓使用者直接在說明框開啟快捷篩選列
      setup: 'filter-shortcuts',
      when: 'trade-search-form',
    },
  ],
  results: [
    {
      id: 'result-actions',
      targetId: 'mock-result-actions',
      titleKey: 'pageGuide.tour.resultActions.title',
      bodyKey: 'pageGuide.tour.resultActions.body',
      setup: 'result-features',
      demoFocus: 'actions',
    },
    {
      id: 'result-mods',
      targetId: 'mock-result-mods',
      titleKey: 'pageGuide.tour.resultMods.title',
      bodyKey: 'pageGuide.tour.resultMods.body',
      setup: 'result-features',
      demoFocus: 'mods',
    },
    {
      id: 'result-price',
      targetId: 'mock-result-price',
      titleKey: 'pageGuide.tour.resultPrice.title',
      bodyKey: 'pageGuide.tour.resultPrice.body',
      setup: 'result-features',
      demoFocus: 'price',
    },
  ],
});
