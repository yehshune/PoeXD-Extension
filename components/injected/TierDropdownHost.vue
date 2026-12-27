<script setup lang="ts">
import { computed, reactive, watch } from 'vue';
import { t } from '@/utils/i18n';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import {
  activeTierSlots,
  getTierLadderBound,
  getTierValues,
  type TierSlotDescriptor,
  type TierDropdownItemSpec,
} from '@/utils/tier-slot-registry';
import { getAtLeastBound } from '@/utils/tier-bound';
import TierScrollItems, { type TierPickIntent } from './TierScrollItems.vue';

/** 槽位目前套用在官方欄位的數值，以及對應到的階級（兩個 id 代表一段範圍，第一個是 Shift 延伸的起點） */
interface SlotSelection {
  min: string;
  max: string;
  tierIds: readonly string[];
}

const EMPTY_SELECTION: SlotSelection = Object.freeze({ min: '', max: '', tierIds: [] });

const selectionMap = reactive<Record<string, SlotSelection>>({});
const openStateMap = reactive<Record<string, boolean>>({});

// 移除不再存在的 slot key，避免長期瀏覽市集頁後累積無用狀態
watch(
  () => activeTierSlots.value.map((slot) => slot.key),
  (keys) => {
    const activeKeySet = new Set(keys);
    for (const key of Object.keys(selectionMap)) {
      if (!activeKeySet.has(key)) {
        delete selectionMap[key];
      }
    }
    for (const key of Object.keys(openStateMap)) {
      if (!activeKeySet.has(key)) {
        delete openStateMap[key];
      }
    }
  },
);

function findMatchingTierIds(slot: TierSlotDescriptor, minVal: string, maxVal: string): string[] {
  const min = minVal.trim();
  const max = maxVal.trim();
  if (!min && !max) return [];

  const tierItems = slot.items.filter((i) => i.type === 'tier');
  if (tierItems.length === 0) return [];

  // 1. 精確符合單一階級（min+max、或單邊 min/max）
  const exactSingle = tierItems.find((tier) => {
    const vals = getTierValues(tier);
    if (min && max) return vals.min === min && vals.max === max;
    if (min && !max) return vals.min === min;
    if (!min && max) return vals.max === max;
    return false;
  });
  if (exactSingle) return [exactSingle.id];

  // 2. 嘗試匹配連續階級區間（min 對應下限階級的 valMin、max 對應上限階級的 valMax）
  if (min && max) {
    const startTier = tierItems.find((tier) => getTierValues(tier).max === max);
    const endTier = tierItems.find((tier) => getTierValues(tier).min === min);
    if (startTier && endTier && startTier.id !== endTier.id) {
      // 負值詞綴的上下限落在相反的階級，統一以較高階為起點
      return tierItems
        .filter((tier) => tier === startTier || tier === endTier)
        .map((tier) => tier.id);
    }
  }

  return [];
}

/** 官方欄位沒變、且記住的階級在目前清單仍對應同樣數值時，沿用它以保留 Shift 的起點 */
function isSelectionCurrent(
  slot: TierSlotDescriptor,
  selection: SlotSelection,
  min: string,
  max: string,
): boolean {
  if (selection.tierIds.length === 0 || selection.min !== min || selection.max !== max) {
    return false;
  }
  const tierItems = slot.items.filter((i) => i.type === 'tier');
  const bounds = getTierSelectionBounds(tierItems, selection.tierIds);
  return (!min || bounds.min === min) && (!max || bounds.max === max);
}

function syncSelectionFromHost(slot: TierSlotDescriptor) {
  if (!slot.getCurrentValues) return;
  const current = slot.getCurrentValues();
  const min = current.min?.trim() || '';
  const max = current.max?.trim() || '';
  const previous = selectionMap[slot.key];
  if (previous && isSelectionCurrent(slot, previous, min, max)) return;
  selectionMap[slot.key] = { min, max, tierIds: findMatchingTierIds(slot, min, max) };
}

function handleOpenChange(slot: TierSlotDescriptor, open: boolean) {
  if (open) {
    syncSelectionFromHost(slot);
  }
  openStateMap[slot.key] = open;
}

const EMPTY_ID_SET: ReadonlySet<string> = new Set();

interface TierSlotView {
  slot: TierSlotDescriptor;
  headerActions: readonly TierDropdownItemSpec[];
  modGroupItems: readonly TierDropdownItemSpec[];
  hasModGroups: boolean;
  canSelectRange: boolean;
}

