<script setup lang="ts">
/** 匯入備份：先列出檔案內容讓使用者選，匯入後在同一個視窗顯示結果 */
import { computed, shallowRef, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type {
  FullBackupCategoryId,
  FullBackupCategoryResult,
  FullBackupInspection,
} from '@/utils/full-backup';
import { t } from '@/utils/i18n';
import { formatAbsoluteTime } from '../economy-status-format';
import BackupCategoryList from './BackupCategoryList.vue';
import { backupCategoryLabel } from './backup-category-labels';

const { inspection, results, importing } = defineProps<{
  /** 有值時開啟視窗 */
  inspection: FullBackupInspection | null;
  results: readonly FullBackupCategoryResult[] | null;
  importing: boolean;
}>();

const emit = defineEmits<{
  import: [selected: readonly FullBackupCategoryId[]];
  close: [];
}>();

const selected = shallowRef<readonly FullBackupCategoryId[]>([]);
watch(
  () => inspection,
  (next) => {
    selected.value = next?.categories.map(({ id }) => id) ?? [];
  },
  { immediate: true },
);

const hasFailure = computed(() => results?.some((result) => result.error !== undefined) === true);
const description = computed(() => {
  if (results) return t(hasFailure.value ? 'backup.result.partial' : 'backup.result.done');
  return inspection?.exportedAt
    ? t('backup.preview.exportedAt', {
        time: formatAbsoluteTime(Date.parse(inspection.exportedAt)),
      })
    : t('backup.preview.description');
});

const SKIP_REASONS = [
  ['duplicate', 'backup.result.duplicate'],
  ['overflow', 'backup.result.overflow'],
  ['legacy', 'backup.result.legacy'],
  ['invalid', 'backup.result.invalid'],
] as const;

function describeResult(result: FullBackupCategoryResult): string {
  const added = t(result.id === 'settings' ? 'backup.result.applied' : 'backup.result.added', {
    count: result.added,
  });
  const skipped = SKIP_REASONS.filter(([field]) => result[field] > 0).map(([field, key]) =>
    t(key, { count: result[field] }),
  );
  return [added, ...skipped].join(' · ');
}
</script>

<template>
  <Dialog :open="inspection !== null" @update:open="!$event && emit('close')">
    <DialogContent
      layer="system"
      data-test="backup-import-dialog"
      class="flex max-h-[calc(100vh-32px)] w-[min(94vw,420px)] max-w-[min(94vw,420px)] flex-col gap-[var(--pxd-space-md)] overflow-y-auto p-[var(--pxd-pane-padding)]"
    >
      <DialogHeader class="shrink-0 pr-[var(--pxd-space-2xl)] text-left">
        <DialogTitle class="text-[length:var(--pxd-font-section-title)] font-bold">
          {{ t('backup.import.label') }}
        </DialogTitle>
        <DialogDescription class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
          {{ description }}
        </DialogDescription>
      </DialogHeader>

      <ul
        v-if="results"
        data-test="backup-import-results"
        role="status"
        class="m-0 flex list-none flex-col gap-[var(--pxd-space-sm)] p-0"
      >
        <li
          v-for="result in results"
          :key="result.id"
          :data-backup-result="result.id"
          class="flex flex-col"
        >
          <span class="text-[length:var(--pxd-font-body)] leading-snug text-foreground">
            {{ backupCategoryLabel(result.id) }}
          </span>
          <span
            class="text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground tabular-nums"
          >
            {{ describeResult(result) }}
          </span>
          <span
            v-if="result.error !== undefined"
            class="break-words text-[length:var(--pxd-font-caption)] leading-[1.45] text-destructive"
          >
            {{ t('backup.result.failed', { message: result.error }) }}
          </span>
        </li>
      </ul>
      <BackupCategoryList
        v-else-if="inspection"
        v-model="selected"
        :categories="inspection.categories"
        :disabled="importing"
        show-effect
      />

      <DialogFooter class="flex items-center justify-end gap-[var(--pxd-space-xs)]">
        <Button
          v-if="results"
          type="button"
          size="sm"
          data-test="backup-import-close"
          @click="emit('close')"
        >
          {{ t('common.close') }}
        </Button>
        <template v-else>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-test="backup-import-cancel"
            :disabled="importing"
            @click="emit('close')"
          >
            {{ t('common.cancel') }}
          </Button>
          <Button
            type="button"
            size="sm"
            data-test="backup-import-confirm"
            :disabled="importing || selected.length === 0"
            @click="emit('import', selected)"
          >
            {{ importing ? t('backup.import.running') : t('common.import') }}
          </Button>
        </template>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
