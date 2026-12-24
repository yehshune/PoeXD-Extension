<script setup lang="ts">
import { X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/utils/i18n';

const { active, invalid } = defineProps<{
  /** 已設定上限或下限 */
  active: boolean;
  /** 下限大於上限 */
  invalid: boolean;
}>();

// 數字輸入框填值後會得到 number，清空則是空字串
const min = defineModel<string | number>('min', { required: true });
const max = defineModel<string | number>('max', { required: true });

const emit = defineEmits<{ clear: [] }>();
</script>

<template>
  <div
    class="control-item item-level flex shrink-0 items-center gap-[var(--pxd-space-xs)]"
    :title="t('filterPane.itemLevel.title')"
  >
    <span
      class="text-[length:var(--pxd-font-caption)] text-muted-foreground whitespace-nowrap select-none"
    >
      {{ t('filterPane.itemLevel.label') }}
    </span>
    <div class="flex items-center gap-[var(--pxd-space-xs)]">
      <Input
        id="filter-pane-item-level-min"
        v-model="min"
        type="number"
        min="1"
        max="100"
        step="1"
        size="sm"
        :aria-label="t('filterPane.itemLevel.minAria')"
        :placeholder="t('filterPane.itemLevel.minPlaceholder')"
        class="w-[50px] text-center [appearance:textfield] [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none"
        :class="invalid ? 'border-destructive/70 focus-visible:ring-destructive' : ''"
      />
      <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground select-none">
        ~
      </span>
      <Input
        id="filter-pane-item-level-max"
        v-model="max"
        type="number"
        min="1"
        max="100"
        step="1"
        size="sm"
        :aria-label="t('filterPane.itemLevel.maxAria')"
        :placeholder="t('filterPane.itemLevel.maxPlaceholder')"
        class="w-[50px] text-center [appearance:textfield] [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none"
        :class="invalid ? 'border-destructive/70 focus-visible:ring-destructive' : ''"
      />
      <Button
        v-if="active"
        type="button"
        variant="ghost"
        size="icon-sm"
        :title="t('filterPane.itemLevel.clearTitle')"
        @click="emit('clear')"
      >
        <X />
      </Button>
    </div>
  </div>
</template>
