<script setup lang="ts">
import {
  shallowRef,
  computed,
  watch,
  nextTick,
  onUnmounted,
  useTemplateRef,
  type PropType,
} from 'vue';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ScrollAreaCorner,
  ScrollAreaRoot,
  ScrollAreaViewport,
  ScrollBar,
} from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ChevronDown, Folder, Search, X, Check } from '@lucide/vue';
import { FORM_INDICATOR_SPECS } from '@/lib/tokens';
import { decodeTradeSearchUrl, extractQueryMetadata } from '@/utils/trade-url-codec';
import { parseTradeSearchUrl, stripLiveSuffix } from '@/utils/trade-search-identity';
import { loadTradeDictionaries } from '@/utils/trade-stat-dictionary';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import { runIfNotComposing } from '@/utils/ime';
import { resolveBatchEnableToast } from './live-search-presentation';
import { useBookmarkPickerState } from './live-search/useBookmarkPickerState';
import {
  formatLiveSearchDisplayLeague,
  type LiveSearchSourceController,
  type LiveSearchSourceSnapshot,
} from '@/entrypoints/content/logic/live-search-sources';

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  sourceController: {
    type: Object as PropType<LiveSearchSourceController | null>,
    default: null,
  },
});

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void;
  (e: 'success', sourceId?: string): void;
}>();

const activeMode = shallowRef<'bookmarks' | 'url'>('url');
const inputUrl = shallowRef('');
const inputName = shallowRef('');
const lastAutoName = shallowRef('');
const isNameManuallyEdited = shallowRef(false);
const isSubmitting = shallowRef(false);
const validationError = shallowRef('');
const urlInputRef = useTemplateRef<InstanceType<typeof Input>>('urlInputRef');

const sourceSnapshot = shallowRef<Readonly<LiveSearchSourceSnapshot> | null>(null);
const {
  pickerSearchQuery,
  selectedBookmarkIds,
  bookmarkGroups,
  filteredBookmarkGroups,
  isItemSelectable,
  getItemBadge,
  getGroupDisplayPath,
  getGroupSelectableItems,
  isGroupAllSelected,
  isBookmarkSelected,
  isDuplicateCanonicalSelected,
  isBookmarkInSessionPaused,
  isPickerGroupCollapsed,
  togglePickerGroupCollapse,
  toggleBookmarkSelection,
  toggleGroupSelection,
  collectDedupedSelectedIds,
  resetPicker,
} = useBookmarkPickerState(sourceSnapshot);
let unsubSource: (() => void) | null = null;

let isApplyingAutoName = false;
let autoNameSeq = 0;
let pendingAutoNamePromise: Promise<void> | null = null;

function bindSourceController(ctrl: LiveSearchSourceController | null | undefined) {
  unsubSource?.();
  unsubSource = null;
  if (ctrl && typeof ctrl.read === 'function') {
    sourceSnapshot.value = ctrl.read();
    if (typeof ctrl.subscribe === 'function') {
      unsubSource = ctrl.subscribe((snap) => {
        sourceSnapshot.value = snap;
      });
    }
  } else {
    sourceSnapshot.value = null;
  }
}

watch(
  () => props.sourceController,
  (ctrl) => {
    bindSourceController(ctrl);
  },
  { immediate: true },
);

const currentLeagueDisplay = computed(() => {
  const league = sourceSnapshot.value?.selectedLeague || 'Standard';
  return formatLiveSearchDisplayLeague(league);
});

function resetForm() {
  autoNameSeq++;
  pendingAutoNamePromise = null;
  isApplyingAutoName = false;
  inputUrl.value = '';
  inputName.value = '';
  lastAutoName.value = '';
  isNameManuallyEdited.value = false;
  validationError.value = '';
  isSubmitting.value = false;
  resetPicker();
  activeMode.value = bookmarkGroups.value.some((g) => g.items.length > 0) ? 'bookmarks' : 'url';
}

function handleOpenUpdate(nextOpen: boolean) {
  if (!nextOpen) {
    if (isSubmitting.value) return;
    resetForm();
  }
  emit('update:open', nextOpen);
}

function handleCancel() {
  if (isSubmitting.value) return;
  resetForm();
  emit('update:open', false);
}

function applyAutoName(nextAutoName: string) {
  isApplyingAutoName = true;
  lastAutoName.value = nextAutoName;
  inputName.value = nextAutoName;
  isNameManuallyEdited.value = false;
  isApplyingAutoName = false;
}

function canAutoOverwriteName(): boolean {
  const current = inputName.value;
  return !isNameManuallyEdited.value || current.trim() === '' || current === lastAutoName.value;
}

