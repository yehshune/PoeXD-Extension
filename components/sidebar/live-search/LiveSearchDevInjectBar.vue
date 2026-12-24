<script setup lang="ts">
import { shallowRef } from 'vue';
import { Button } from '@/components/ui/button';
import type { LiveSearchSourceItem } from '@/entrypoints/content/logic/live-search-sources';
import type { LiveSearchPrimaryController } from '@/utils/live-search-contract';

/** 開發模式：注入假結果測試官方展示區（不建立連線、不 fetch） */
const { inject, sessionConnections } = defineProps<{
  inject: NonNullable<LiveSearchPrimaryController['injectDevResults']>;
  sessionConnections: readonly LiveSearchSourceItem[];
}>();

const DEV_INJECT_COUNTS = [50, 200, 600] as const;
const isInjecting = shallowRef(false);
const status = shallowRef('');

async function handleInject(count: number) {
  if (isInjecting.value) return;
  isInjecting.value = true;
  status.value = '…';
  const owners = sessionConnections.flatMap((item) =>
    item.canonicalKey && item.canonicalIdentity
      ? [{ canonicalKey: item.canonicalKey, searchId: item.canonicalIdentity.searchId }]
      : [],
  );
  const startedAt = performance.now();
  try {
    const outcome = await inject(count, owners);
    const elapsed = Math.round(performance.now() - startedAt);
    status.value =
      outcome.error ?? `ok ${outcome.rendered} / fail ${outcome.failed} · ${elapsed}ms`;
  } catch (error) {
    status.value = error instanceof Error ? error.message : String(error);
  } finally {
    isInjecting.value = false;
  }
}
</script>

<template>
  <div
    data-test="dev-inject-bar"
    class="flex items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)]"
  >
    <span class="font-mono text-muted-foreground shrink-0">DEV</span>
    <Button
      v-for="count in DEV_INJECT_COUNTS"
      :key="count"
      type="button"
      variant="outline"
      size="sm"
      :data-test="`btn-dev-inject-${count}`"
      class="text-[length:var(--pxd-font-caption)] px-2"
      :disabled="isInjecting"
      @click="handleInject(count)"
    >
      +{{ count }}
    </Button>
    <span data-test="dev-inject-status" class="truncate min-w-0 font-mono text-muted-foreground">
      {{ status }}
    </span>
  </div>
</template>
