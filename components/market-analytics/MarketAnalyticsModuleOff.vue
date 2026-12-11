<script setup lang="ts">
import { t } from '@/utils/i18n';
</script>

<template>
  <div
    data-ma-module-off
    class="mx-auto flex min-h-screen max-w-[1320px] flex-col text-[length:var(--pxd-font-body)]"
  >
    <header class="border-b border-border px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]">
      <h1 class="m-0 text-[length:var(--pxd-font-heading)] font-semibold">
        {{ t('marketAnalytics.title') }}
      </h1>
    </header>
    <div
      class="flex max-w-[640px] flex-col gap-[var(--pxd-space-sm)] px-[var(--pxd-space-xl)] py-[var(--pxd-space-2xl)] leading-relaxed"
    >
      <p class="m-0 font-medium">{{ t('marketAnalytics.moduleOff.title') }}</p>
      <p class="m-0 text-muted-foreground">{{ t('marketAnalytics.moduleOff.description') }}</p>
    </div>
  </div>
</template>
