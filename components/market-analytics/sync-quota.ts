/**
 * 標題列的同步額度狀態：把帳號限速狀態整理成使用者看得懂的一種情況。
 * 官方交易紀錄的帳號額度很嚴（3 小時 15 次，和使用者自己瀏覽交易紀錄頁共用），所以
 * 「被鎖」「額度用完」「快用完」要分開講，並告訴使用者何時恢復。
 */
import {
  AUTO_SYNC_MIN_REMAINING,
  MANUAL_SYNC_MIN_REMAINING,
  decideRateLimit,
} from '@/utils/market-analytics/rate-limit';
import type { SaleLedgerStatus } from '@/utils/market-analytics/sale-ledger-coordinator';

export type SyncQuotaView =
  /** 還沒看過官方回應，不知道剩多少 */
  | { readonly kind: 'unknown'; readonly manualAllowed: true }
  /** 官方懲罰或 429 冷卻中，任何請求都會被拒 */
  | { readonly kind: 'locked'; readonly until: number; readonly manualAllowed: false }
  /** 剩下的次數不夠「立即同步」使用（保留最後一次給使用者自己瀏覽） */
  | {
      readonly kind: 'exhausted';
      readonly remaining: number;
      readonly limit: number;
      readonly until?: number;
      readonly manualAllowed: false;
    }
  /** 還能手動同步，但已低到自動同步會暫停 */
  | {
      readonly kind: 'low';
      readonly remaining: number;
      readonly limit: number;
      readonly autoPausedUntil?: number;
      readonly manualAllowed: true;
    }
  | {
      readonly kind: 'ok';
      readonly remaining: number;
      readonly limit: number;
      readonly manualAllowed: true;
    };

export function describeSyncQuota(
  status: SaleLedgerStatus | null | undefined,
  now: number,
): SyncQuotaView {
  const state = status?.rateLimit;
  const manual = decideRateLimit(state, now, MANUAL_SYNC_MIN_REMAINING);
  if (!manual.allowed && manual.reason === 'locked' && manual.retryAt !== undefined) {
    return { kind: 'locked', until: manual.retryAt, manualAllowed: false };
  }
  const expired = state?.resetAt !== undefined && state.resetAt <= now;
  if (!state || expired || state.remaining === undefined || state.limit === undefined) {
    return { kind: 'unknown', manualAllowed: true };
  }
  const { remaining, limit } = state;
  if (!manual.allowed) {
    return {
      kind: 'exhausted',
      remaining,
      limit,
      ...(manual.retryAt !== undefined ? { until: manual.retryAt } : {}),
      manualAllowed: false,
    };
  }
  const auto = decideRateLimit(state, now, AUTO_SYNC_MIN_REMAINING);
  if (!auto.allowed) {
    return {
      kind: 'low',
      remaining,
      limit,
      ...(auto.retryAt !== undefined ? { autoPausedUntil: auto.retryAt } : {}),
      manualAllowed: true,
    };
  }
  return { kind: 'ok', remaining, limit, manualAllowed: true };
}
