<script setup lang="ts">
/**
 * 售出紀錄／營收排行／詞綴比價共用的物品縮圖容器，統一官方圖片防禦屬性與縮放尺寸。
 */
withDefaults(
  defineProps<{
    src?: string;
    size?: 'sm' | 'default';
  }>(),
  { size: 'default' },
);
</script>

<template>
  <span
    aria-hidden="true"
    class="flex shrink-0 items-center justify-center rounded-sm bg-muted/40"
    :class="
      size === 'sm'
        ? 'size-[calc(var(--control-icon-default)+var(--pxd-space-sm))]'
        : 'size-[var(--control-height-default)]'
    "
  >
    <img
      v-if="src"
      :src="src"
      alt=""
      data-ma-item-thumb
      class="max-h-full max-w-full object-contain"
      loading="lazy"
      referrerpolicy="no-referrer"
      draggable="false"
    />
  </span>
</template>