const slotViews = computed<readonly TierSlotView[]>(() =>
  activeTierSlots.value.map((slot) => {
    const headerActions: TierDropdownItemSpec[] = [];
    const modGroupItems: TierDropdownItemSpec[] = [];
    let valuedTierCount = 0;
    for (const item of slot.items) {
      if (item.type === 'switch_category' || item.type === 'trigger_modal') {
        headerActions.push(item);
      } else if (item.type === 'mod_group_option') {
        modGroupItems.push(item);
      } else if (item.type === 'tier' && (item.valMin || item.valMax)) {
        valuedTierCount += 1;
      }
    }
    return {
      slot,
      headerActions,
      modGroupItems,
      hasModGroups: modGroupItems.length > 0,
      canSelectRange: valuedTierCount > 1,
    };
  }),
);

function resolveSelectedTierIdSet(
  items: readonly TierDropdownItemSpec[],
  selectedTierIds: readonly string[],
): ReadonlySet<string> {
  if (selectedTierIds.length === 0) return EMPTY_ID_SET;
  if (selectedTierIds.length === 1) return new Set([selectedTierIds[0]]);
  const tierIds: string[] = [];
  let idx1 = -1;
  let idx2 = -1;
  for (const item of items) {
    if (item.type !== 'tier') continue;
    const tierIdx = tierIds.length;
    tierIds.push(item.id);
    if (idx1 === -1 && item.id === selectedTierIds[0]) idx1 = tierIdx;
    if (idx2 === -1 && item.id === selectedTierIds[1]) idx2 = tierIdx;
  }
  if (idx1 === -1 || idx2 === -1) return EMPTY_ID_SET;
  const start = Math.min(idx1, idx2);
  const end = Math.max(idx1, idx2);
  const selected = new Set<string>();
  for (let i = start; i <= end; i += 1) {
    selected.add(tierIds[i]);
  }
  return selected;
}

const selectedIdsBySlotKey = computed<ReadonlyMap<string, ReadonlySet<string>>>(() => {
  const map = new Map<string, ReadonlySet<string>>();
  for (const slot of activeTierSlots.value) {
    const sel = selectionMap[slot.key]?.tierIds;
    map.set(
      slot.key,
      sel && sel.length > 0 ? resolveSelectedTierIdSet(slot.items, sel) : EMPTY_ID_SET,
    );
  }
  return map;
});

function isSlotActive(slot: TierSlotDescriptor): boolean {
  const selection = selectionMap[slot.key];
  return Boolean(selection && (selection.min || selection.max || selection.tierIds.length > 0));
}

function getTierSelectionBounds(
  tierItems: TierDropdownItemSpec[],
  selectedIds: readonly string[],
): { min: string; max: string } {
  if (selectedIds.length === 0) return { min: '', max: '' };
  if (selectedIds.length === 1) {
    const item = tierItems.find((i) => i.id === selectedIds[0]);
    return item ? getTierValues(item) : { min: '', max: '' };
  }
  const idx1 = tierItems.findIndex((i) => i.id === selectedIds[0]);
  const idx2 = tierItems.findIndex((i) => i.id === selectedIds[1]);
  if (idx1 === -1 || idx2 === -1) return { min: '', max: '' };

  const start = Math.min(idx1, idx2);
  const end = Math.max(idx1, idx2);
  const inRange = tierItems.slice(start, end + 1);

  const mins: number[] = [];
  const maxes: number[] = [];
  for (const tier of inRange) {
    const values = getTierValues(tier);
    const nMin = parseFloat(values.min);
    const nMax = parseFloat(values.max);
    if (!Number.isNaN(nMin)) mins.push(nMin);
    if (!Number.isNaN(nMax)) maxes.push(nMax);
  }

  const minStr = mins.length > 0 ? String(Math.min(...mins)) : '';
  const maxStr = maxes.length > 0 ? String(Math.max(...maxes)) : '';
  return { min: minStr, max: maxStr };
}

/**
 * 選取階級並寫入官方欄位：
 * - at-least：填「至少此階」；再選同一階則清除
 * - exact：只找此階，最小與最大都填
 * - extend（Shift）：從已選的階級延伸到此階；還沒選過時先選此階並讓選單開著，等第二階
 */
