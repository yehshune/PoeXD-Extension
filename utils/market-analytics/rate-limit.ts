/**
 * 官方 Trade history 帳號限速（ADR-0025）：`x-rate-limit-account: 5:60:60,10:600:120,15:10800:3600`
 * 是「最多次數:期間秒:懲罰秒」，`x-rate-limit-account-state` 是「已用次數:期間秒:剩餘懲罰秒」。
 * 這份配額與使用者自己瀏覽 history 頁共用，所以自動輪詢要留足夠餘裕。
 */

export interface RateLimitHeaders {
  /** `x-rate-limit-account` */
  readonly account?: string | null;
  /** `x-rate-limit-account-state` */
  readonly accountState?: string | null;
  /** `retry-after`（秒） */
  readonly retryAfter?: string | null;
}

export interface AccountRateLimitState {
  /** 最長期間（3 小時）規則剩餘可用次數；無法得知時省略 */
  readonly remaining?: number;
  /** 最長期間規則的上限次數 */
  readonly limit?: number;
  /** 這份狀態最晚何時視為重置（擷取時間 + 最長期間） */
  readonly resetAt?: number;
  /** 官方懲罰（或 429）結束時間 */
  readonly blockedUntil?: number;
  readonly observedAt: number;
}

/** 自動輪詢在剩餘次數小於等於此值時停下 */
export const AUTO_SYNC_MIN_REMAINING = 5;
/** 手動「立即同步」保留的最後一次（避免把使用者自己瀏覽 history 的額度用光） */
export const MANUAL_SYNC_MIN_REMAINING = 1;
/** 429 但沒有 `retry-after` 與懲罰秒數時的保守冷卻 */
const DEFAULT_429_COOLDOWN_MS = 60 * 60 * 1000;

interface Rule {
  readonly first: number;
  readonly period: number;
  readonly third: number;
}

function parseRules(header: string | null | undefined): Rule[] {
  if (!header) return [];
  return header.split(',').flatMap((part) => {
    const [first, period, third] = part.trim().split(':').map(Number);
    if (![first, period, third].every((value) => Number.isFinite(value) && value >= 0)) return [];
    return [{ first, period, third }];
  });
}

/** 從回應標頭與狀態碼推出新的限速狀態；沒有任何可用資訊時回傳 undefined */
export function readAccountRateLimit(
  headers: RateLimitHeaders,
  status: number,
  now: number,
): AccountRateLimitState | undefined {
  const limits = parseRules(headers.account);
  const states = parseRules(headers.accountState);
  let remaining: number | undefined;
  let limit: number | undefined;
  let resetAt: number | undefined;
  let blockedUntil: number | undefined;

  const longest = [...limits].sort((a, b) => b.period - a.period)[0];
  if (longest) {
    const used = states.find((state) => state.period === longest.period)?.first;
    limit = longest.first;
    if (used !== undefined) remaining = Math.max(0, longest.first - used);
    resetAt = now + longest.period * 1000;
  }
  const penaltySeconds = Math.max(0, ...states.map((state) => state.third));
  if (penaltySeconds > 0) blockedUntil = now + penaltySeconds * 1000;

  if (status === 429) {
    const retryAfter = Number(headers.retryAfter);
    const cooldown =
      Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : penaltySeconds > 0
          ? penaltySeconds * 1000
          : DEFAULT_429_COOLDOWN_MS;
    blockedUntil = Math.max(blockedUntil ?? 0, now + cooldown);
    remaining = 0;
  }

  if (remaining === undefined && blockedUntil === undefined) return undefined;
  return {
    ...(remaining !== undefined ? { remaining } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(resetAt !== undefined ? { resetAt } : {}),
    ...(blockedUntil !== undefined ? { blockedUntil } : {}),
    observedAt: now,
  };
}

export type RateLimitDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason: 'locked' | 'quota';
      /** 預計可以再試的時間 */
      readonly retryAt?: number;
      readonly remaining?: number;
    };

/** 依目前狀態決定能不能再送一次 history 請求 */
export function decideRateLimit(
  state: AccountRateLimitState | undefined,
  now: number,
  minRemaining: number,
): RateLimitDecision {
  if (!state) return { allowed: true };
  if (state.blockedUntil !== undefined && state.blockedUntil > now) {
    return { allowed: false, reason: 'locked', retryAt: state.blockedUntil };
  }
  // 超過最長期間後，之前用掉的次數都已經回補
  const expired = state.resetAt !== undefined && state.resetAt <= now;
  if (!expired && state.remaining !== undefined && state.remaining <= minRemaining) {
    return {
      allowed: false,
      reason: 'quota',
      remaining: state.remaining,
      ...(state.resetAt !== undefined ? { retryAt: state.resetAt } : {}),
    };
  }
  return { allowed: true };
}
