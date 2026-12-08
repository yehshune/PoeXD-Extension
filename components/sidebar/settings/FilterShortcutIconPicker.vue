<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { Ban, RotateCcw } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { getActiveDisplayLocale, t } from '@/utils/i18n';
import type { PoeVersion } from '@/utils/trade-context';
import {
  getShortcutIconCatalog,
  getShortcutIconLabel,
  resolveShortcutIcon,
  type ShortcutIconCategory,
} from '@/utils/filter-shortcut-icons';

const {
  open,
  gameVersion,
  fieldId,
  icon = undefined,
} = defineProps<{
  open: boolean;
  gameVersion: PoeVersion;
  fieldId: string;
  icon?: string | null;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  select: [icon: string | null | undefined];
}>();

const activeTab = shallowRef<ShortcutIconCategory>('currency');
const locale = computed(() => getActiveDisplayLocale());

const tabIcons = computed(() => getShortcutIconCatalog(gameVersion, activeTab.value));
const resolvedCurrent = computed(() => resolveShortcutIcon(fieldId, icon, gameVersion));

const handleTabChange = (next: unknown) => {
  if (next === 'currency' || next === 'item') {
    activeTab.value = next;
  }
};

const selectIcon = (next: string | null | undefined) => {
  emit('select', next);
  emit('update:open', false);
};
</script>

<template>
  <Popover :open="open" @update:open="emit('update:open', $event)">
    <PopoverTrigger as-child>
      <slot />
    </PopoverTrigger>
    <PopoverContent
      align="start"
      :side-offset="6"
      :collision-padding="8"
      class="flex max-h-[var(--reka-popover-content-available-height,calc(100vh-32px))] w-[min(var(--pxd-folder-icon-picker-width,368px),calc(100vw-32px))] flex-col gap-[var(--pxd-space-md)] overflow-hidden p-[var(--pxd-space-md)] text-[length:var(--pxd-font-secondary)]"
      @click.stop
    >
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        class="grid w-full shrink-0 grid-cols-2"
        :model-value="activeTab"
        @update:model-value="handleTabChange"
      >
        <ToggleGroupItem value="currency" class="w-full">
          {{ t('filterShortcuts.iconPicker.tabCurrency') }}
        </ToggleGroupItem>
        <ToggleGroupItem value="item" class="w-full">
          {{ t('filterShortcuts.iconPicker.tabItem') }}
        </ToggleGroupItem>
      </ToggleGroup>

      <ScrollArea
        class="h-[min(var(--pxd-folder-icon-picker-panel-height,220px),40vh)] min-h-0 shrink"
        viewport-class="pr-[var(--pxd-space-xs)]"
      >
        <div class="grid grid-cols-5 gap-[var(--pxd-space-sm)]">
          <Button
            v-for="entry in tabIcons"
            :key="entry.id"
            type="button"
            variant="outline"
            class="aspect-square h-auto w-full p-[var(--pxd-space-xs)]"
            :class="
              resolvedCurrent?.id === entry.id
                ? 'border-primary bg-primary/10 ring-1 ring-primary'
                : 'border-border bg-card'
            "
            :title="getShortcutIconLabel(entry.labels, locale)"
            @click="selectIcon(entry.id)"
          >
            <img
              :src="entry.url"
              class="size-full object-contain"
              :alt="getShortcutIconLabel(entry.labels, locale)"
              loading="lazy"
            />
          </Button>
        </div>
      </ScrollArea>

      <div
        class="flex shrink-0 items-center justify-between gap-[var(--pxd-space-sm)] border-t border-border pt-[var(--pxd-space-sm)]"
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          :class="{ 'border-primary bg-primary/10': icon === null }"
          @click="selectIcon(null)"
        >
          <Ban />
          {{ t('filterShortcuts.iconPicker.noIcon') }}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          :disabled="icon === undefined"
          @click="selectIcon(undefined)"
        >
          <RotateCcw />
          {{ t('filterShortcuts.iconPicker.useDefault') }}
        </Button>
      </div>
    </PopoverContent>
  </Popover>
</template>
