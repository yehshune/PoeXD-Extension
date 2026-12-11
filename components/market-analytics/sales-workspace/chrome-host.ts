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
import { isModsTiersArtifact, type ModsTiersArtifact } from '@/utils/affix-lexicon';
import { modTypesForTradeCategory } from '@/utils/official-category-resolver';
import { loadStatMatcher, type StatDomain, type StatMatcher } from '@/utils/pob-stat-matcher';
import { categoryOfTradeItem } from '@/utils/similar-item-search/category';
import { createStatTierLookup, type StatTierLookup } from '@/utils/similar-item-search/tier-ladder';
import {
  implicitStatKeysOf,
  indexUniquesByName,
  isUniquesArtifact,
  rollPercent,
  rollRangesOf,
  statKeyOf,
  type EnglishStatMatch,
  type UniqueEntry,
  type UniqueModGroup,
  type UniqueRollRange,
} from '@/utils/market-analytics/unique-rolls';
import { unwrapItemMarkup } from '@/utils/trade-item-mods';
import {
  getLocaleItemsAssetPath,
  getModsTiersAssetPath,
  getUniquesAssetPath,
  type PoeVersion,
} from '@/utils/trade-context';
import type { TradeRealmId } from '@/utils/trade-realms';
import type { SalesAnalyticsHost, SalesToastTone } from './host';
import {
  normalizeModTemplate,
  type ModLineContext,
  type ModLineParser,
  type ModOriginResolver,
  type ModRollResolver,
  type ModTierResolver,
} from './mod-comparison';

export interface PageToast {
  readonly id: number;
  readonly message: string;
  readonly tone: SalesToastTone;
}

type LoadJson = (path: string) => Promise<unknown>;

const TOAST_DURATION_MS = 3500;
const MATCH_DOMAINS: readonly StatDomain[] = ['explicit', 'implicit', 'crafted', 'enchant'];

/** 物品快照文字的語系：台服、騰訊服是中文，國際服是英文 */
const ITEM_TEXT_LOCALE: Readonly<Record<TradeRealmId, string>> = {
  international: 'en',
  'garena-tw': 'zh-TW',
  tencent: 'zh-CN',
};

/**
 * 詞綴正規化：先用遊戲資料的 stat 比對器（依伺服器語系的遊戲句型）把詞綴對到市集 stat 代碼，
 * 讓同一個 stat 的不同寫法歸成一組，並取出數值供階級推算；對不到時退回把數字換成 # 的句型。
 * 比對器在讀取紀錄前載入，所以解析本身可以保持同步。
 */
export function createModLineParser(loadJson: LoadJson = loadExtensionJson) {
  const matchers = new Map<string, Promise<StatMatcher | undefined>>();
  const ready = new Map<string, StatMatcher>();
  const keyOf = (version: PoeVersion, realm: TradeRealmId) =>
    `${version}|${ITEM_TEXT_LOCALE[realm] ?? 'en'}`;

  const ensure = (version: PoeVersion, realm: TradeRealmId) => {
    const key = keyOf(version, realm);
    let pending = matchers.get(key);
    if (!pending) {
      pending = loadStatMatcher(loadJson, version, ITEM_TEXT_LOCALE[realm] ?? 'en').then(
        (matcher) => {
          ready.set(key, matcher);
          return matcher;
        },
        (error: unknown) => {
          console.warn('[MarketAnalytics] 無法載入詞綴資料，改用文字句型比對:', error);
          return undefined;
        },
      );
      matchers.set(key, pending);
    }
    return pending;
  };

  const parse: ModLineParser = (text, context) => {
    const fallback = normalizeModTemplate(text, context);
    const matcher = ready.get(keyOf(context.gameVersion, context.realm));
    if (!matcher || !fallback) return fallback;
    for (const domain of MATCH_DOMAINS) {
      const match = matcher.match(text, {
        preferLocal: context.preferLocal,
        domain,
      });
      // 網域另外由紀錄的詞綴欄位決定；分組只取代碼本體，讓同一 stat 歸成一組
      if (match)
        return {
          id: match.statId.slice(match.statId.indexOf('.') + 1),
          label: fallback.label,
          statId: match.statId,
          ...(match.value !== undefined ? { value: match.value } : {}),
        };
    }
    return fallback;
  };

  return { ensure, parse };
}

/**
 * 非傳奇物品的詞綴階級：依物品圖示判斷市集類別，展開成 `mods-tiers.json` 的基底鍵，
 * 再以數值查一般池的階級表（與找相似的階級表同一套規則）。資料在讀取紀錄前載入。
 */
