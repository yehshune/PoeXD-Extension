import { toValue, type MaybeRefOrGetter } from 'vue';
import type { ModGroup, ModTier } from '../types';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import {
  resolveFallbackQueryForUnmatchedMod,
  resolveFallbackQuerySync,
} from '@/utils/affix-lexicon';
import { resolvePageLocale } from '@/utils/locale-resolution';
import { readMarketDropdownLocale } from '@/utils/market-translation';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';

export interface UseSearchBoxFallbackOptions {
  version: PoeVersion;
  targetGroupIndex: MaybeRefOrGetter<number>;
  selectedType: MaybeRefOrGetter<string>;
}

type FallbackSource = Pick<ModTier, 'key' | 'displayKey' | 'displayTemplate' | 'ids'>;

const splitLines = (text?: string) => text?.split('|||||').map((line) => line.trim()) ?? [];

/** 沒有官方 ID 的詞綴無法直接加入，改把詞綴文字填進官方搜尋框並關閉面板。 */
export function useSearchBoxFallback({
  version,
  targetGroupIndex,
  selectedType,
}: UseSearchBoxFallbackOptions) {
  const fillLine = async (source: FallbackSource, matchKey: string) => {
    // 依網站語系 (pageLocale) 帶入；市集漢化只顯示中文時改用翻譯語系
    const dropdownLocale = readMarketDropdownLocale(document);
    const localeInput = dropdownLocale
      ? { hostname: window.location.hostname, htmlLang: dropdownLocale }
      : undefined;
    const query =
      resolveFallbackQuerySync(version, source, matchKey, localeInput) ??
      (await resolveFallbackQueryForUnmatchedMod(version, source, matchKey, localeInput));
    dispatchPoeEvent('poexd-add-stat-filter', {
      statId: null,
      fallbackQuery: query,
      groupIndex: toValue(targetGroupIndex),
      category: toValue(selectedType),
    });
    dispatchPoeEvent('poexd-toast', {
      message:
        resolvePageLocale(localeInput) === 'en'
          ? t('filterPane.toast.unmatchedEn', { query })
          : t('filterPane.toast.unmatchedSite', { query }),
      tone: 'default',
      durationMs: 3000,
    });
  };

  /** 複合詞綴只填沒有官方 ID 的子行，有 ID 的子行由勾選加入 */
  const fillSearchBox = (mod: ModGroup, tier?: ModTier) => {
    const source: FallbackSource = tier ?? mod;
    const ids = tier?.ids ?? mod.ids;
    if (ids && ids.length > 1) {
      const keys = splitLines(mod.key);
      const displayKeys = splitLines(source.displayKey);
      const templates = splitLines(source.displayTemplate);
      ids.forEach((statId, index) => {
        const key = keys[index] || keys[0] || '';
        if (statId) return;
        void fillLine(
          { key, displayKey: displayKeys[index], displayTemplate: templates[index] },
          key,
        );
      });
    } else {
      void fillLine(source, mod.key);
    }
    dispatchPoeEvent('poexd-close-affix-modal');
  };

  return { fillSearchBox };
}
