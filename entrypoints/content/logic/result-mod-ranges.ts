import {
  RESULT_MOD_RANGES_ATTR,
  ensureResultEnhancementStyle,
  removeResultEnhancementStyle,
} from './result-enhancement-styles';

/**
 * 搜尋結果詞綴數值範圍常駐顯示：
 * 透過 `html[data-poexd-result-mod-ranges="on"]` 與集中式樣式表展開官方 `.lc.l .d` 數值範圍，
 * 不動結果列 DOM 也不干擾官方 `.lc.r` 的錨點定位。
 */
export class ResultModRangesAdapter {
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
    ensureResultEnhancementStyle('mod-ranges', this.doc);
    this.doc.documentElement?.setAttribute(RESULT_MOD_RANGES_ATTR, 'on');
  }

  cleanup(): void {
    this.enabled = false;
    this.clear();
  }

  private clear(): void {
    this.doc.documentElement?.removeAttribute(RESULT_MOD_RANGES_ATTR);
    removeResultEnhancementStyle('mod-ranges', this.doc);
  }
}