/** 自動解析不到名稱時，以網址中的搜尋代碼（search ID）作為名稱，確保連線可辨識。 */
function fallbackNameForUrl(rawUrl: string): string {
  return parseTradeSearchUrl(stripLiveSuffix(rawUrl.trim()))?.searchId ?? '';
}

async function syncAutoNameForUrl(rawUrl: string): Promise<void> {
  const seq = ++autoNameSeq;
  const trimmedUrl = rawUrl.trim();
  if (!trimmedUrl) {
    if (canAutoOverwriteName()) {
      applyAutoName('');
    }
    return;
  }

  const decoded = await decodeTradeSearchUrl(trimmedUrl);
  if (seq !== autoNameSeq || !props.open) return;

  if (!decoded) {
    if (canAutoOverwriteName()) {
      applyAutoName(fallbackNameForUrl(trimmedUrl));
    }
    return;
  }

  const initialMeta = extractQueryMetadata(decoded.query, decoded.gameVersion);
  if (canAutoOverwriteName() && seq === autoNameSeq && props.open) {
    applyAutoName(initialMeta.suggestedName || decoded.searchId);
  }

  await loadTradeDictionaries(decoded.gameVersion);
  if (seq !== autoNameSeq || !props.open) return;

  const finalMeta = extractQueryMetadata(decoded.query, decoded.gameVersion);
  if (canAutoOverwriteName() && seq === autoNameSeq && props.open) {
    applyAutoName(finalMeta.suggestedName || decoded.searchId);
  }
}

watch(
  inputName,
  (newName) => {
    if (isApplyingAutoName) return;
    if (newName.trim() === '') {
      isNameManuallyEdited.value = false;
      lastAutoName.value = '';
    } else if (newName !== lastAutoName.value) {
      isNameManuallyEdited.value = true;
    }
  },
  { flush: 'sync' },
);

watch(
  inputUrl,
  (newUrl) => {
    validationError.value = '';
    if (isApplyingAutoName) return;
    pendingAutoNamePromise = syncAutoNameForUrl(newUrl);
  },
  { flush: 'sync' },
);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      bindSourceController(props.sourceController);
      resetForm();
      nextTick(() => {
        if (activeMode.value === 'url') {
          urlInputRef.value?.focus();
        }
      });
    } else {
      resetForm();
    }
  },
);

