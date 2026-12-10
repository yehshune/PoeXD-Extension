<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { getTradeRealm } from '@/utils/trade-realms';
import { t } from '@/utils/i18n';
import type { SalePartition } from '@/utils/market-analytics/sale-record';
import { SALE_POLLING_INTERVALS } from '@/utils/market-analytics/sale-ledger-coordinator';
import type { LedgerManagement } from './useLedgerManagement';
import { formatBytes } from './format';

/** 同步與資料：自動同步、國際服歷史匯率、備份還原、刪除聯盟。以單一容器加細分隔線排成兩欄表單 */
const props = defineProps<{ ledger: LedgerManagement; partition: SalePartition | null }>();

const fileInput = useTemplateRef<HTMLInputElement>('fileInput');

const onToggleAuto = (enabled: boolean) => {
  const current = props.ledger.settings.value;
  if (current) void props.ledger.updateSettings({ ...current, enabled });
};
const onInterval = (value: unknown) => {
  const interval = SALE_POLLING_INTERVALS.find((entry) => String(entry) === value);
  const current = props.ledger.settings.value;
  if (interval && current)
    void props.ledger.updateSettings({ ...current, intervalMinutes: interval });
};
const onFile = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) await props.ledger.importBackup(file);
};
const confirmDelete = () => {
  const partition = props.partition;
  if (!partition) return;
  const message = t('marketAnalytics.settings.deleteLeagueConfirm', {
    league: partition.league,
    realm: t(getTradeRealm(partition.realm).labelKey),
    version: t(
      partition.gameVersion === 'poe2'
        ? 'marketAnalytics.version.poe2'
        : 'marketAnalytics.version.poe1',
    ),
  });
  if (window.confirm(message)) void props.ledger.deleteLeague(partition);
};
const confirmClear = () => {
  if (window.confirm(t('marketAnalytics.settings.clearLedgerConfirm'))) {
    void props.ledger.clearLedger();
  }
};

const ROW =
  'grid grid-cols-[180px_minmax(0,1fr)] items-start gap-[var(--pxd-space-xl)] border-b border-border/60 px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)] last:border-b-0';
const HINT = 'm-0 mt-[2px] text-[length:var(--pxd-font-caption)] text-muted-foreground';
</script>

<template>
  <section data-ma-settings class="border-b border-border bg-muted/10">
    <div :class="ROW">
      <span class="font-medium">{{ t('marketAnalytics.settings.autoSync') }}</span>
      <div>
        <div class="flex items-center gap-[var(--pxd-space-lg)]">
          <Switch
            :model-value="ledger.settings.value?.enabled ?? false"
            :disabled="!ledger.settings.value"
            data-ma-auto-sync
            @update:model-value="onToggleAuto"
          />
          <span class="text-muted-foreground">{{ t('marketAnalytics.settings.interval') }}</span>
          <ToggleGroup
            :model-value="String(ledger.settings.value?.intervalMinutes ?? 30)"
            type="single"
            variant="outline"
            size="sm"
            :disabled="!ledger.settings.value?.enabled"
            @update:model-value="onInterval"
          >
            <ToggleGroupItem
              v-for="interval in SALE_POLLING_INTERVALS"
              :key="interval"
              :value="String(interval)"
            >
              {{ t('marketAnalytics.settings.intervalMinutes', { minutes: interval }) }}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <p :class="HINT">{{ t('marketAnalytics.settings.autoSyncHint') }}</p>
      </div>
    </div>
    <div :class="ROW">
      <span class="font-medium">{{ t('marketAnalytics.settings.historicalRates') }}</span>
      <div>
        <Button
          v-if="!ledger.hasHistoricalPermission.value"
          variant="outline"
          size="sm"
          data-ma-grant-rates
          @click="ledger.grantHistoricalRates()"
        >
          {{ t('marketAnalytics.settings.historicalRatesGrant') }}
        </Button>
        <span v-else class="text-primary">{{
          t('marketAnalytics.settings.historicalRatesGranted')
        }}</span>
        <p :class="HINT">{{ t('marketAnalytics.settings.historicalRatesHint') }}</p>
      </div>
    </div>
    <div :class="ROW">
      <span class="font-medium">{{ t('marketAnalytics.settings.backup') }}</span>
      <div>
        <div class="flex items-center gap-[var(--pxd-space-sm)]">
          <Button variant="outline" size="sm" data-ma-export-backup @click="ledger.exportBackup()">
            {{ t('marketAnalytics.settings.backupExport') }}
          </Button>
          <Button variant="outline" size="sm" data-ma-import-backup @click="fileInput?.click()">
            {{ t('marketAnalytics.settings.backupImport') }}
          </Button>
          <input
            ref="fileInput"
            type="file"
            accept="application/json,.json"
            class="hidden"
            @change="onFile"
          />
          <span
            v-if="ledger.usageBytes.value !== null"
            class="ml-[var(--pxd-space-md)] text-muted-foreground"
          >
            {{
              t('marketAnalytics.settings.usage', { size: formatBytes(ledger.usageBytes.value) })
            }}
          </span>
        </div>
        <p :class="HINT">{{ t('marketAnalytics.settings.backupHint') }}</p>
      </div>
    </div>
    <div v-if="partition" :class="ROW">
      <span class="font-medium">{{ partition.league }}</span>
      <div>
        <Button variant="destructive" size="sm" data-ma-delete-league @click="confirmDelete">
          {{ t('marketAnalytics.settings.deleteLeague') }}
        </Button>
      </div>
    </div>
    <div :class="ROW">
      <span class="font-medium">{{ t('marketAnalytics.settings.clearLedgerLabel') }}</span>
      <div>
        <Button variant="destructive" size="sm" data-ma-clear-ledger @click="confirmClear">
          {{ t('marketAnalytics.settings.clearLedger') }}
        </Button>
      </div>
    </div>
  </section>
</template>
