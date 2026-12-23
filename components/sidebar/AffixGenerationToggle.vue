<script setup lang="ts">
import type { GenerationFilter } from './composables/useAffixFilter';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { t } from '@/utils/i18n';

const generation = defineModel<GenerationFilter>({ required: true });

const GENERATION_OPTIONS = ['all', 'prefix', 'suffix'] as const satisfies GenerationFilter[];

// 再點一次已選項目會送出空值，維持原選項
const handleChange = (value: unknown) => {
  const next = GENERATION_OPTIONS.find((option) => option === value);
  if (next) generation.value = next;
};
</script>

<template>
  <ToggleGroup
    :model-value="generation"
    type="single"
    variant="outline"
    size="sm"
    class="shrink-0"
    :aria-label="t('filterPane.generation.aria')"
    @update:model-value="handleChange"
  >
    <ToggleGroupItem
      v-for="option in GENERATION_OPTIONS"
      :key="option"
      :value="option"
      :data-generation-option="option"
      class="select-none"
    >
      {{ t(`filterPane.generation.${option}`) }}
    </ToggleGroupItem>
  </ToggleGroup>
</template>
