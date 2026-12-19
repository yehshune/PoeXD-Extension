/**
 * 市集統計的國際服分頁語系篩選：
 * 國際服（`pathofexile.com`、`pathofexile2.com`、`poe*.kakaogames.com`）共用同一個
 * `international` 帳本分區，但不同語系子網域／路徑回傳的官方 history 物品快照語系不同。
 * 依使用者的顯示語言（`displayLocale`）決定允許擷取與輪詢的國際服分頁語系，避免開到其他語系分頁
 * 時把日文、俄文等快照混進帳本。台服與騰訊服為單一語系伺服器，不受此限制。
 */
import {
  KOREAN_TRADE_HOSTS,
  lookupSubdomainLocale,
  resolveDisplayLocale,
  type LocaleResolutionInput,
} from '../locale-resolution';
import { getPreferences } from '../preferences';
import type { DisplayLocalePreference, SupportedLocale } from '../preferences-contract';
import {
  getTradeRealm,
  resolveTradeRealmId,
  supportsPoe2LocalePathPrefixes,
} from '../trade-realms';
import type { LoadPreferences } from './module-switch';

function parseUrl(rawUrl: string | undefined): URL | undefined {
  if (!rawUrl) return undefined;
  try {
    return new URL(rawUrl);
  } catch {
    return undefined;
  }
}

/** 拆出國際服主機在根網域（`pathofexile.com`、`pathofexile2.com`）之前的完整子網域前綴 */
function extractInternationalSubdomain(host: string): string | undefined {
  for (const domain of getTradeRealm('international').wildcardDomains) {
    if (host === domain) return '';
    if (host.endsWith(`.${domain}`)) return host.slice(0, -domain.length - 1);
  }
  return undefined;
}

function resolveInternationalLocaleFromParsed(parsed: URL): SupportedLocale | 'other' | undefined {
  const host = parsed.hostname.trim().toLowerCase();
  if (resolveTradeRealmId(host) !== 'international') return undefined;
  if (KOREAN_TRADE_HOSTS.has(host)) return 'ko';

  const sub = extractInternationalSubdomain(host);
  if (sub === undefined) return 'other';
  if (sub !== '' && sub !== 'www') {
    return lookupSubdomainLocale(sub) ?? 'other';
  }
  if (supportsPoe2LocalePathPrefixes(host)) {
    const firstSegment = parsed.pathname.startsWith('/')
      ? (parsed.pathname.split('/')[1]?.toLowerCase() ?? '')
      : '';
    // 首段不是 `/trade`、`/trade2` 時視為語系前綴（含尚未收錄的官方語系如 `tr`、`pl`）
    if (firstSegment && firstSegment !== 'trade' && firstSegment !== 'trade2') {
      if (firstSegment === 'en') return 'en';
      return lookupSubdomainLocale(firstSegment) ?? 'other';
    }
  }
  return 'en';
}

/**
 * 依顯示語言偏好計算國際服應擷取的官網分頁語系：
 * - 繁中、簡中、英文 → `en`（國際服無官方中文站，中文介面亦需英文快照才能翻譯與分析詞綴）
 * - 其他語系（`ja`、`ko`、`ru` 等）→ 該語系本身
 */
export function expectedInternationalTabLocale(
  preference: DisplayLocalePreference = 'auto',
  input?: LocaleResolutionInput,
): SupportedLocale {
  const resolved = resolveDisplayLocale(preference, { ...input, hostname: '' });
  if (resolved === 'zh-TW' || resolved === 'zh-CN' || resolved === 'en') return 'en';
  return resolved;
}

/**
 * 解析國際服市集分頁網址的語系；非國際服網域或網址無效時回傳 `undefined`。
 * 未知子網域（含多層如 `www.jp.`）或未知 `pathofexile2.com` 語系前綴（如 `tr`、`pl`）一律回傳 `'other'`。
 */
export function resolveInternationalTabLocale(
  rawUrl: string | undefined,
): SupportedLocale | 'other' | undefined {
  const parsed = parseUrl(rawUrl);
  return parsed ? resolveInternationalLocaleFromParsed(parsed) : undefined;
}

/** 該市集分頁是否符合目前顯示語言允許的擷取語系（台服、騰訊服一律允許；國際服須相符） */
export function isTradeTabLocaleAllowed(
  rawUrl: string | undefined,
  preference: DisplayLocalePreference = 'auto',
  input?: LocaleResolutionInput,
): boolean {
  const parsed = parseUrl(rawUrl);
  if (!parsed) return false;
  const realm = resolveTradeRealmId(parsed.hostname);
  if (!realm) return false;
  if (realm !== 'international') return true;
  return (
    resolveInternationalLocaleFromParsed(parsed) ===
    expectedInternationalTabLocale(preference, input)
  );
}

/** 讀取全域 `displayLocale` 偏好；讀不到時退回 `'auto'` */
export async function getMarketAnalyticsDisplayLocale(
  load: LoadPreferences = getPreferences,
): Promise<DisplayLocalePreference> {
  try {
    const outcome = await load('poe1');
    return outcome.ok ? outcome.value.read().displayLocale : 'auto';
  } catch {
    return 'auto';
  }
}
