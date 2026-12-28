<script setup lang="ts">
/** 備份類別的勾選清單；匯出與匯入預覽共用 */
import { Checkbox } from '@/components/ui/checkbox';
import type { FullBackupCategoryId } from '@/utils/full-backup';
import { backupCategoryEffect, backupCategoryLabel } from './backup-category-labels';

const {
  categories,
  disabled = false,
  showEffect = false,
} = defineProps<{
  categories: readonly { id: FullBackupCategoryId; count?: number }[];
  disabled?: boolean;
  /** 在名稱下方說明匯入時怎麼合併 */
  showEffect?: boolean;
}>();

const selected = defineModel<readonly FullBackupCategoryId[]>({ required: true });

function toggle(id: FullBackupCategoryId, checked: boolean | 'indeterminate') {
  const others = selected.value.filter((entry) => entry !== id);
  selected.value = checked === true ? [...others, id] : others;
}
</script>

<template>
  <div class="flex flex-col">
    <label
      v-for="{ id, count } in categories"
      :key="id"
      :data-backup-category="id"
      class="flex min-h-[var(--control-height-sm,28px)] cursor-pointer items-start gap-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)]"
    >
      <Checkbox
        class="mt-0.5 shrink-0"
        :model-value="selected.includes(id)"
        :disabled="disabled"
        @update:model-value="toggle(id, $event)"
      />
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="text-[length:var(--pxd-font-body)] leading-snug text-foreground">
          {{ backupCategoryLabel(id) }}
        </span>
        <span
          v-if="showEffect"
          class="text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground"
        >
          {{ backupCategoryEffect(id) }}
        </span>
      </span>
      <span
        v-if="count !== undefined"
        data-backup-count
        class="shrink-0 text-[length:var(--pxd-font-caption)] leading-[1.6] text-muted-foreground tabular-nums"
      >
        {{ count }}
      </span>
    </label>
  </div>
</template>
