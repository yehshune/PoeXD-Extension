<script setup lang="ts">
import { computed } from 'vue';
import { Play, Plus, RotateCcw, Search } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import type { LiveSearchSourceItem } from '@/entrypoints/content/logic/live-search-sources';
import { t } from '@/utils/i18n';
import ConnectionLamp from './ConnectionLamp.vue';
import { describeConnection, getConnectionLamp } from './connection-status';
import type { LiveSearchStageMode } from './useLiveSearchStage';

/** 列數超過此值時改用較矮的列，避免清單一開始就超出畫面 */
const ROOMY_ROW_LIMIT = 4;

const { mode, items, startedAt, hitLabel } = defineProps<{
  mode: LiveSearchStageMode;
  items: readonly LiveSearchSourceItem[];
  /** 目前連著的搜尋中，最早連上的時間 */
  startedAt: number | null;
  canResume: boolean;
  isBusy: boolean;
  hitLabel: (canonicalKey: string | null) => string;
}>();

const emit = defineEmits<{ retry: []; resume: []; add: [] }>();

const isListening = computed(() => mode === 'watching' || mode === 'connecting');

const title = computed(() => {
  if (mode === 'watching') return t('liveSearch.stage.watchingTitle');
  if (mode === 'connecting') return t('liveSearch.stage.connectingTitle');
  if (mode === 'error') return t('liveSearch.stage.errorTitle');
  return t('liveSearch.stage.idleTitle');
});

/** 所有異常的原因相同時直接說明（例如帳號被限速），不同時由側邊欄各列說明 */
const sharedErrorMessage = computed(() => {
  const messages = new Set(
    items.filter((item) => item.status === 'error').map((item) => item.errorMessage),
  );
  return messages.size === 1 ? [...messages][0] : undefined;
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
    case 'error':
      return (
        sharedErrorMessage.value ??
        t('liveSearch.stage.errorHint', {
          count: items.filter((item) => item.status === 'error').length,
        })
      );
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
  // 監聽中時標題已說明狀態，只列命中時間；其他狀態一定要寫出來
  return item.status === 'active' ? hit || t('liveSearch.hit.none') : describeConnection(item, hit);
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
          v-if="mode === 'error'"
          type="button"
          size="lg"
          data-test="btn-stage-retry"
          :disabled="isBusy"
          @click="emit('retry')"
        >
          <RotateCcw aria-hidden="true" />
          {{ t('liveSearch.primary.retry') }}
        </Button>
        <Button
          v-if="canResume"
          type="button"
          :variant="mode === 'error' ? 'secondary' : 'default'"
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
          :variant="canResume || mode === 'error' ? 'secondary' : 'default'"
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
