import { getActiveUiLocale, t } from '@/utils/i18n';
import { getTradeRealm } from '@/utils/trade-realms';
import { UNIDENTIFIED_ACCOUNT, type SalePartition } from '@/utils/market-analytics/sale-record';
import type { SaleSyncOutcome } from '@/utils/market-analytics/sale-ledger-coordinator';

/** divine 等值的數字部分：小額多留小數，大額取整；遠小於 0.01 時顯示 `<0.01` 而不是 0 */
export function formatDivineValue(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const magnitude = Math.abs(value);
  if (magnitude > 0 && magnitude < 0.01) return `${value < 0 ? '-' : ''}<0.01`;
  const digits = magnitude >= 100 ? 0 : magnitude >= 10 ? 1 : 2;
  return value.toLocaleString(getActiveUiLocale(), {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

/** 純文字的 divine 等值（提示文字、無障礙標籤用；畫面上用 CurrencyAmount 顯示圖示） */
export function formatDivine(value: number | undefined): string {
  const text = formatDivineValue(value);
  return text === '—' ? text : t('marketAnalytics.unit.divine', { value: text });
}

export function formatAmount(value: number): string {
  return value.toLocaleString(getActiveUiLocale(), { maximumFractionDigits: 2 });
}

export function formatDateTime(epochMs: number): string {
  return new Date(epochMs).toLocaleString(getActiveUiLocale(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString(getActiveUiLocale(), {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function accountLabel(account: string): string {
  return account === UNIDENTIFIED_ACCOUNT ? t('marketAnalytics.partition.unidentified') : account;
}

export function partitionLabel(partition: SalePartition): string {
  return t('marketAnalytics.partition.option', {
    league: partition.league,
    realm: t(getTradeRealm(partition.realm).labelKey),
    version: t(
      partition.gameVersion === 'poe2'
        ? 'marketAnalytics.version.poe2'
        : 'marketAnalytics.version.poe1',
    ),
    account: accountLabel(partition.account),
  });
}

export function describeSyncOutcome(outcome: SaleSyncOutcome): {
  message: string;
  tone: 'success' | 'error' | 'default';
} {
  if (outcome.ok) {
    return {
      message: t('marketAnalytics.sync.result.ok', { count: outcome.inserted }),
      tone: 'success',
    };
  }
  switch (outcome.reason) {
    case 'no-tab':
      return { message: t('marketAnalytics.sync.result.noTab'), tone: 'error' };
    case 'busy':
      return { message: t('marketAnalytics.sync.result.busy'), tone: 'default' };
    case 'locked':
      return {
        message: t('marketAnalytics.sync.result.locked', {
          time: outcome.retryAt ? formatTime(outcome.retryAt) : '—',
        }),
        tone: 'error',
      };
    case 'quota':
      return {
        message: t('marketAnalytics.sync.result.quota', { remaining: outcome.remaining ?? 0 }),
        tone: 'error',
      };
    case 'http':
      return {
        message: t('marketAnalytics.sync.result.http', { status: outcome.status ?? 0 }),
        tone: 'error',
      };
  }
}