function pickTier(slot: TierSlotDescriptor, item: TierDropdownItemSpec, intent: TierPickIntent) {
  const current = selectionMap[slot.key] ?? EMPTY_SELECTION;
  const tierItems = slot.items.filter((i) => i.type === 'tier');
  const anchorId = current.tierIds.find((id) => tierItems.some((tier) => tier.id === id));

  if (intent === 'extend' && anchorId !== undefined) {
    const tierIds = anchorId === item.id ? [item.id] : [anchorId, item.id];
    const { min, max } = getTierSelectionBounds(tierItems, tierIds);
    selectionMap[slot.key] = { min, max, tierIds };
    openStateMap[slot.key] = false;
    slot.onSelect({ ...item, valMin: min, valMax: max }, 'both');
    return;
  }

  const values = getTierValues(item);
  const mode =
    intent === 'exact' ? 'both' : getAtLeastBound(values, getTierLadderBound(slot.items));
  const min = mode === 'max' ? '' : values.min;
  const max = mode === 'min' ? '' : values.max;
  openStateMap[slot.key] = intent === 'extend';

  const isAlreadyApplied =
    current.tierIds.length === 1 &&
    anchorId === item.id &&
    current.min === min &&
    current.max === max;
  if (intent === 'at-least' && isAlreadyApplied) {
    selectionMap[slot.key] = EMPTY_SELECTION;
    slot.onSelect({ ...item, valMin: '', valMax: '' }, 'both');
    return;
  }

  selectionMap[slot.key] = { min, max, tierIds: [item.id] };
  slot.onSelect(item, mode);
}
</script>

