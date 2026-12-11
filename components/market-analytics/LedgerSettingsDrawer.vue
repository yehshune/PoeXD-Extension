<script setup lang="ts">
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { t } from '@/utils/i18n';
import type { SalePartition } from '@/utils/market-analytics/sale-record';
import LedgerSettingsPanel from './LedgerSettingsPanel.vue';
import type { LedgerManagement } from './useLedgerManagement';

/** 同步與資料的設定抽屜：從右側滑出、背景變暗，與分析內容明確分開 */
defineProps<{ ledger: LedgerManagement; partition: SalePartition | null }>();
const open = defineModel<boolean>('open', { required: true });
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      placement="inset"
      data-ma-settings-drawer
      class="inset-y-0 right-0 flex h-full w-[440px] max-w-[calc(100vw-48px)] pxd-scrollbar flex-col gap-0 overflow-y-auto rounded-none border-0 border-l p-0 px-[var(--pxd-space-xl)] data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
      overlay-class="bg-black/50"
    >
      <header class="border-b border-border py-[var(--pxd-space-xl)] pr-[var(--pxd-space-2xl)]">
        <DialogTitle class="m-0 text-[length:var(--pxd-font-section-title)] font-semibold">
          {{ t('marketAnalytics.settings.title') }}
        </DialogTitle>
        <DialogDescription
          class="m-0 mt-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
        >
          {{ t('marketAnalytics.privacyNote') }}
        </DialogDescription>
      </header>
      <LedgerSettingsPanel :ledger="ledger" :partition="partition" />
    </DialogContent>
  </Dialog>
</template>
