<script setup lang="ts">
import { Trash2 } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';
import type { LeagueKey, SalePartition } from '@/utils/market-analytics/sale-record';
import { accountLabel, formatMegabytes, sourceLabel } from './format';
import type { StoredAccount, StoredLeague, StoredSource } from './ledger-storage';

/**
 * 已存資料：列出帳本裡所有版本、聯盟與帳號各存了幾筆售出、占多少 MB，可以刪除整個聯盟（所有帳號）或單一帳號。
 * 刪除前一律確認；確認後交給父層執行。
 */
const { stored } = defineProps<{ stored: readonly StoredSource[] }>();
const emit = defineEmits<{
  deleteLeague: [league: LeagueKey];
  deletePartition: [partition: SalePartition];
}>();

const confirmLeague = (source: StoredSource, entry: StoredLeague) => {
  const message = t('marketAnalytics.settings.deleteLeagueConfirm', {
    league: entry.league.league,
    source: sourceLabel(source),
    count: entry.count,
  });
  if (window.confirm(message)) emit('deleteLeague', entry.league);
};
const confirmAccount = (source: StoredSource, entry: StoredAccount) => {
  const message = t('marketAnalytics.settings.deleteAccountConfirm', {
    account: accountLabel(entry.partition.account),
    league: entry.partition.league,
    source: sourceLabel(source),
    count: entry.count,
  });
  if (window.confirm(message)) emit('deletePartition', entry.partition);
};

/** 「12 筆 · 0.34 MB」；大小還沒量到時只顯示筆數 */
const amountText = (entry: Pick<StoredAccount, 'count' | 'bytes'>) =>
  [
    t('marketAnalytics.settings.storedCount', { count: entry.count }),
    ...(entry.bytes === undefined ? [] : [formatMegabytes(entry.bytes)]),
  ].join(' · ');

const COUNT = 'shrink-0 tabular-nums text-muted-foreground';
</script>

<template>
  <p
    v-if="stored.length === 0"
    data-ma-stored-empty
    class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground"
  >
    {{ t('marketAnalytics.settings.storedEmpty') }}
  </p>
  <div
    v-for="source in stored"
    :key="source.key"
    data-ma-stored-source
    class="flex flex-col gap-[var(--pxd-space-xs)]"
  >
    <div class="flex items-center justify-between gap-[var(--pxd-space-md)]">
      <span class="font-medium">{{ sourceLabel(source) }}</span>
      <span :class="COUNT" data-ma-stored-amount>{{ amountText(source) }}</span>
    </div>
    <ul class="m-0 flex list-none flex-col p-0">
      <li
        v-for="entry in source.leagues"
        :key="entry.key"
        data-ma-stored-league
        class="border-t border-border/60 py-[var(--pxd-space-xs)]"
      >
        <div class="flex items-center gap-[var(--pxd-space-sm)]">
          <span class="min-w-0 flex-1 truncate" :title="entry.league.league">{{
            entry.league.league
          }}</span>
          <span :class="COUNT" data-ma-stored-amount>{{ amountText(entry) }}</span>
          <Button
            variant="ghost-destructive"
            size="icon-sm"
            :aria-label="
              t('marketAnalytics.settings.deleteLeague', { league: entry.league.league })
            "
            :title="t('marketAnalytics.settings.deleteLeague', { league: entry.league.league })"
            data-ma-delete-league
            @click="confirmLeague(source, entry)"
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
        <ul class="m-0 flex list-none flex-col p-0 pl-[var(--pxd-space-lg)]">
          <li
            v-for="account in entry.accounts"
            :key="account.partition.account"
            data-ma-stored-account
            class="flex items-center gap-[var(--pxd-space-sm)] text-muted-foreground"
          >
            <span class="min-w-0 flex-1 truncate" :title="accountLabel(account.partition.account)">
              {{ accountLabel(account.partition.account) }}
            </span>
            <span :class="COUNT" data-ma-stored-amount>{{ amountText(account) }}</span>
            <Button
              variant="ghost-destructive"
              size="icon-sm"
              :aria-label="
                t('marketAnalytics.settings.deleteAccount', {
                  account: accountLabel(account.partition.account),
                })
              "
              :title="
                t('marketAnalytics.settings.deleteAccount', {
                  account: accountLabel(account.partition.account),
                })
              "
              data-ma-delete-account
              @click="confirmAccount(source, account)"
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </li>
        </ul>
      </li>
    </ul>
  </div>
</template>
