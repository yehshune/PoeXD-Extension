<script setup lang="ts">
/** 內頁裡的一組設定：小標題加一個外框；搜尋時整組沒有符合的列就隱藏 */
import { useId } from 'vue';
import { useSettingsSection } from './settings-search';

const {
  title,
  groupId,
  divided = false,
} = defineProps<{
  title: string;
  groupId?: string;
  /** 內容之間以細線分隔 */
  divided?: boolean;
}>();

const headingId = `pxd-settings-group-${useId()}`;
const { visible } = useSettingsSection(() => [title]);
</script>

<template>
  <section
    v-show="visible"
    :data-settings-group-id="groupId"
    :aria-labelledby="headingId"
    class="flex flex-col gap-[var(--pxd-space-sm)]"
  >
    <header class="flex min-w-0 items-baseline justify-between gap-[var(--pxd-space-sm)]">
      <h3
        :id="headingId"
        class="m-0 min-w-0 text-[length:var(--pxd-font-caption)] font-medium text-muted-foreground"
      >
        {{ title }}
      </h3>
      <slot name="aside" />
    </header>
    <div
      data-settings-group-body
      class="flex flex-col rounded-lg border border-border bg-card px-[var(--pxd-space-lg)]"
      :class="
        divided
          ? 'divide-y divide-border/35 *:py-[var(--pxd-space-md)]'
          : 'gap-[var(--pxd-space-md)] py-[var(--pxd-space-md)]'
      "
    >
      <slot />
    </div>
  </section>
</template>
