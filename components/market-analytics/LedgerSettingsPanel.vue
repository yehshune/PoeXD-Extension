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

/** 同步與資料（放在設定抽屜裡）：同步一組、資料一組、刪除一組，每項是標題＋控制項＋說明的直向排列 */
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

const SECTION =
  'flex flex-col gap-[var(--pxd-space-lg)] border-b border-border py-[var(--pxd-space-xl)] last:border-b-0';
const SECTION_TITLE = 'm-0 text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground';
const ITEM = 'flex flex-col gap-[var(--pxd-space-sm)]';
const HINT = 'm-0 text-[length:var(--pxd-font-caption)] text-muted-foreground';
</script>

<template>
  <div data-ma-settings class="flex flex-col">
    <section :class="SECTION">
      <h3 :class="SECTION_TITLE">{{ t('marketAnalytics.settings.groupSync') }}</h3>
      <div :class="ITEM">
        <div class="flex items-center justify-between gap-[var(--pxd-space-md)]">
          <span class="font-medium">{{ t('marketAnalytics.settings.autoSync') }}</span>
          <Switch
            :model-value="ledger.settings.value?.enabled ?? false"
            :disabled="!ledger.settings.value"
            :aria-label="t('marketAnalytics.settings.autoSync')"
            data-ma-auto-sync
            @update:model-value="onToggleAuto"
          />
        </div>
        <div class="flex flex-wrap items-center gap-[var(--pxd-space-md)]">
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
      <div :class="ITEM">
        <div class="flex items-center justify-between gap-[var(--pxd-space-md)]">
          <span class="font-medium">{{ t('marketAnalytics.settings.historicalRates') }}</span>
          <Button
            v-if="!ledger.hasHistoricalPermission.value"
            variant="outline"
            size="sm"
            data-ma-grant-rates
            @click="ledger.grantHistoricalRates()"
          >
            {{ t('marketAnalytics.settings.historicalRatesGrant') }}
          </Button>
          <span v-else class="text-muted-foreground">{{
            t('marketAnalytics.settings.historicalRatesGranted')
          }}</span>
        </div>
        <p :class="HINT">{{ t('marketAnalytics.settings.historicalRatesHint') }}</p>
      </div>
    </section>

    <section :class="SECTION">
      <h3 :class="SECTION_TITLE">{{ t('marketAnalytics.settings.groupData') }}</h3>
      <div :class="ITEM">
        <div class="flex items-center justify-between gap-[var(--pxd-space-md)]">
          <span class="font-medium">{{ t('marketAnalytics.settings.backup') }}</span>
          <span v-if="ledger.usageBytes.value !== null" class="text-muted-foreground tabular-nums">
            {{
              t('marketAnalytics.settings.usage', { size: formatBytes(ledger.usageBytes.value) })
            }}
          </span>
        </div>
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
        </div>
        <p :class="HINT">{{ t('marketAnalytics.settings.backupHint') }}</p>
      </div>
    </section>

    <section :class="SECTION">
      <h3 :class="SECTION_TITLE">{{ t('marketAnalytics.settings.groupDelete') }}</h3>
      <div v-if="partition" class="flex items-center justify-between gap-[var(--pxd-space-md)]">
        <span class="min-w-0 truncate">{{ partition.league }}</span>
        <Button variant="destructive" size="sm" data-ma-delete-league @click="confirmDelete">
          {{ t('marketAnalytics.settings.deleteLeague') }}
        </Button>
      </div>
      <div class="flex items-center justify-between gap-[var(--pxd-space-md)]">
        <span>{{ t('marketAnalytics.settings.clearLedgerLabel') }}</span>
        <Button variant="destructive" size="sm" data-ma-clear-ledger @click="confirmClear">
          {{ t('marketAnalytics.settings.clearLedger') }}
        </Button>
      </div>
    </section>
  </div>
</template>
