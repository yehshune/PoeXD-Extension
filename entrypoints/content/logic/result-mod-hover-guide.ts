import {
  RESULT_MOD_HOVER_GUIDE_ATTR,
  ensureResultEnhancementStyle,
  removeResultEnhancementStyle,
} from './result-enhancement-styles';

/**
 * 搜尋結果懸停詞綴橫向對齊高亮：
 * 透過 `html[data-poexd-result-mod-hover-guide="on"]` 與集中式樣式表在懸停 `.item-mod` 時顯示
 * 柔和橫帶與左側暖金指示線，不動結果列 DOM、零版面抖動，方便從左側詞綴橫向對齊右側階級與快捷按鈕。
 */
export class ResultModHoverGuideAdapter {
  private enabled = false;

  constructor(private readonly doc: Document) {}

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) {
      this.apply();
    } else {
      this.clear();
    }
  }

  apply(): void {
    if (!this.enabled) return;
    ensureResultEnhancementStyle('mod-hover-guide', this.doc);
    this.doc.documentElement?.setAttribute(RESULT_MOD_HOVER_GUIDE_ATTR, 'on');
  }

  cleanup(): void {
    this.enabled = false;
    this.clear();
  }

  private clear(): void {
    this.doc.documentElement?.removeAttribute(RESULT_MOD_HOVER_GUIDE_ATTR);
    removeResultEnhancementStyle('mod-hover-guide', this.doc);
  }
}
