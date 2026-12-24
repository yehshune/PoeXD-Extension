<script setup lang="ts">
/**
 * 快捷篩選滑鼠移入展開的選值彈窗：
 * - Reka `Popover` 自動處理翻轉與防裁切，傳送到浮動 Shadow Host，使用固定的頁內配色並跟隨 Scale × Density。
 * - 數值：點數字填進目前選中的輸入框（最小／最大），「剛好」同時寫入兩者；數字格永遠貼近觸發按鈕那一側。
 * - 是／否：一列「不限｜是｜否」；選項：單欄清單，第一項是「不限」。
 */
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { t } from '@/utils/i18n';
import type { FilterShortcutViewEntry } from '@/entrypoints/content/logic/filter-shortcut-controller';
import type { FilterShortcutNumericValue, FilterShortcutsPosition } from '@/utils/filter-shortcuts';
import {
  parseOptionalDecimal,
  readOptionalDecimal,
  type NumericPickTarget,
} from '@/utils/filter-shortcut-draft';

const {
  entry,
  title,
  open = false,
  barPosition = 'bottom',
} = defineProps<{
  entry: FilterShortcutViewEntry;
  title: string;
  open?: boolean;
  barPosition?: FilterShortcutsPosition;
}>();

const emit = defineEmits<{
  setNumeric: [value: FilterShortcutNumericValue | null];
  pickOption: [value: string];
  clear: [];
  close: [];
  /** 使用者在選單內完成操作（與點外面關閉不同，焦點要還給按鈕） */
  finish: [];
  contentEnter: [];
  contentLeave: [];
  escape: [];
}>();

const headerRef = useTemplateRef<HTMLElement>('headerRef');

/** 鍵盤開啟時把焦點移進彈窗的第一個可操作控制項（彈窗傳送到另一個 Shadow Host，需在此處理）。 */
const focusFirstControl = async () => {
  await nextTick();
  const content = headerRef.value?.parentElement;
  content?.querySelector<HTMLElement>('input, button:not([disabled])')?.focus();
};

const inferDefaultTarget = (): NumericPickTarget => {
  const { defaultMin, defaultMax } = entry.definition;
  if (defaultMin !== undefined && defaultMax !== undefined && defaultMin === defaultMax) {
    return 'exact';
  }
  if (defaultMin === undefined && defaultMax !== undefined) {
    return 'max';
  }
  return 'min';
};

const minText = shallowRef(
  entry.activeNumeric?.min !== undefined ? String(entry.activeNumeric.min) : '',
);
const maxText = shallowRef(
  entry.activeNumeric?.max !== undefined ? String(entry.activeNumeric.max) : '',
);
const isTyping = shallowRef(false);
/** 開始輸入時官方欄位的值：打到一半變成最小大於最大時，要還原成這個 */
let appliedBeforeTyping: FilterShortcutNumericValue | null = null;
let hasWrittenTyping = false;
/** 剛寫入、官方欄位還沒回讀的值 */
let pendingWrite: FilterShortcutNumericValue | null | undefined;
const writeNumeric = (value: FilterShortcutNumericValue | null) => {
  pendingWrite = value;
  emit('setNumeric', value);
};

defineExpose({ focusFirstControl, isTyping: () => isTyping.value });

const pickTarget = shallowRef<NumericPickTarget>(inferDefaultTarget());

const showAppliedNumeric = () => {
  const { min, max } = entry.activeNumeric ?? {};
  minText.value = min !== undefined ? String(min) : '';
  maxText.value = max !== undefined ? String(max) : '';
};

watch(
  () => [entry.key, entry.activeNumeric?.min, entry.activeNumeric?.max] as const,
  ([key], [previousKey]) => {
    pendingWrite = undefined;
    // 輸入中的文字以使用者為準，不被上一次寫入的回讀值蓋掉
    if (key === previousKey && isTyping.value) return;
    showAppliedNumeric();
  },
);

watch(
  () => entry.key,
  () => {
    pickTarget.value = inferDefaultTarget();
  },
);

// 關閉時內容直接卸載，輸入框不一定會送出 blur；沒寫入官方欄位的文字也不留到下次開啟
watch(
  () => open,
  () => {
    isTyping.value = false;
    pendingWrite = undefined;
    showAppliedNumeric();
  },
);

const canReset = computed(() => entry.status === 'on' || entry.hasRememberedValue);

/** 最低值大於最高值時不套用，避免搜尋出零筆，並在輸入框下方提示 */
const isRangeReversed = computed(() => {
  const min = readOptionalDecimal(minText.value);
  const max = readOptionalDecimal(maxText.value);
  return min !== undefined && max !== undefined && min > max;
});

