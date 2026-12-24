<script setup lang="ts">
import { computed } from 'vue';
import {
  Bell,
  BellOff,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Search,
  Square,
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import TradeSearchPreviewTooltip from '../search-preview/TradeSearchPreviewTooltip.vue';
import ConnectionLamp from './ConnectionLamp.vue';
import {
  describeConnection,
  getConnectionLamp,
  getConnectionStatusText,
} from './connection-status';
import { useLiveSearchConnectionsContext } from './live-search-connections-context';
import { getPreviewEntityKey, isItemActiveOrError } from './useLiveSearchGroups';
import { t } from '@/utils/i18n';
import { parseTradeSearchUrl } from '@/utils/trade-search-identity';
import {
  PREVIOUS_CONNECTIONS_GROUP_ID,
  SESSION_CONNECTIONS_GROUP_ID,
  type LiveSearchSourceCompatibility,
  type LiveSearchSourceGroup,
  type LiveSearchSourceItem,
} from '@/entrypoints/content/logic/live-search-sources';

const props = defineProps<{
  item: LiveSearchSourceItem;
  group: LiveSearchSourceGroup;
}>();

const connections = useLiveSearchConnectionsContext();

const previewKey = computed(() => getPreviewEntityKey(props.item));
const isPreviewOpen = computed(() => connections.activeEntityKey.value === previewKey.value);
const activePreviewData = computed(() =>
  isPreviewOpen.value ? connections.activePreviewData.value : null,
);
const isResultFilterable = computed(() =>
  connections.isItemResultFilterable(props.item, props.group),
);
const isResultFilterTarget = computed(() => connections.isItemResultFilterTarget(props.item));
const resultCount = computed(() => connections.getItemResultCount(props.item));
const isBatchRunning = computed(() => connections.isBatchRunning.value);
const isItemMenuOpen = computed(() => connections.activeItemMenuId.value === props.item.id);
const itemMenuTriggerBindings = computed(() =>
  connections.getItemMenuTriggerBindings(props.item.id),
);

function handleCoverImageError(event: Event) {
  (event.currentTarget as HTMLImageElement).style.visibility = 'hidden';
}

function isItemCompatible(item: LiveSearchSourceItem): boolean {
  return item.compatibility === 'compatible';
}

function getIncompatibleLabel(compatibility?: LiveSearchSourceCompatibility): string {
  switch (compatibility) {
    case 'wrong-version':
      return t('liveSearch.primary.diffVersion');
    case 'wrong-league':
      return t('liveSearch.primary.diffLeague');
    case 'invalid-url':
      return t('liveSearch.primary.invalidUrl');
    default:
      return '';
  }
}

function isItemConnectingOrPending(item: LiveSearchSourceItem): boolean {
  return Boolean(item.pending) || item.status === 'connecting' || item.status === 'reconnecting';
}

function canOpenItemUrl(item: LiveSearchSourceItem): boolean {
  if (item.compatibility === 'invalid-url') return false;
  return Boolean(parseTradeSearchUrl(item.url));
}

function canToggleItemMute(item: LiveSearchSourceItem): boolean {
  if (!item.canonicalKey) return false;
  return (
    props.group.id === SESSION_CONNECTIONS_GROUP_ID ||
    props.group.id === PREVIOUS_CONNECTIONS_GROUP_ID
  );
}

function hasItemSecondaryActions(item: LiveSearchSourceItem): boolean {
  return Boolean(
    canToggleItemMute(item) ||
    canOpenItemUrl(item) ||
    item.removable ||
    item.status === 'connecting' ||
    item.status === 'reconnecting',
  );
}

function getItemConnectingTitle(item: LiveSearchSourceItem): string {
  if (item.pending && (!item.status || item.status === 'idle' || item.status === 'closed')) {
    return t('liveSearch.tempDialog.starting');
  }
  return getConnectionStatusText(item);
}

/** 已送出連線或正在重連時可直接取消；還在排隊啟用的項目尚未建立連線，無從取消 */
const isCancelable = computed(
  () =>
    !props.item.pending &&
    (props.item.status === 'connecting' || props.item.status === 'reconnecting'),
);

const folderBadge = computed(() => {
  const item = props.item;
  if (item.kind !== 'bookmark') return '';
  const folder = item.groupName?.trim() ?? '';
  if (
    !folder ||
    folder === '本次連線' ||
    folder === '上次連線' ||
    folder === '暫時搜尋' ||
    folder === t('liveSearch.primary.sessionGroupName') ||
    folder === t('liveSearch.primary.previousGroupName') ||
    folder === t('liveSearch.console.temporarySource') ||
    folder === props.group.name
  ) {
    return '';
  }
  return folder;
});

const lamp = computed(() => getConnectionLamp(props.item));
const isFreshHit = computed(() => connections.isFreshHit(props.item.canonicalKey));
const statusLine = computed(() =>
  describeConnection(props.item, connections.hitLabel(props.item.canonicalKey)),
);

const rowClasses = computed<Array<string | Record<string, boolean>>>(() => {
  const item = props.item;
  return [
    isResultFilterTarget.value
      ? 'bg-primary/10 ring-1 ring-inset ring-primary/60'
      : isFreshHit.value
        ? 'bg-[var(--pxd-o-selected,var(--accent))]'
        : 'hover:bg-muted/40',
    {
      'opacity-60': !isItemCompatible(item) && !isItemActiveOrError(item.status),
      'cursor-grab active:cursor-grabbing': Boolean(item.removable),
    },
  ];
});
</script>

<template>
  <div
    :data-source-id="item.id"
    :data-source-kind="item.kind"
    :data-source-compatibility="item.compatibility"
    data-test="connection-item"
    :draggable="item.removable ? 'true' : undefined"
    class="flex flex-col gap-[var(--pxd-space-xs)] border-0 border-t border-solid border-border/60 py-[var(--pxd-space-md)] pl-[var(--pxd-pane-padding)] pr-[var(--pxd-space-md)] transition-colors duration-500"
    :class="rowClasses"
    @dragstart="connections.startConnectionDrag(item, group.id, $event)"
    @dragend="connections.endConnectionDrag()"
  >
    <div class="flex items-center justify-between gap-[var(--pxd-space-xs)] min-w-0">
      <TradeSearchPreviewTooltip
        :open="isPreviewOpen"
        :disabled="item.compatibility === 'invalid-url'"
        :side="connections.tooltipSide.value"
        :source-name="item.name"
        :boundary-anchor="connections.boundaryAnchor.value"
        :preview-data="activePreviewData"
        @update:open="(open) => connections.setPreviewOpen(item, open)"
      >
        <div
          data-test="connection-item-identity"
          class="flex items-center gap-[var(--pxd-space-lg)] min-w-0 flex-1 outline-none"
          :class="isResultFilterable ? 'cursor-pointer' : 'cursor-default'"
          :data-result-filter-active="isResultFilterTarget ? 'true' : undefined"
          @click="connections.toggleResultFilter(item, group)"
        >
          <ConnectionLamp :state="lamp" :fresh="isFreshHit" />
          <img
            v-if="item.coverImageUrl"
            :key="item.coverImageUrl"
            :src="item.coverImageUrl"
            data-test="connection-item-thumbnail"
            class="size-[var(--control-height-lg)] shrink-0 object-contain"
            alt=""
            draggable="false"
            @error="handleCoverImageError"
          />
          <!-- 沒有物品圖也保留同寬欄位，各列名稱才會對齊 -->
          <span
            v-else
            data-test="connection-item-placeholder"
            class="flex size-[var(--control-height-lg)] shrink-0 items-center justify-center text-muted-foreground/60"
            aria-hidden="true"
          >
            <Search class="size-[var(--control-icon-default,16px)]" />
          </span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span
              data-test="connection-item-name"
              :data-folder="folderBadge || undefined"
              class="truncate text-[length:var(--pxd-font-secondary)] text-foreground"
            >
              {{ item.name }}
            </span>
            <span
              data-test="connection-item-status"
              class="truncate text-[length:var(--pxd-font-caption)] tabular-nums"
              :class="
                lamp === 'error'
                  ? 'text-destructive'
                  : isFreshHit
                    ? 'text-primary'
                    : 'text-muted-foreground'
              "
            >
              {{ statusLine }}
            </span>
          </span>
          <span
            v-if="isResultFilterable && resultCount > 0"
            data-test="connection-item-hit-count"
            :title="t('liveSearch.resultFilter.hitCountTitle', { count: resultCount })"
            class="shrink-0 text-right text-[length:var(--pxd-font-secondary)] tabular-nums"
            :class="isResultFilterTarget || isFreshHit ? 'text-primary' : 'text-foreground'"
          >
            {{ resultCount }}
          </span>
        </div>
      </TradeSearchPreviewTooltip>

      <div class="flex items-center shrink-0">
        <!-- 單組靜音標記：僅在已靜音時顯示，點擊直接解除靜音 -->
        <Button
          v-if="item.muted && canToggleItemMute(item)"
          type="button"
          variant="ghost"
          size="icon-sm"
          :data-test="`btn-unmute-${item.id}`"
          :title="t('liveSearch.mute.unmuteTooltip')"
          :aria-label="t('liveSearch.mute.unmuteTooltip')"
          class="shrink-0 text-muted-foreground hover:text-foreground"
          @click.stop="connections.toggleMuteSource(item)"
        >
          <BellOff aria-hidden="true" />
        </Button>

        <!-- 不相容且未處於 active/error：顯示單一精簡不相容原因標籤/Tooltip，禁止啟用 -->
        <template v-if="!isItemCompatible(item) && !isItemActiveOrError(item.status)">
          <Tooltip>
            <TooltipTrigger as-child>
              <span
                :data-test="`compatibility-${item.id}`"
                :aria-label="item.compatibilityMessage"
                class="px-1.5 py-0.5 rounded-sm text-[length:var(--pxd-font-caption)] font-medium whitespace-nowrap text-muted-foreground border border-border/50 bg-background/50 cursor-help"
              >
                {{ getIncompatibleLabel(item.compatibility) }}
              </span>
            </TooltipTrigger>
            <TooltipContent v-if="item.compatibilityMessage" side="top">
              {{ item.compatibilityMessage }}
            </TooltipContent>
          </Tooltip>
        </template>

        <template v-else>
          <!-- 單一狀態與操作合一按鈕：依連線狀態切換圖示、色彩與可點擊性 -->
          <!-- 1. 排隊 / 連線中 / 重連中：旋轉圖示；可取消時，滑過或鍵盤聚焦改為停止圖示 -->
          <Button
            v-if="isItemConnectingOrPending(item)"
            type="button"
            variant="ghost"
            size="icon-sm"
            :data-test="item.pending ? `btn-enable-${item.id}` : `btn-connecting-${item.id}`"
            :data-status="getConnectionStatusText(item)"
            :title="
              isCancelable
                ? t('liveSearch.primary.cancelTooltip', { status: getItemConnectingTitle(item) })
                : getItemConnectingTitle(item)
            "
            :aria-label="
              isCancelable ? t('liveSearch.primary.stopConnection') : getItemConnectingTitle(item)
            "
            class="group/cancel shrink-0 text-status-warning disabled:opacity-100"
            :disabled="!isCancelable || isBatchRunning"
            @click="connections.stopSource(item)"
          >
            <Loader2
              class="animate-spin group-enabled/cancel:group-hover/cancel:hidden group-enabled/cancel:group-focus-visible/cancel:hidden"
            />
            <Square
              class="hidden group-enabled/cancel:group-hover/cancel:block group-enabled/cancel:group-focus-visible/cancel:block"
            />
          </Button>

          <!-- 2. 監聽中 (active)：點擊暫停 -->
          <Button
            v-else-if="item.status === 'active'"
            type="button"
            variant="ghost"
            size="icon-sm"
            :data-test="`btn-stop-${item.id}`"
            data-status="監聽中"
            :title="t('liveSearch.primary.pauseTooltip')"
            :aria-label="t('liveSearch.primary.pause')"
            class="shrink-0 text-muted-foreground hover:text-foreground"
            :disabled="isBatchRunning"
            @click="connections.stopSource(item)"
          >
            <Pause />
          </Button>

          <!-- 3. 異常已停止 (error)：紅燈 + 警示色重啟按鈕 -->
          <Button
            v-else-if="item.status === 'error'"
            type="button"
            variant="ghost"
            size="icon-sm"
            :data-test="`btn-retry-${item.id}`"
            data-status="異常"
            :title="
              item.errorMessage
                ? t('liveSearch.primary.errorRetryTooltip', {
                    error: item.errorMessage,
                  })
                : t('liveSearch.primary.retryTooltip')
            "
            :aria-label="t('liveSearch.primary.retry')"
            class="shrink-0 text-destructive hover:text-destructive hover:bg-destructive/10"
            :disabled="isBatchRunning"
            @click="connections.retrySource(item)"
          >
            <RotateCcw />
          </Button>

          <!-- 4. 未啟用 / 已暫停 (idle / closed)：點擊啟用 -->
          <Button
            v-else
            type="button"
            variant="ghost"
            size="icon-sm"
            :data-test="`btn-enable-${item.id}`"
            data-status="未啟用"
            :title="t('liveSearch.primary.enable')"
            :aria-label="t('liveSearch.primary.enable')"
            class="shrink-0 text-muted-foreground hover:text-foreground"
            :disabled="isBatchRunning"
            @click="connections.enableSource(item.id)"
          >
            <Play />
          </Button>
        </template>

        <!-- 次要操作選單 [⋯]：新分頁開啟、連線中取消或移除連線 -->
        <DropdownMenu
          v-if="hasItemSecondaryActions(item)"
          :open="isItemMenuOpen"
          @update:open="(open) => connections.setItemMenuOpen(item.id, open)"
        >
          <DropdownMenuTrigger as-child>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              :data-test="`btn-item-menu-${item.id}`"
              :title="t('common.moreActions')"
              :aria-label="t('common.moreActions')"
              class="text-muted-foreground hover:text-foreground shrink-0"
              v-bind="itemMenuTriggerBindings"
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end">
            <DropdownMenuItem
              v-if="canToggleItemMute(item)"
              :data-test="`btn-toggle-mute-${item.id}`"
              @click="connections.toggleMuteSource(item)"
            >
              <Bell v-if="item.muted" class="text-muted-foreground" />
              <BellOff v-else class="text-muted-foreground" />
              {{ item.muted ? t('liveSearch.mute.unmuteAction') : t('liveSearch.mute.muteAction') }}
            </DropdownMenuItem>
            <DropdownMenuItem
              v-if="canOpenItemUrl(item)"
              :data-test="`btn-open-new-tab-${item.id}`"
              @click="connections.openSourceNewTab(item)"
            >
              <ExternalLink class="text-muted-foreground" />
              {{ t('common.openNewTab') }}
            </DropdownMenuItem>
            <DropdownMenuItem
              v-if="item.status === 'connecting' || item.status === 'reconnecting'"
              :data-test="`btn-stop-${item.id}`"
              @click="connections.stopSource(item)"
            >
              {{ t('liveSearch.primary.stopConnection') }}
            </DropdownMenuItem>
            <DropdownMenuItem
              v-if="item.removable"
              :data-test="`btn-remove-${item.id}`"
              class="text-destructive focus:text-destructive"
              @click="connections.removeSource(item, group.id)"
            >
              {{
                group.id === PREVIOUS_CONNECTIONS_GROUP_ID
                  ? t('liveSearch.primary.removePreviousRecord')
                  : group.id === SESSION_CONNECTIONS_GROUP_ID
                    ? t('liveSearch.console.removeFromSession')
                    : t('liveSearch.primary.removeTempSearch')
              }}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>

    <!-- 錯誤訊息 (若適用) -->
    <div
      v-if="item.errorMessage"
      :data-test="`error-${item.id}`"
      class="text-[length:var(--pxd-font-caption)] text-destructive leading-tight break-words"
    >
      {{ item.errorMessage }}
    </div>
  </div>
</template>
