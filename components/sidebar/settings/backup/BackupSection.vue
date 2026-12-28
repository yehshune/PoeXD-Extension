<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { ArchiveRestore, Download, RotateCcw, Upload } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import type { FullBackupCategoryId } from '@/utils/full-backup';
import { t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import SettingsRow from '../SettingsRow.vue';
import SettingsSection from '../SettingsSection.vue';
import { useSettingsSearchQuery } from '../settings-search';
import BackupCategoryList from './BackupCategoryList.vue';
import BackupImportDialog from './BackupImportDialog.vue';
import { useFullBackup } from './useFullBackup';

const { version } = defineProps<{ version: PoeVersion }>();

const {
  categoryIds,
  busy,
  isBusy,
  counts,
  inspection,
  results,
  refreshCounts,
  exportSelected,
  inspectFile,
  importSelected,
  closeImport,
  resetSettings,
} = useFullBackup(version);

const collapsed = shallowRef(true);
const { isSearching } = useSettingsSearchQuery();
// 筆數要讀整份帳本與書籤，展開（或搜尋時自動展開）才讀
watch(
  () => !collapsed.value || isSearching.value,
  (expanded) => {
    if (expanded) void refreshCounts();
  },
);

const selected = shallowRef<readonly FullBackupCategoryId[]>([...categoryIds]);
const exportCategories = computed(() => categoryIds.map((id) => ({ id, count: counts.value[id] })));

const fileInputRef = useTemplateRef<HTMLInputElement>('fileInputRef');
function handleFileSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void inspectFile(file);
}
</script>

<template>
  <SettingsSection
    section-id="tools-backup"
    :title="t('backup.title')"
    :icon="ArchiveRestore"
    :collapsed="collapsed"
    @toggle-collapse="collapsed = !collapsed"
  >
    <SettingsRow
      :label="t('backup.export.label')"
      :details="t('backup.export.details')"
      :keywords="[t('backup.keywords')]"
      layout="stack"
    >
      <div class="flex flex-col gap-[var(--pxd-space-sm)]">
        <BackupCategoryList v-model="selected" :categories="exportCategories" :disabled="isBusy" />
        <p
          data-backup-privacy
          class="m-0 text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground"
        >
          {{ t('backup.export.privacy') }}
        </p>
        <Button
          type="button"
          size="sm"
          class="self-start"
          data-backup-action="export"
          :disabled="isBusy || selected.length === 0"
          @click="exportSelected(selected)"
        >
          <Download />
          {{ busy === 'export' ? t('backup.export.running') : t('backup.export.button') }}
        </Button>
      </div>
    </SettingsRow>

    <SettingsRow
      :label="t('backup.import.label')"
      :details="t('backup.import.details')"
      :keywords="[t('backup.keywords')]"
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-backup-action="import"
        :disabled="isBusy"
        @click="fileInputRef?.click()"
      >
        <Upload />
        {{ t('backup.import.button') }}
      </Button>
      <input
        ref="fileInputRef"
        type="file"
        accept="application/json,.json"
        class="hidden"
        data-backup-file
        @change="handleFileSelected"
      />
    </SettingsRow>

    <SettingsRow
      class="mt-[var(--pxd-space-lg)]"
      :label="t('backup.reset.label')"
      :details="t('backup.reset.details')"
      :keywords="[t('backup.reset.keywords')]"
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="text-destructive hover:text-destructive"
        data-backup-action="reset"
        :disabled="isBusy"
        @click="resetSettings"
      >
        <RotateCcw />
        {{ t('backup.reset.button') }}
      </Button>
    </SettingsRow>
  </SettingsSection>
  <BackupImportDialog
    :inspection="inspection"
    :results="results"
    :importing="busy === 'import'"
    @import="importSelected"
    @close="closeImport"
  />
</template>