const emitNumericText = () => {
  const min = parseOptionalDecimal(minText.value);
  const max = parseOptionalDecimal(maxText.value);
  if (!min.ok || !max.ok) return;
  if (isRangeReversed.value) {
    // 每打一個字就會寫入；例如 50–100 的最小值改打 150，此時官方欄位已經是 15–100
    if (hasWrittenTyping) writeNumeric(appliedBeforeTyping);
    hasWrittenTyping = false;
    return;
  }
  hasWrittenTyping = isTyping.value;
  writeNumeric({
    ...(min.value !== undefined ? { min: min.value } : {}),
    ...(max.value !== undefined ? { max: max.value } : {}),
  });
};

/** 「剛好」時兩格同步 */
const handleBoundInput = (bound: 'min' | 'max', value: string | number) => {
  const text = String(value);
  if (bound === 'min' || pickTarget.value === 'exact') minText.value = text;
  if (bound === 'max' || pickTarget.value === 'exact') maxText.value = text;
  emitNumericText();
};

const handleInputFocus = (target: 'min' | 'max') => {
  isTyping.value = true;
  appliedBeforeTyping = pendingWrite === undefined ? entry.activeNumeric : pendingWrite;
  hasWrittenTyping = false;
  if (pickTarget.value !== 'exact') pickTarget.value = target;
};

const toggleExact = () => {
  if (pickTarget.value === 'exact') {
    pickTarget.value = 'min';
    return;
  }
  pickTarget.value = 'exact';
  const value = minText.value || maxText.value;
  if (!value || entry.status !== 'on') return;
  minText.value = value;
  maxText.value = value;
  emitNumericText();
};

const handleQuickNumberPick = (rawVal: number | string) => {
  const num = Number(rawVal);
  if (!Number.isFinite(num)) return;
  const currentMin = readOptionalDecimal(minText.value);
  const currentMax = readOptionalDecimal(maxText.value);

  // 新的一端超過另一端時捨棄另一端，避免寫出最小大於最大的條件
  const next: FilterShortcutNumericValue =
    pickTarget.value === 'exact'
      ? { min: num, max: num }
      : pickTarget.value === 'max'
        ? {
            ...(currentMin !== undefined && currentMin <= num ? { min: currentMin } : {}),
            max: num,
          }
        : {
            min: num,
            ...(currentMax !== undefined && currentMax >= num ? { max: currentMax } : {}),
          };
  minText.value = next.min === undefined ? '' : String(next.min);
  maxText.value = next.max === undefined ? '' : String(next.max);
  writeNumeric(next);
};

const isQuickNumberActive = (rawVal: number | string): boolean => {
  if (entry.status !== 'on' || !entry.activeNumeric) return false;
  const num = Number(rawVal);
  const { min, max } = entry.activeNumeric;
  if (pickTarget.value === 'exact') return min === num && max === num;
  if (pickTarget.value === 'max') return max === num;
  return min === num;
};

const isOptionSelected = (value: number | string) =>
  entry.status === 'on' && entry.activeOption !== null && entry.activeOption === String(value);

const handlePickAny = () => {
  emit('clear');
  emit('finish');
};

const isUnset = computed(() => entry.status !== 'on');

/** 正在輸入時游標移出不收合，點外面或按 Esc 才關閉 */
const handleMouseLeave = () => {
  if (!isTyping.value) emit('contentLeave');
};

const handleOpenChange = (nextOpen: boolean) => {
  if (!nextOpen) emit('close');
};
</script>

