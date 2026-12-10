import { shallowRef } from 'vue';
import { downloadTextFile } from '@/utils/download-file';
import { extensionMessaging } from '@/utils/extension-protocol';
import { loadExtensionJson } from '@/utils/extension-json-cache';
import { callMarketAnalytics } from '@/utils/market-analytics/client';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import {
  loadSaleTextLocalizer,
  UNTRANSLATED_SALE_TEXT,
  type SaleTextLocalizer,
} from '@/utils/market-analytics/sale-text-localizer';
import { getActiveDisplayLocale } from '@/utils/i18n';
import { buildPobItemText, isPobExportableItem } from '@/utils/pob-item-text';
import { loadPobTextLexicon } from '@/utils/pob-text-lexicon';
import { loadStatMatcher, type StatDomain, type StatMatcher } from '@/utils/pob-stat-matcher';
import type { PoeVersion } from '@/utils/trade-context';
import type { SalesAnalyticsHost, SalesToastTone } from './host';
import { normalizeModTemplate, type ModLineParser } from './mod-comparison';

export interface PageToast {
  readonly id: number;
  readonly message: string;
  readonly tone: SalesToastTone;
}

/** 物品 JSON 是擷取當下官方頁面的語系：台服繁中、騰訊服簡中，國際服預設英文 */
function itemLocaleOf(record: SaleRecord): string {
  if (record.realm === 'garena-tw') return 'zh-TW';
  if (record.realm === 'tencent') return 'zh-CN';
  return 'en';
}

const TOAST_DURATION_MS = 3500;
const MATCH_DOMAINS: readonly StatDomain[] = ['explicit', 'implicit', 'crafted', 'enchant'];

/**
 * 詞綴正規化：先用遊戲資料的 stat 比對器（英文模板）把詞綴對到市集 stat 代碼，
 * 讓同一個 stat 的不同寫法歸成一組；對不到（例如繁中、簡中物品文字）時退回把數字換成 # 的句型。
 * 比對器在讀取紀錄前載入，所以解析本身可以保持同步。
 */
function createModLineParser() {
  const matchers = new Map<PoeVersion, Promise<StatMatcher | undefined>>();
  const ready = new Map<PoeVersion, StatMatcher>();

  const ensure = (version: PoeVersion) => {
    let pending = matchers.get(version);
    if (!pending) {
      pending = loadStatMatcher(loadExtensionJson, version).then(
        (matcher) => {
          ready.set(version, matcher);
          return matcher;
        },
        (error: unknown) => {
          console.warn('[MarketAnalytics] 無法載入詞綴資料，改用文字句型比對:', error);
          return undefined;
        },
      );
      matchers.set(version, pending);
    }
    return pending;
  };

  const parse: ModLineParser = (text, version) => {
    const fallback = normalizeModTemplate(text, version);
    const matcher = ready.get(version);
    if (!matcher || !fallback) return fallback;
    for (const domain of MATCH_DOMAINS) {
      const match = matcher.match(text, { preferLocal: false, domain });
      // 網域另外由紀錄的詞綴欄位決定；這裡只取代碼本體，讓同一 stat 歸成一組
      if (match)
        return { id: match.statId.slice(match.statId.indexOf('.') + 1), label: fallback.label };
    }
    return fallback;
  };

  return { ensure, parse };
}

/** 市集統計頁的 SalesAnalyticsHost：帳本經 Background，toast 顯示在頁面右下 */
export function createChromeSalesHost() {
  const toasts = shallowRef<PageToast[]>([]);
  const modLines = createModLineParser();
  const localizers = new Map<string, Promise<SaleTextLocalizer>>();
  let toastSeq = 0;

  const host: SalesAnalyticsHost = {
    listPartitions: () => callMarketAnalytics('listPartitions'),
    async listRecords(partition) {
      const [records] = await Promise.all([
        callMarketAnalytics('listRecords', partition),
        modLines.ensure(partition.gameVersion),
      ]);
      return records;
    },
    loadTextLocalizer(partition) {
      // 台服、騰訊服的物品快照本來就是中文
      if (partition.realm !== 'international') return Promise.resolve(UNTRANSLATED_SALE_TEXT);
      const locale = getActiveDisplayLocale();
      const key = `${partition.gameVersion}|${locale}`;
      let pending = localizers.get(key);
      if (!pending) {
        pending = loadSaleTextLocalizer(loadExtensionJson, {
          version: partition.gameVersion,
          locale,
        });
        // 失敗不快取，下次重新整理時再試
        pending.catch(() => localizers.delete(key));
        localizers.set(key, pending);
      }
      return pending;
    },
    async fetchLiveRates(key) {
      if (key.realm === 'tencent') return undefined;
      const outcome = await extensionMessaging.sendMessage('economy:fetchCurrencyRates', {
        version: key.gameVersion,
        league: key.league,
        realm: key.realm,
      });
      return outcome?.success ? outcome.data : undefined;
    },
    parseModLine: modLines.parse,
    async buildPobText(record) {
      if (!isPobExportableItem(record.item)) return null;
      const locale = itemLocaleOf(record);
      const lexicon =
        locale === 'en'
          ? undefined
          : await loadPobTextLexicon(loadExtensionJson, { version: record.gameVersion, locale });
      return buildPobItemText(record.item, { version: record.gameVersion, lexicon })?.text ?? null;
    },
    copyText: (text) => navigator.clipboard.writeText(text),
    async openSimilarSearch(record) {
      return (
        (await extensionMessaging.sendMessage('marketAnalytics:openSimilar', {
          gameVersion: record.gameVersion,
          realm: record.realm,
          league: record.league,
          item: record.item,
        })) === true
      );
    },
    downloadText: (filename, content, mimeType) =>
      downloadTextFile({ filename, content, mimeType }),
    toast(message, tone = 'default') {
      const id = ++toastSeq;
      toasts.value = [...toasts.value, { id, message, tone }];
      setTimeout(() => {
        toasts.value = toasts.value.filter((toast) => toast.id !== id);
      }, TOAST_DURATION_MS);
    },
    now: () => Date.now(),
  };
  return { host, toasts };
}
