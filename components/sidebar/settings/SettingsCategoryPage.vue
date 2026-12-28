<script setup lang="ts">
/** 一個分類的內頁。所有內頁都保持掛載，只切換顯示，錄製快捷鍵等操作不會中斷，搜尋也比對得到 */
import { computed } from 'vue';
import { normalizeSettingsQuery, useSettingsSection } from './settings-search';
import { getSettingsCategory, type SettingsCategoryId } from './settings-directory';
import { t } from '@/utils/i18n';

const { categoryId, activeCategory } = defineProps<{
  categoryId: SettingsCategoryId;
  activeCategory: SettingsCategoryId | null;
}>();

const category = computed(() => getSettingsCategory(categoryId));
const title = computed(() => t(category.value.titleKey));
const { visible, query } = useSettingsSection(() => [title.value, t(category.value.keywordsKey)]);
const isSearching = computed(() => normalizeSettingsQuery(query.value) !== '');
const shown = computed(() => (isSearching.value ? visible.value : activeCategory === categoryId));
</script>

<template>
  <section
    v-show="shown"
    :data-settings-section="categoryId"
    :aria-label="title"
    class="flex flex-col gap-[var(--pxd-section-gap)]"
  >
    <!-- 平常的標題在上方固定列；搜尋結果同時列出多類，才在這裡標示 -->
    <h2
      v-if="isSearching"
      data-settings-result-heading
      class="pxd-section-title m-0 flex min-w-0 items-center gap-[var(--pxd-space-sm)] text-[length:var(--pxd-font-section-title)] font-bold text-foreground"
    >
      <component
        :is="category.icon"
        class="size-[var(--control-icon-default,16px)] shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      {{ title }}
    </h2>
    <slot />
  </section>
</template>
