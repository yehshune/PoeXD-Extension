<script setup lang="ts">
/**
 * 遊戲資料更新（Data Update，ADR-0022）的設定：開關、每個批次目前使用的資料來源、
 * 「立即檢查」與「還原內建資料」。狀態向背景查詢，切換開關由設定頁的 Preference 流程儲存。
 */
import { computed, onMounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { t } from '@/utils/i18n';
import { extensionMessaging } from '@/utils/extension-protocol';
import type { BatchStatus } from '@/utils/data-update';
import type { DataUpdateStatusReport } from '@/utils/data-update-background';
import SettingsRow from './SettingsRow.vue';

const props = defineProps<{ enabled: boolean }>();
const emit = defineEmits<{ 'update:enabled': [value: boolean] }>();

type Busy = 'idle' | 'checking' | 'resetting';

const batches = ref<BatchStatus[]>([]);
const busy = ref<Busy>('idle');
const failed = ref(false);

const GAME_LABEL_KEYS = {
  'poe1/game': 'settings.dataUpdate.game.poe1',
  'poe2/game': 'settings.dataUpdate.game.poe2',
} as const;

function formatDate(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
}

function describe(batch: BatchStatus): string {
  const source =
    batch.source === 'update'
      ? t('settings.dataUpdate.source.update')
      : t('settings.dataUpdate.source.bundled');
  const details = [batch.patch, formatDate(batch.builtAt)].filter(Boolean).join(' · ');
  return details ? `${source}（${details}）` : source;
}

const needsExtensionUpdate = computed(() =>
  batches.value.some((batch) => batch.needsExtensionUpdate),
);
const hasUpdate = computed(() => batches.value.some((batch) => batch.source === 'update'));

async function run(
  action: 'dataUpdate:status' | 'dataUpdate:checkNow' | 'dataUpdate:reset',
  state: Busy,
) {
  busy.value = state;
  failed.value = false;
  try {
    const report: DataUpdateStatusReport | undefined = await extensionMessaging.sendMessage(action);
    batches.value = Array.isArray(report?.batches) ? report.batches : [];
  } catch {
    failed.value = true;
  } finally {
    busy.value = 'idle';
  }
}

onMounted(() => void run('dataUpdate:status', 'idle'));
// 關閉時直接要求重設並用它回傳的狀態，不必等背景收到 Preference 變更
watch(
  () => props.enabled,
  (enabled) =>
    void (enabled ? run('dataUpdate:status', 'idle') : run('dataUpdate:reset', 'resetting')),
);
</script>

<template>
  <div class="flex flex-col gap-[var(--pxd-space-sm)]" data-test="data-update-settings">
    <SettingsRow
      :label="t('settings.dataUpdate.label')"
      :details="t('settings.dataUpdate.tooltip')"
      :keywords="[t('settings.dataUpdate.keywords')]"
      control-id="enable-data-update"
    >
      <template #default="{ describedBy }">
        <Switch
          id="enable-data-update"
          :model-value="props.enabled"
          :aria-describedby="describedBy"
          @update:model-value="(value: boolean) => emit('update:enabled', value)"
        />
      </template>
    </SettingsRow>

    <ul
      v-if="batches.length > 0"
      class="m-0 flex list-none flex-col gap-[var(--pxd-space-xs)] p-0 text-[length:var(--pxd-font-caption)] text-muted-foreground"
      data-test="data-update-batches"
    >
      <li
        v-for="batch in batches"
        :key="batch.batch"
        class="flex justify-between gap-[var(--pxd-space-sm)]"
      >
        <span>{{ t(GAME_LABEL_KEYS[batch.batch]) }}</span>
        <span class="text-right text-foreground">{{ describe(batch) }}</span>
      </li>
    </ul>

    <p
      v-if="needsExtensionUpdate"
      role="status"
      class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground"
      data-test="data-update-needs-extension-update"
    >
      {{ t('settings.dataUpdate.needsExtensionUpdate') }}
    </p>

    <div v-if="props.enabled" class="flex flex-wrap gap-[var(--pxd-space-sm)]">
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-test="data-update-check-btn"
        :disabled="busy !== 'idle'"
        @click="run('dataUpdate:checkNow', 'checking')"
      >
        {{
          busy === 'checking'
            ? t('settings.dataUpdate.checking')
            : t('settings.dataUpdate.checkNow')
        }}
      </Button>
      <Button
        v-if="hasUpdate"
        type="button"
        variant="outline"
        size="sm"
        data-test="data-update-reset-btn"
        :disabled="busy !== 'idle'"
        @click="run('dataUpdate:reset', 'resetting')"
      >
        {{ t('settings.dataUpdate.reset') }}
      </Button>
    </div>

    <p
      v-if="failed"
      role="status"
      class="m-0 rounded-md border border-destructive/40 bg-destructive/10 px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-caption)] text-destructive"
      data-test="data-update-error"
    >
      {{ t('settings.dataUpdate.failed') }}
    </p>
    <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
      {{ t('settings.dataUpdate.reloadHint') }}
    </p>
  </div>
</template>
