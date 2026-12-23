<script setup lang="ts">
import { Checkbox } from '@/components/ui/checkbox';
import { t } from '@/utils/i18n';

defineOptions({ inheritAttrs: false });
defineProps<{ id: string }>();
/** 記住的選項：之後選類別時，一併改官方表單 */
const checked = defineModel<boolean>({ required: true });
</script>

<template>
  <Checkbox
    :id="id"
    v-bind="$attrs"
    :model-value="checked"
    @update:model-value="(val) => (checked = val === true)"
  />
  <label
    :for="id"
    class="cursor-pointer select-none whitespace-nowrap text-[length:var(--pxd-font-secondary)] text-muted-foreground hover:text-foreground"
    >{{ t('filterPane.dialog.syncOfficialCategory') }}</label
  >
</template>