async function handleSubmit() {
  if (isSubmitting.value) return;
  const url = inputUrl.value.trim();
  if (!url) return;

  isSubmitting.value = true;
  validationError.value = '';

  try {
    if (pendingAutoNamePromise) {
      await pendingAutoNamePromise;
    }

    const sourceCtrl = props.sourceController;
    if (!sourceCtrl || typeof sourceCtrl.addTemporarySearch !== 'function') {
      validationError.value = t('liveSearch.console.notReady');
      return;
    }

    const nameOpt = inputName.value.trim();
    const outcome = await sourceCtrl.addTemporarySearch(url, { name: nameOpt });

    if (outcome.success) {
      const sourceId = 'sourceId' in outcome ? (outcome as any).sourceId : undefined;
      resetForm();
      emit('success', sourceId);
      emit('update:open', false);
    } else {
      const errorMsg = outcome.error || t('common.sendToConsoleFailed');
      validationError.value = errorMsg;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : t('common.sendToConsoleFailed');
    validationError.value = msg;
    dispatchPoeEvent('poexd-toast', {
      message: msg,
      tone: 'error',
      durationMs: 3000,
    });
  } finally {
    isSubmitting.value = false;
  }
}

async function handleEnableSelectedBookmarks() {
  if (isSubmitting.value || selectedBookmarkIds.value.size === 0) return;
  const sourceCtrl = props.sourceController;
  if (!sourceCtrl || typeof sourceCtrl.enableMany !== 'function') {
    validationError.value = t('liveSearch.console.notReady');
    return;
  }

  isSubmitting.value = true;
  validationError.value = '';
  try {
    const ids = collectDedupedSelectedIds();
    const outcome = await sourceCtrl.enableMany(ids);
    const toast = resolveBatchEnableToast(outcome);
    dispatchPoeEvent('poexd-toast', {
      message: toast.message,
      tone: toast.tone,
      durationMs: 3000,
    });
    if (outcome.succeeded > 0 || !outcome.rejectReason) {
      resetForm();
      emit('success', ids[0]);
      emit('update:open', false);
    } else {
      validationError.value = outcome.error || t('liveSearch.tempDialog.enableBookmarksFailed');
    }
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : t('liveSearch.tempDialog.enableBookmarksFailed');
    validationError.value = msg;
    dispatchPoeEvent('poexd-toast', {
      message: msg,
      tone: 'error',
      durationMs: 3000,
    });
  } finally {
    isSubmitting.value = false;
  }
}

onUnmounted(() => {
  unsubSource?.();
  unsubSource = null;
  resetForm();
});
</script>

<template>
  <Dialog :open="open" @update:open="handleOpenUpdate">
    <DialogContent
      layer="system"
      class="flex h-auto max-h-[min(var(--pxd-temporary-search-dialog-max-height,560px),calc(100vh-32px))] w-[var(--pxd-temporary-search-dialog-width)] max-w-[calc(100vw-32px)] flex-col gap-[var(--pxd-space-md)] p-[var(--pxd-pane-padding)]"
    >
      <div
        data-test="temporary-search-dialog"
        class="flex flex-col gap-[var(--pxd-space-md)] w-full min-w-0"
      >
        <DialogHeader class="shrink-0 text-left pr-[var(--pxd-space-2xl)]">
          <DialogTitle
            class="text-[length:var(--pxd-font-section-title)] font-bold tracking-[0.5px]"
          >
            {{ t('liveSearch.console.addConnectionTitle') }}
          </DialogTitle>
          <DialogDescription
            class="text-[length:var(--pxd-font-caption)] text-muted-foreground m-0"
          >
            {{ t('liveSearch.tempDialog.desc', { league: currentLeagueDisplay }) }}
          </DialogDescription>
        </DialogHeader>

        <!-- 模式切換 Tabs -->
        <div
          data-test="add-connection-mode-tabs"
          class="grid grid-cols-2 gap-[var(--pxd-space-xs)] rounded-md bg-muted/50 p-1 shrink-0"
        >
          <button
            type="button"
            data-test="tab-bookmarks"
            class="px-2.5 py-1 rounded-sm text-[length:var(--pxd-font-caption)] font-medium transition-colors cursor-pointer"
            :class="
              activeMode === 'bookmarks'
                ? 'bg-background text-foreground shadow-sm font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            "
            @click="activeMode = 'bookmarks'"
          >
            {{ t('liveSearch.console.tabBookmarks') }}
          </button>
          <button
            type="button"
            data-test="tab-url"
            class="px-2.5 py-1 rounded-sm text-[length:var(--pxd-font-caption)] font-medium transition-colors cursor-pointer"
            :class="
              activeMode === 'url'
                ? 'bg-background text-foreground shadow-sm font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            "
            @click="activeMode = 'url'"
          >
            {{ t('liveSearch.console.tabUrl') }}
          </button>
        </div>

        <!-- Tab 1: 從書籤挑選 -->
        <div
          v-show="activeMode === 'bookmarks'"
          data-test="bookmark-picker-panel"
          class="flex flex-col gap-[var(--pxd-space-sm)] w-full min-w-0"
        >
          <div class="relative flex items-center shrink-0">
            <Search
              class="pointer-events-none absolute left-2.5 size-[var(--control-icon-sm,14px)] text-muted-foreground"
            />
            <Input
              v-model="pickerSearchQuery"
              type="text"
              size="sm"
              data-test="bookmark-picker-search"
              :placeholder="t('bookmark.search.placeholder')"
              class="w-full pl-8 pr-7 text-[length:var(--pxd-font-caption)]"
              @keydown.esc="runIfNotComposing($event, handleCancel, { stop: true })"
            />
            <Button
              v-if="pickerSearchQuery"
              type="button"
              variant="ghost"
              size="icon-sm"
              class="absolute right-1"
              :title="t('common.clearSearch')"
              @click="pickerSearchQuery = ''"
            >
              <X />
            </Button>
          </div>

          <ScrollAreaRoot class="relative w-full overflow-hidden shrink-0">
            <ScrollAreaViewport data-test="bookmark-picker-list" class="max-h-[280px] w-full pr-1">
              <div class="flex flex-col gap-[var(--pxd-bookmark-tree-gap)]">
                <div
                  v-if="filteredBookmarkGroups.length === 0"
                  data-test="bookmark-picker-empty"
                  class="shrink-0 py-6 px-3 text-center text-[length:var(--pxd-font-caption)] text-muted-foreground border border-dashed border-border rounded-md"
                >
                  {{
                    bookmarkGroups.length === 0
                      ? t('liveSearch.tempDialog.noBookmarksInLeague', {
                          league: currentLeagueDisplay,
                        })
                      : t('liveSearch.tempDialog.noBookmarksMatching')
                  }}
                </div>

                <div
                  v-for="group in filteredBookmarkGroups"
                  :key="group.id"
                  :data-picker-group-id="group.id"
                  data-test="bookmark-picker-group"
                  class="shrink-0 flex flex-col rounded-md border border-border bg-card"
                >
                  <div
                    class="shrink-0 w-full min-h-[var(--control-height-sm,28px)] flex items-center justify-between gap-[var(--pxd-space-sm)] px-[var(--pxd-space-md)] py-[var(--pxd-bookmark-row-padding-y)] bg-muted/40 hover:bg-muted/70 rounded-t-md"
                  >
                    <button
                      type="button"
                      :data-test="`picker-group-toggle-${group.id}`"
                      class="shrink-0 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                      :title="
                        isGroupAllSelected(group.id)
                          ? t('liveSearch.tempDialog.deselectAllFolder')
                          : t('liveSearch.tempDialog.selectAllFolder')
                      "
                      :disabled="getGroupSelectableItems(group.id).length === 0"
                      @click.stop="toggleGroupSelection(group.id)"
                    >
                      <span
                        class="flex shrink-0 items-center justify-center rounded-sm border"
                        :class="[
                          FORM_INDICATOR_SPECS.checkbox.sizeClass,
                          isGroupAllSelected(group.id)
                            ? 'bg-primary border-primary text-primary-foreground'
                            : 'border-border bg-background',
                        ]"
                      >
                        <Check
                          v-if="isGroupAllSelected(group.id)"
                          :class="FORM_INDICATOR_SPECS.checkbox.indicatorClass"
                        />
                      </span>
                    </button>

                    <button
                      type="button"
                      :data-test="`picker-group-collapse-${group.id}`"
                      :aria-expanded="!isPickerGroupCollapsed(group.id)"
                      class="flex items-center justify-between gap-[var(--pxd-space-sm)] min-w-0 flex-1 text-left cursor-pointer"
                      @click="togglePickerGroupCollapse(group.id)"
                    >
                      <div class="flex items-center gap-[var(--pxd-space-sm)] min-w-0 flex-1">
                        <Folder
                          class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground"
                        />
                        <span class="truncate text-[length:var(--pxd-font-caption)] font-semibold">
                          {{ getGroupDisplayPath(group) }}
                        </span>
                      </div>
                      <div class="shrink-0 flex items-center gap-1">
                        <span
                          class="text-[length:var(--pxd-font-micro)] text-muted-foreground font-mono"
                        >
                          {{ t('liveSearch.tempDialog.itemCount', { count: group.items.length }) }}
                        </span>
                        <ChevronDown
                          class="size-[var(--control-icon-sm,14px)] shrink-0 text-muted-foreground transition-transform duration-150"
                          :class="{ '-rotate-90': isPickerGroupCollapsed(group.id) }"
                        />
                      </div>
                    </button>
                  </div>

                  <div
                    v-if="!isPickerGroupCollapsed(group.id) && group.items.length > 0"
                    class="shrink-0 flex flex-col divide-y divide-border/40 px-[var(--pxd-space-sm)] py-[var(--pxd-bookmark-folder-body-padding-y)]"
                  >
                    <button
                      v-for="item in group.items"
                      :key="item.id"
                      type="button"
                      :data-test="`picker-bookmark-${item.id}`"
                      class="shrink-0 w-full min-h-[var(--control-height-sm,28px)] flex items-center justify-between gap-[var(--pxd-space-sm)] py-[var(--pxd-bookmark-row-padding-y)] px-[var(--pxd-space-xs)] rounded-sm text-left transition-colors"
                      :class="
                        isItemSelectable(item.id)
                          ? 'hover:bg-muted/50 cursor-pointer'
                          : 'opacity-55 cursor-not-allowed'
                      "
                      :disabled="!isItemSelectable(item.id)"
                      @click="toggleBookmarkSelection(item)"
                    >
                      <div class="flex items-center gap-[var(--pxd-space-sm)] min-w-0 flex-1">
                        <span
                          class="flex shrink-0 items-center justify-center rounded-sm border"
                          :class="[
                            FORM_INDICATOR_SPECS.checkbox.sizeClass,
                            isBookmarkSelected(item.id)
                              ? 'bg-primary border-primary text-primary-foreground'
                              : 'border-border bg-background',
                          ]"
                        >
                          <Check
                            v-if="isBookmarkSelected(item.id)"
                            :class="FORM_INDICATOR_SPECS.checkbox.indicatorClass"
                          />
                        </span>
                        <img
                          v-if="item.coverImageUrl"
                          :src="item.coverImageUrl"
                          class="size-[var(--control-height-sm)] shrink-0 object-contain"
                          alt=""
                        />
                        <span class="truncate text-[length:var(--pxd-font-caption)]">
                          {{ item.name }}
                        </span>
                      </div>
                      <span
                        v-if="!isItemSelectable(item.id)"
                        class="shrink-0 text-[length:var(--pxd-font-micro)] text-status-success font-medium"
                      >
                        {{ getItemBadge(item.id) }}
                      </span>
                      <span
                        v-else-if="isDuplicateCanonicalSelected(item)"
                        class="shrink-0 text-[length:var(--pxd-font-micro)] text-muted-foreground font-medium"
                      >
                        {{ t('liveSearch.tempDialog.duplicateUrl') }}
                      </span>
                      <span
                        v-else-if="isBookmarkInSessionPaused(item)"
                        data-test="picker-bookmark-in-session"
                        class="shrink-0 text-[length:var(--pxd-font-micro)] text-muted-foreground font-medium"
                      >
                        {{ t('liveSearch.tempDialog.alreadyInSession') }}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </ScrollAreaViewport>
            <ScrollBar />
            <ScrollAreaCorner />
          </ScrollAreaRoot>

          <DialogFooter
            class="flex items-center justify-between gap-[var(--pxd-space-xs)] mt-[var(--pxd-space-xs)] shrink-0"
          >
            <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground font-mono">
              {{ t('liveSearch.tempDialog.selectedCount', { count: selectedBookmarkIds.size }) }}
            </span>
            <div class="flex items-center gap-[var(--pxd-space-xs)]">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-test="btn-picker-cancel"
                :disabled="isSubmitting"
                @click="handleCancel"
              >
                {{ t('common.cancel') }}
              </Button>
              <Button
                type="button"
                size="sm"
                data-test="btn-enable-selected-bookmarks"
                :disabled="isSubmitting || selectedBookmarkIds.size === 0"
                @click="handleEnableSelectedBookmarks"
              >
                {{
                  isSubmitting
                    ? t('liveSearch.tempDialog.starting')
                    : t('liveSearch.tempDialog.enableSelected', { count: selectedBookmarkIds.size })
                }}
              </Button>
            </div>
          </DialogFooter>
        </div>

        <!-- Tab 2: 輸入搜尋網址 -->
        <form
          v-show="activeMode === 'url'"
          data-test="temporary-search-form"
          class="flex flex-col gap-[var(--pxd-field-gap)]"
          @submit.prevent="handleSubmit"
        >
          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <label
              for="temporary-search-input-url"
              class="text-[length:var(--pxd-font-caption)] font-medium text-foreground"
            >
              {{ t('liveSearch.tempDialog.urlLabel') }}
            </label>
            <Input
              id="temporary-search-input-url"
              ref="urlInputRef"
              v-model="inputUrl"
              type="text"
              size="sm"
              data-test="input-url"
              placeholder="https://www.pathofexile.com/trade/search/..."
              class="font-mono text-[length:var(--pxd-font-caption)]"
              :disabled="isSubmitting"
              @keydown.esc="runIfNotComposing($event, handleCancel, { stop: true })"
            />
            <span
              v-if="validationError"
              data-test="url-validation-error"
              class="text-[length:var(--pxd-font-caption)] text-destructive font-medium"
            >
              {{ validationError }}
            </span>
          </div>

          <div class="flex flex-col gap-[var(--pxd-space-xs)]">
            <label
              for="temporary-search-input-name"
              class="text-[length:var(--pxd-font-caption)] font-medium text-foreground"
            >
              {{ t('liveSearch.tempDialog.nameLabel') }}
            </label>
            <Input
              id="temporary-search-input-name"
              v-model="inputName"
              type="text"
              size="sm"
              data-test="input-name"
              :placeholder="t('liveSearch.tempDialog.autoNameHint')"
              class="text-[length:var(--pxd-font-caption)]"
              :disabled="isSubmitting"
              @keydown.esc="runIfNotComposing($event, handleCancel, { stop: true })"
            />
          </div>

          <DialogFooter
            class="flex items-center justify-end gap-[var(--pxd-space-xs)] mt-[var(--pxd-space-md)]"
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-test="btn-cancel"
              :disabled="isSubmitting"
              @click="handleCancel"
            >
              {{ t('common.cancel') }}
            </Button>
            <Button
              type="submit"
              size="sm"
              data-test="btn-start"
              :disabled="isSubmitting || !inputUrl.trim()"
            >
              {{
                isSubmitting
                  ? t('liveSearch.tempDialog.starting')
                  : t('liveSearch.tempDialog.startBtn')
              }}
            </Button>
          </DialogFooter>
        </form>
      </div>
    </DialogContent>
  </Dialog>
</template>
