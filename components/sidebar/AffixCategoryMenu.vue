<script setup lang="ts">
import { ChevronDown } from '@lucide/vue';
import type { CategoryGroup } from './types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { startsNewNavTier } from '@/utils/affinity-registry';
import { t } from '@/utils/i18n';

const { categories } = defineProps<{
  categories: readonly CategoryGroup[];
  /** 清單目前捲到的大類 */
  activeCategory: string;
  /** 各大類已加入的詞綴數 */
  selectedCounts: Readonly<Record<string, number>>;
}>();

const emit = defineEmits<{ jump: [label: string] }>();
</script>

<template>
  <!-- 單欄的大類快速跳轉：按鈕顯示目前大類，點開列出全部 -->
  <DropdownMenu v-if="categories.length > 0" :modal="false">
    <DropdownMenuTrigger as-child>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-filter-action="open-category-menu"
        class="min-w-0 max-w-[12em] shrink justify-between font-normal"
        :title="t('filterPane.nav.menuTitle')"
      >
        <span class="truncate">{{ activeCategory || categories[0]?.label }}</span>
        <ChevronDown class="shrink-0 text-muted-foreground" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      align="start"
      class="max-h-[var(--reka-dropdown-menu-content-available-height,calc(100vh-32px))]"
      @close-auto-focus="(event) => event.preventDefault()"
    >
      <DropdownMenuRadioGroup :model-value="activeCategory">
        <template v-for="(cat, idx) in categories" :key="cat.label">
          <DropdownMenuSeparator v-if="startsNewNavTier(categories, idx)" />
          <DropdownMenuRadioItem
            :value="cat.label"
            size="sm"
            data-affix-category-item
            class="justify-between gap-[var(--pxd-space-md)]"
            @select="emit('jump', cat.label)"
          >
            <span class="truncate">{{ cat.label }}</span>
            <span
              v-if="selectedCounts[cat.affinity]"
              class="shrink-0 text-primary text-[length:var(--pxd-font-micro)] tabular-nums"
            >
              {{ selectedCounts[cat.affinity] }}
            </span>
          </DropdownMenuRadioItem>
        </template>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