export function createModTierResolver(loadJson: LoadJson = loadExtensionJson) {
  const artifacts = new Map<PoeVersion, Promise<ModsTiersArtifact | undefined>>();
  const ready = new Map<PoeVersion, ModsTiersArtifact>();
  const lookups = new Map<string, StatTierLookup>();

  const ensure = (version: PoeVersion) => {
    let pending = artifacts.get(version);
    if (!pending) {
      pending = loadJson(getModsTiersAssetPath(version)).then(
        (json) => {
          if (!isModsTiersArtifact(json)) return undefined;
          ready.set(version, json);
          return json;
        },
        (error: unknown) => {
          console.warn('[MarketAnalytics] 無法載入詞綴階級資料，不顯示階級:', error);
          return undefined;
        },
      );
      artifacts.set(version, pending);
    }
    return pending;
  };

  const resolve: ModTierResolver = (record, statId, value) => {
    const version = record.gameVersion;
    const artifact = ready.get(version);
    if (!artifact) return undefined;
    const item = record.item as Record<string, unknown>;
    const category = categoryOfTradeItem(item, version);
    if (!category) return undefined;
    const baseType = typeof item.baseType === 'string' ? item.baseType : undefined;
    const allowedTypes = modTypesForTradeCategory(version, category, baseType);
    const key = `${version}|${[...allowedTypes].sort().join(',')}`;
    let lookup = lookups.get(key);
    if (!lookup) {
      lookup = createStatTierLookup(artifact, allowedTypes);
      lookups.set(key, lookup);
    }
    return lookup(statId, value)?.sourceTier;
  };

  return { ensure, resolve };
}

const itemNamesOf = (json: unknown): readonly unknown[] | undefined => {
  const items =
    typeof json === 'object' && json !== null ? (json as { items?: unknown }).items : undefined;
  return Array.isArray(items) ? items : undefined;
};

/**
 * 中文名稱 → 英文名稱：`items.json` 各語系依索引對齊。同一個中文名稱可能是命運卡、寶石與傳奇
 * （王者之刃＝The King's Blade 與 Kingmaker），所以保留全部候選，查傳奇時再挑出 PoB 有的那個
 */
async function loadEnglishNames(
  loadJson: LoadJson,
  version: PoeVersion,
  locale: string,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const [en, loc] = await Promise.all([
    loadJson(getLocaleItemsAssetPath(version, 'en')).then(itemNamesOf),
    loadJson(getLocaleItemsAssetPath(version, locale)).then(itemNamesOf),
  ]);
  if (!en || !loc || en.length !== loc.length) throw new Error('items.json 索引無法對齊');
  const names = new Map<string, string[]>();
  en.forEach((english, index) => {
    const localized = loc[index];
    if (typeof english !== 'string' || typeof localized !== 'string') return;
    const candidates = names.get(localized);
    if (!candidates) names.set(localized, [english]);
    else if (!candidates.includes(english)) candidates.push(english);
  });
  return names;
}

interface UniqueRollData {
  readonly byName: ReadonlyMap<string, readonly UniqueEntry[]>;
  readonly matcher: StatMatcher;
  /** 台服、騰訊服的物品名稱是中文，要先換回英文才能查 PoB 資料；國際服省略 */
  readonly englishNames?: ReadonlyMap<string, readonly string[]>;
}

/**
 * 傳奇詞綴的擲值：用物品名稱（中文伺服器先換回英文）找 `uniques.json` 的條目，
 * 以英文 stat 比對器把 PoB 詞綴的範圍對到市集代碼，再算出數值落在範圍的幾成。
 * 每件傳奇的範圍在第一次用到時才算，依 Local 代碼偏好分開快取。資料在讀取紀錄前載入。
 */
