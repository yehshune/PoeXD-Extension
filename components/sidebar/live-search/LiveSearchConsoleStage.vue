<script setup lang="ts">
import { computed } from 'vue';
import { Play, Plus, Search } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import type { LiveSearchSourceItem } from '@/entrypoints/content/logic/live-search-sources';
import { t } from '@/utils/i18n';
import ConnectionLamp from './ConnectionLamp.vue';
import { getConnectionLamp, getConnectionStatusText } from './connection-status';
import type { LiveSearchStageMode } from './useLiveSearchStage';

/** 列數超過此值時改用較矮的列，避免清單一開始就超出畫面 */
const ROOMY_ROW_LIMIT = 4;

const { mode, items, startedAt, hitLabel } = defineProps<{
  mode: LiveSearchStageMode;
  items: readonly LiveSearchSourceItem[];
  /** 最早開始監聽的時間 */
  startedAt: number | null;
  canResume: boolean;
  isBusy: boolean;
  hitLabel: (canonicalKey: string | null) => string;
}>();

const emit = defineEmits<{ resume: []; add: [] }>();

const isListening = computed(() => mode === 'watching' || mode === 'connecting');

const title = computed(() => {
  if (mode === 'watching') return t('liveSearch.stage.watchingTitle');
  if (mode === 'connecting') return t('liveSearch.stage.connectingTitle');
  return t('liveSearch.stage.idleTitle');
});

const hint = computed(() => {
  switch (mode) {
    case 'watching':
      return t('liveSearch.stage.watchingHint', {
        time: new Date(startedAt ?? Date.now()).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      });
    case 'connecting':
      return t('liveSearch.stage.connectingHint');
    case 'previous':
      return t('liveSearch.stage.previousHint', { count: items.length });
    case 'paused':
      return t('liveSearch.stage.pausedHint', { count: items.length });
    default:
      return t('liveSearch.primary.emptyGuide');
  }
});

const isRoomy = computed(() => items.length <= ROOMY_ROW_LIMIT);

function rowStatus(item: LiveSearchSourceItem): string {
  const hit = hitLabel(item.canonicalKey);
  if (hit) return hit;
  return item.status === 'active' ? t('liveSearch.hit.none') : getConnectionStatusText(item);
}

function hideBrokenImage(event: Event) {
  (event.currentTarget as HTMLImageElement).style.visibility = 'hidden';
}
</script>

<template>
  <section
    data-test="console-stage"
    :data-mode="mode"
    class="pointer-events-auto size-full overflow-y-auto bg-[var(--pxd-o-base,var(--background))] text-foreground"
  >
    <div class="mx-auto box-border w-full max-w-[824px] px-8 pt-[clamp(72px,14vh,136px)] pb-12">
      <h1
        data-test="console-stage-title"
        class="m-0 text-[length:calc(var(--pxd-font-heading)*2)] leading-tight font-normal"
      >
        {{ title }}
      </h1>
      <p
        data-test="console-stage-hint"
        class="m-0 mt-2 text-[length:var(--pxd-font-body)] leading-relaxed text-muted-foreground"
      >
        {{ hint }}
      </p>

      <ul
        v-if="items.length > 0"
        class="m-0 mt-8 list-none border-0 border-t border-solid border-[var(--pxd-o-mark,var(--primary))] p-0"
      >
        <li
          v-for="item in items"
          :key="item.id"
          data-test="console-stage-row"
          class="flex items-center gap-5 border-0 border-b border-solid border-border/60"
          :class="isRoomy ? 'h-28' : 'h-16'"
        >
          <ConnectionLamp :state="getConnectionLamp(item)" />
          <span
            class="flex shrink-0 items-center justify-center"
            :class="[isRoomy ? 'h-22 w-28' : 'h-12 w-16', isListening ? '' : 'opacity-60']"
          >
            <img
              v-if="item.coverImageUrl"
              :src="item.coverImageUrl"
              class="size-full object-contain"
              alt=""
              draggable="false"
              @error="hideBrokenImage"
            />
            <Search v-else class="size-6 text-muted-foreground/60" aria-hidden="true" />
          </span>
          <span
            class="min-w-0 flex-1 truncate text-[length:var(--pxd-font-heading)]"
            :title="item.name"
          >
            {{ item.name }}
          </span>
          <span
            data-test="console-stage-row-status"
            class="shrink-0 text-[length:var(--pxd-font-secondary)] tabular-nums"
            :class="item.status === 'error' ? 'text-destructive' : 'text-muted-foreground'"
          >
            {{ rowStatus(item) }}
          </span>
        </li>
      </ul>

      <div v-if="!isListening" class="mt-6 flex flex-wrap gap-3">
        <Button
          v-if="canResume"
          type="button"
          size="lg"
          data-test="btn-stage-resume"
          :disabled="isBusy"
          @click="emit('resume')"
        >
          <Play aria-hidden="true" />
          {{
            mode === 'previous'
              ? t('liveSearch.stage.resumePrevious')
              : t('liveSearch.primary.enableAll')
          }}
        </Button>
        <Button
          type="button"
          :variant="canResume ? 'secondary' : 'default'"
          size="lg"
          data-test="btn-stage-add"
          @click="emit('add')"
        >
          <Plus aria-hidden="true" />
          {{ t('liveSearch.console.addConnectionTitle') }}
        </Button>
      </div>
    </div>
  </section>
</template>