<template>
  <Popover :open="open" @update:open="handleOpenChange">
    <PopoverTrigger as-child>
      <slot />
    </PopoverTrigger>

    <PopoverContent
      :side="barPosition === 'top' ? 'bottom' : 'top'"
      align="center"
      :side-offset="6"
      :collision-padding="8"
      avoid-collisions
      class="group pointer-events-auto flex w-auto min-w-[min(var(--pxd-result-board-seller-popover-width,260px),calc(100vw-32px))] max-w-[min(var(--pxd-overlay-inspect-width,300px),calc(100vw-32px))] flex-col overflow-hidden p-0 shadow-xl"
      data-testid="filter-shortcut-popover"
      @open-auto-focus.prevent
      @close-auto-focus.prevent
      @mouseenter="emit('contentEnter')"
      @mouseleave="handleMouseLeave"
      @focusin="emit('contentEnter')"
      @focusout="emit('contentLeave')"
      @escape-key-down="emit('escape')"
      @click.stop
    >
      <header
        ref="headerRef"
        class="flex items-center justify-between gap-[var(--pxd-space-md)] border-b border-border px-[var(--pxd-space-lg)] py-[var(--pxd-space-sm)]"
      >
        <span
          class="min-w-0 truncate text-[length:var(--pxd-font-secondary)] font-medium text-foreground"
        >
          {{ title }}
        </span>
        <Button
          v-if="entry.kind === 'numeric'"
          type="button"
          variant="ghost"
          size="sm"
          class="shrink-0 text-muted-foreground hover:text-foreground"
          :disabled="!canReset"
          :title="t('filterShortcuts.clearOneTooltip')"
          data-testid="shortcut-popover-clear"
          @click="emit('clear')"
        >
          {{ t('filterShortcuts.clearOne') }}
        </Button>
      </header>

      <div
        v-if="entry.kind === 'numeric'"
        class="flex flex-col gap-[var(--pxd-space-lg)] p-[var(--pxd-space-lg)] group-data-[side=bottom]:flex-col-reverse"
      >
        <form
          class="flex items-center gap-[var(--pxd-space-sm)]"
          data-testid="shortcut-manual-form"
          @submit.prevent="emit('finish')"
        >
          <Input
            :model-value="minText"
            inputmode="decimal"
            size="sm"
            class="min-w-0 flex-1 tabular-nums"
            :class="{ 'border-primary': pickTarget !== 'max' }"
            :placeholder="t('filterShortcuts.minPlaceholder')"
            :aria-label="t('filterShortcuts.minPlaceholder')"
            data-testid="shortcut-manual-min"
            @update:model-value="handleBoundInput('min', $event)"
            @focus="handleInputFocus('min')"
            @blur="isTyping = false"
          />
          <span class="shrink-0 text-muted-foreground">–</span>
          <Input
            :model-value="maxText"
            inputmode="decimal"
            size="sm"
            class="min-w-0 flex-1 tabular-nums"
            :class="{ 'border-primary': pickTarget !== 'min' }"
            :placeholder="t('filterShortcuts.maxPlaceholder')"
            :aria-label="t('filterShortcuts.maxPlaceholder')"
            data-testid="shortcut-manual-max"
            @update:model-value="handleBoundInput('max', $event)"
            @focus="handleInputFocus('max')"
            @blur="isTyping = false"
          />
          <Button
            type="button"
            size="sm"
            :variant="pickTarget === 'exact' ? 'default' : 'outline'"
            :aria-pressed="pickTarget === 'exact'"
            data-testid="shortcut-target-exact"
            @click="toggleExact"
          >
            {{ t('filterShortcuts.target.exact') }}
          </Button>
        </form>

        <p
          v-if="isRangeReversed"
          role="alert"
          class="text-[length:var(--pxd-font-caption)] text-destructive"
          data-testid="shortcut-manual-error"
        >
          {{ t('filterShortcuts.reversedRange') }}
        </p>

        <ScrollArea
          v-if="entry.options.length > 0"
          viewport-class="max-h-[min(var(--pxd-menu-max-height,240px),40vh)]"
        >
          <div class="grid grid-cols-5 gap-[var(--pxd-space-xs)]">
            <Button
              v-for="opt in entry.options"
              :key="String(opt.value)"
              type="button"
              size="sm"
              :variant="isQuickNumberActive(opt.value) ? 'default' : 'outline'"
              class="min-w-0 justify-center px-1 tabular-nums"
              :data-shortcut-option="String(opt.value)"
              @click="handleQuickNumberPick(opt.value)"
            >
              <span class="truncate">{{ opt.label }}</span>
            </Button>
          </div>
        </ScrollArea>
      </div>

      <div
        v-else-if="entry.kind === 'boolean'"
        class="grid grid-cols-3 gap-[var(--pxd-space-xs)] p-[var(--pxd-space-lg)]"
      >
        <Button
          type="button"
          size="sm"
          :variant="isUnset ? 'default' : 'outline'"
          data-testid="shortcut-option-any"
          @click="handlePickAny"
        >
          {{ t('filterShortcuts.anyValue') }}
        </Button>
        <Button
          v-for="opt in entry.options"
          :key="String(opt.value)"
          type="button"
          size="sm"
          :variant="isOptionSelected(opt.value) ? 'default' : 'outline'"
          :data-shortcut-option="String(opt.value)"
          @click="emit('pickOption', String(opt.value))"
        >
          {{ opt.label }}
        </Button>
      </div>

      <ScrollArea v-else viewport-class="max-h-[min(var(--pxd-menu-max-height,240px),45vh)]">
        <div class="flex flex-col p-[var(--pxd-space-sm)]">
          <Button
            type="button"
            size="sm"
            :variant="isUnset ? 'default' : 'ghost'"
            class="min-w-0 justify-start"
            data-testid="shortcut-option-any"
            @click="handlePickAny"
          >
            {{ t('filterShortcuts.anyValue') }}
          </Button>
          <Button
            v-for="opt in entry.options"
            :key="String(opt.value)"
            type="button"
            size="sm"
            :variant="isOptionSelected(opt.value) ? 'default' : 'ghost'"
            class="min-w-0 justify-start"
            :data-shortcut-option="String(opt.value)"
            @click="emit('pickOption', String(opt.value))"
          >
            <span class="truncate">{{ opt.label }}</span>
          </Button>
        </div>
      </ScrollArea>
    </PopoverContent>
  </Popover>
</template>