export function createModRollResolver(loadJson: LoadJson = loadExtensionJson) {
  const pending = new Map<string, Promise<UniqueRollData | undefined>>();
  const ready = new Map<string, UniqueRollData>();
  const rangeCache = new Map<string, readonly UniqueRollRange[]>();
  const implicitCache = new Map<string, ReadonlySet<string> | null>();
  const keyOf = (version: PoeVersion, realm: TradeRealmId) =>
    `${version}|${ITEM_TEXT_LOCALE[realm] ?? 'en'}`;

  const ensure = (version: PoeVersion, realm: TradeRealmId) => {
    const key = keyOf(version, realm);
    let loading = pending.get(key);
    if (!loading) {
      const locale = ITEM_TEXT_LOCALE[realm] ?? 'en';
      loading = Promise.all([
        loadJson(getUniquesAssetPath(version)),
        loadStatMatcher(loadJson, version, 'en'),
        locale === 'en' ? undefined : loadEnglishNames(loadJson, version, locale),
      ]).then(
        ([json, matcher, englishNames]) => {
          if (!isUniquesArtifact(json)) return undefined;
          const data: UniqueRollData = {
            byName: indexUniquesByName(json),
            matcher,
            ...(englishNames ? { englishNames } : {}),
          };
          ready.set(key, data);
          return data;
        },
        (error: unknown) => {
          console.warn('[MarketAnalytics] 無法載入傳奇詞綴範圍，不顯示擲值:', error);
          // 下次讀取紀錄時重試，避免一次讀檔失敗讓整個頁面都沒有擲值
          pending.delete(key);
          return undefined;
        },
      );
      pending.set(key, loading);
    }
    return loading;
  };

  /** 這筆售出的傳奇在 PoB 的條目（中文伺服器先換回英文名稱）；不是已知傳奇時回傳 undefined */
  const lookup = (record: SaleRecord) => {
    const key = keyOf(record.gameVersion, record.realm);
    const data = ready.get(key);
    if (!data) return undefined;
    const item = record.item as Record<string, unknown>;
    const shown = typeof item.name === 'string' ? unwrapItemMarkup(item.name).trim() : '';
    if (!shown) return undefined;
    const english = (data.englishNames ? (data.englishNames.get(shown) ?? []) : [shown])
      .map((name) => name.toLowerCase())
      .find((name) => data.byName.has(name));
    if (!english) return undefined;
    return { data, entries: data.byName.get(english)!, cacheKey: `${key}|${english}` };
  };

  const englishMatch =
    (data: UniqueRollData, context: ModLineContext): EnglishStatMatch =>
    (text, group: UniqueModGroup) => {
      // 固定詞綴的代碼不一定列在市集的 implicit 分類，對不到時改用一般詞綴的句型
      const domains: readonly StatDomain[] =
        group === 'implicit' ? ['implicit', 'explicit'] : ['explicit'];
      for (const statDomain of domains) {
        const match = data.matcher.match(text, {
          preferLocal: context.preferLocal,
          domain: statDomain,
        });
        if (match)
          return {
            statId: match.statId,
            ...(match.value !== undefined ? { value: match.value } : {}),
          };
      }
      return undefined;
    };

  const resolve: ModRollResolver = (record, domain, statId, value, context) => {
    const found = lookup(record);
    if (!found) return undefined;
    const cacheKey = `${found.cacheKey}|${String(context.preferLocal)}`;
    let ranges = rangeCache.get(cacheKey);
    if (!ranges) {
      ranges = rollRangesOf(found.entries, englishMatch(found.data, context));
      rangeCache.set(cacheKey, ranges);
    }
    return rollPercent(ranges, domain === 'implicit' ? 'implicit' : 'explicit', statId, value);
  };

  const originOf: ModOriginResolver = (record, statId, context) => {
    const found = lookup(record);
    if (!found) return undefined;
    const cacheKey = `${found.cacheKey}|${String(context.preferLocal)}`;
    let keys = implicitCache.get(cacheKey);
    if (keys === undefined) {
      keys = implicitStatKeysOf(found.entries, englishMatch(found.data, context)) ?? null;
      implicitCache.set(cacheKey, keys);
    }
    if (!keys) return undefined;
    return keys.has(statKeyOf(statId)) ? 'native' : 'added';
  };

  return { ensure, resolve, originOf };
}

/** 市集統計頁的 SalesAnalyticsHost：帳本經 Background，toast 顯示在頁面右下 */
export function createChromeSalesHost() {
  const toasts = shallowRef<PageToast[]>([]);
  const modLines = createModLineParser();
  const modTiers = createModTierResolver();
  const modRolls = createModRollResolver();
  const localizers = new Map<string, Promise<SaleTextLocalizer>>();
  let toastSeq = 0;

  const host: SalesAnalyticsHost = {
    listPartitions: () => callMarketAnalytics('listPartitions'),
    listSyncSources: () => callMarketAnalytics('listSyncSources'),
    async listRecords(partition) {
      const [records] = await Promise.all([
        callMarketAnalytics('listRecords', partition),
        modLines.ensure(partition.gameVersion, partition.realm),
        modTiers.ensure(partition.gameVersion),
        modRolls.ensure(partition.gameVersion, partition.realm),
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
    resolveModTier: modTiers.resolve,
    resolveModRoll: modRolls.resolve,
    resolveModOrigin: modRolls.originOf,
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
