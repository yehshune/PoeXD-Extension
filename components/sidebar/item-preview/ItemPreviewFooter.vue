<script setup lang="ts">
import { ExternalLink, Search } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '@/utils/i18n';

/**
 * 搜尋條件面板固定在底部的動作列（書籤／歷史與 PoB 共用）：左側放存回、還原等次要動作（預設 slot），
 * 右側是新分頁與主要的「前往搜尋」。改完條件後視線停在底部，不必回到上方找按鈕。
 */
const { canSearch = false } = defineProps<{ canSearch?: boolean }>();

const emit = defineEmits<{ search: [mode: 'current' | 'new-tab'] }>();
</script>

<template>
  <div
    class="preview-footer flex min-w-0 shrink-0 flex-wrap items-center gap-[var(--pxd-space-xs)] border-t border-border/60 bg-muted/30 px-[var(--pxd-pane-padding)] py-[var(--pxd-space-sm)]"
    data-test="preview-footer"
  >
    <slot />
    <div
      v-if="canSearch"
      class="preview-search-row ml-auto flex shrink-0 items-center gap-[var(--pxd-space-xs)]"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        class="shrink-0 text-foreground/80"
        data-test="preview-open-new-tab"
        :title="t('common.openNewTab')"
        :aria-label="t('common.openNewTab')"
        @click="emit('search', 'new-tab')"
      >
        <ExternalLink aria-hidden="true" />
      </Button>
      <Button
        size="sm"
        class="px-[var(--pxd-space-md)]"
        data-test="preview-open-current"
        @click="emit('search', 'current')"
      >
        <Search aria-hidden="true" />{{ t('bookmark.row.openSearch') }}
      </Button>
    </div>
  </div>
</template>
