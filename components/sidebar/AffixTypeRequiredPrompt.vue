<script setup lang="ts">
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';

const emit = defineEmits<{ pick: [] }>();
</script>

<template>
  <!-- 官方沒選類別、也沒有上次的選擇：不替使用者猜 -->
  <div
    data-slot="affix-type-required"
    class="flex flex-col items-center gap-[var(--pxd-space-md)] px-[var(--pxd-space-lg)] py-[calc(var(--pxd-space-lg)*2)] text-center text-[length:var(--pxd-font-secondary)] text-muted-foreground"
  >
    <p class="m-0">{{ t('filterPane.typeRequired') }}</p>
    <Button type="button" size="sm" data-filter-action="pick-type" @click="emit('pick')">
      {{ t('common.selectItemCategory') }}
    </Button>
  </div>
</template>