<template>
  <template v-for="view in slotViews" :key="view.slot.key">
    <DropdownMenu
      v-if="view.slot.targetEl && view.slot.targetEl.isConnected"
      :open="openStateMap[view.slot.key]"
      @update:open="(open) => handleOpenChange(view.slot, open)"
    >
      <Teleport :to="view.slot.targetEl">
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            class="btn poexd-tier-trigger"
            :data-tier-slot-key="view.slot.key"
            :data-tier-active="isSlotActive(view.slot) ? 'true' : undefined"
            :title="t('tierDropdown.triggerTitle')"
            :aria-label="t('tierDropdown.triggerTitle')"
          >
            T
          </button>
        </DropdownMenuTrigger>
      </Teleport>

      <DropdownMenuContent
        side="bottom"
        align="end"
        :side-offset="4"
        :collision-padding="8"
        :hide-when-detached="true"
        class="overflow-hidden flex flex-col gap-[var(--pxd-space-xs)] max-h-[min(var(--pxd-tier-menu-max-height,420px),var(--reka-dropdown-menu-content-available-height,calc(100vh-32px)))]"
        :style="{ '--pxd-tier-menu-max-height': '420px' }"
      >
        <!-- 1. 頂部固定控制區：類別切換橫跨上方 -->
        <div class="flex flex-col shrink-0 gap-[var(--pxd-space-xs)]">
          <template v-for="item in view.headerActions" :key="item.id">
            <!-- 分類切換按鈕 (有目前類別時) -->
            <DropdownMenuItem
              v-if="item.type === 'switch_category'"
              size="sm"
              class="shrink-0 justify-between gap-[var(--pxd-space-xs)] text-primary font-medium cursor-pointer bg-muted/25 hover:bg-accent/50 focus:bg-transparent focus-visible:bg-accent/50 focus:text-primary border-b border-border/50 rounded-sm"
              @select="view.slot.onSelect(item)"
            >
              <template v-if="item.categoryLabel">
                <span class="font-semibold text-foreground truncate">{{ item.categoryLabel }}</span>
                <span
                  class="inline-flex items-center gap-[var(--pxd-space-xs)] px-[var(--pxd-space-xs)] py-0.5 rounded bg-primary/15 text-primary text-[length:var(--pxd-font-caption)] font-medium shrink-0"
                >
                  {{ t('tierDropdown.switchAction') }} ▾
                </span>
              </template>
              <span v-else class="w-full text-center">{{ item.label }}</span>
            </DropdownMenuItem>

            <!-- 分類選擇導引 (無特定類別時) -->
            <template v-else-if="item.type === 'trigger_modal'">
              <p
                data-slot="tier-category-hint"
                class="m-0 px-[var(--pxd-space-xs)] pt-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground"
              >
                {{ t('tierDropdown.selectCategoryHint') }}
              </p>
              <DropdownMenuItem
                size="sm"
                class="shrink-0 justify-center text-primary font-medium cursor-pointer hover:bg-accent/50 focus:bg-transparent focus-visible:bg-accent/50 focus:text-primary"
                @select="view.slot.onSelect(item)"
              >
                {{ item.label }}
              </DropdownMenuItem>
            </template>
          </template>
        </div>

        <!-- 2A. 多詞綴分組雙欄佈局：左側固定寬度可換行詞綴分組欄 + 右側 T 階清單 -->
        <div
          v-if="view.hasModGroups"
          data-slot="tier-split-layout"
          class="flex-1 min-h-0 flex items-stretch gap-[var(--pxd-space-xs)]"
        >
          <div
            data-slot="mod-group-column"
            class="w-[var(--pxd-menu-sub-width,192px)] max-w-[45vw] shrink-0 min-h-0 flex flex-col gap-[var(--pxd-space-xs)] border-r border-border/50 pr-[var(--pxd-space-xs)]"
          >
            <div
              class="px-[var(--pxd-space-xs)] py-0.5 text-[length:var(--pxd-font-secondary)] font-medium text-muted-foreground shrink-0 select-none"
            >
              {{ t('tierDropdown.switchModGroup') }}
            </div>
            <div
              class="flex-1 min-h-0 overflow-y-auto pxd-scrollbar flex flex-col gap-[var(--pxd-space-xs)] pr-1"
            >
              <button
                v-for="item in view.modGroupItems"
                :key="item.id"
                type="button"
                data-slot="mod-group-option"
                class="shrink-0 w-full text-left cursor-pointer rounded px-[var(--pxd-space-xs)] py-[var(--pxd-space-xs)] border-b border-border/40 last:border-b-0 border-l-2 transition-colors focus-visible:ring-1 focus-visible:ring-primary focus-visible:outline-hidden"
                :class="[
                  item.isActive
                    ? 'bg-primary/15 border-l-primary font-semibold text-primary'
                    : 'bg-transparent border-l-transparent text-foreground/85 hover:bg-accent/50 hover:text-foreground',
                ]"
                @click.stop="view.slot.onSelect(item)"
              >
                <span
                  class="flex items-start justify-between w-full min-w-0 gap-[var(--pxd-space-xs)]"
                >
                  <span class="flex flex-col min-w-0 gap-[var(--pxd-space-xs)] select-none">
                    <span
                      v-if="item.affinityLabel"
                      data-slot="mod-group-affinity"
                      class="text-[length:var(--pxd-font-caption)] font-medium leading-tight"
                      :class="item.isActive ? 'text-primary/90' : 'text-muted-foreground'"
                      >{{ item.affinityLabel }}</span
                    >
                    <span
                      class="whitespace-pre-line break-words text-[length:var(--pxd-font-body)] leading-snug"
                      >{{ item.label }}</span
                    >
                  </span>
                  <span
                    v-if="item.isActive"
                    class="text-primary text-[length:var(--pxd-font-caption)] shrink-0 font-bold mt-0.5"
                    >✓</span
                  >
                </span>
              </button>
            </div>
          </div>

          <div
            data-slot="tier-list-column"
            class="flex-1 min-w-0 min-h-0 flex flex-col gap-[var(--pxd-space-xs)]"
          >
            <TierScrollItems
              :items="view.slot.items"
              :selected-ids="selectedIdsBySlotKey.get(view.slot.key) ?? EMPTY_ID_SET"
              @pick="(item, intent) => pickTier(view.slot, item, intent)"
            />
          </div>
        </div>

        <!-- 2B. 單一分組單欄佈局：直接呈現下方資料滾動區 -->
        <TierScrollItems
          v-else
          :items="view.slot.items"
          :selected-ids="selectedIdsBySlotKey.get(view.slot.key) ?? EMPTY_ID_SET"
          @pick="(item, intent) => pickTier(view.slot, item, intent)"
        />

        <!-- 3. 底部提示：範圍是次要操作，只在有第二階可選時說明 -->
        <div
          v-if="view.canSelectRange"
          data-slot="tier-interaction-hint"
          class="shrink-0 border-t border-border/40 pt-1 px-1 text-center text-[length:var(--pxd-font-micro)] text-muted-foreground/80 select-none"
        >
          {{ t('tierDropdown.interactionHint') }}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  </template>
</template>
