<script setup lang="ts">
import type { ConnectionLamp } from './connection-status';

defineProps<{ state: ConnectionLamp; fresh?: boolean }>();

const STATE_CLASSES: Record<ConnectionLamp, string> = {
  off: 'border-muted-foreground bg-transparent',
  pending: 'border-status-warning bg-transparent',
  on: 'border-[var(--pxd-o-mark,var(--primary))] bg-[var(--pxd-o-mark,var(--primary))]',
  error: 'border-destructive bg-destructive',
};
</script>

<template>
  <span
    data-test="connection-lamp"
    :data-lamp="state"
    :data-fresh="fresh ? 'true' : undefined"
    class="block size-2 shrink-0 rounded-full border border-solid transition-[background-color,border-color,box-shadow] duration-500"
    :class="[STATE_CLASSES[state], fresh ? 'ring-3 ring-primary/40' : '']"
    aria-hidden="true"
  ></span>
</template>
