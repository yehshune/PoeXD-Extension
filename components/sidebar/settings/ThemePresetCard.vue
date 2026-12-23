<script setup lang="ts">
import { computed } from 'vue';
import { resolveColorSchemeForHex, type ThemePresetValues } from '@/lib/theme/theme-contract';
import type { ThemeId } from '@/utils/preferences-contract';
import { t } from '@/utils/i18n';

/**
 * 主題選項：上方是縮小的搜尋結果（稀有物品名、詞綴數值、標價），下方是主題名稱。
 * 預覽區自己掛 data-poexd-theme，色階由 trade-skin.css 以該主題重新推導，所以和實際套用後一致。
 */
const { themeId, label, values, selected } = defineProps<{
  themeId: ThemeId;
  label: string;
  values: Readonly<ThemePresetValues>;
  selected: boolean;
}>();

const emit = defineEmits<{ select: [] }>();

const colorScheme = computed(() => resolveColorSchemeForHex(values.background));

/** 每張都帶入自己的色票：modern-dark 的顏色只定義在 host 上，不帶的話會沿用目前主題的顏色 */
const themeVariables = computed(() => ({
  '--background': values.background,
  '--foreground': values.foreground,
  '--primary': values.primary,
}));
</script>

<template>
  <button
    type="button"
    :aria-pressed="selected"
    :data-custom-preset="themeId"
    :title="label"
    class="theme-preset-card flex min-w-0 cursor-pointer flex-col border p-0 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    @click="emit('select')"
  >
    <span
      data-poexd-theme-preview
      :data-poexd-theme="themeId"
      :data-poexd-color-scheme="colorScheme"
      :style="themeVariables"
      class="theme-preset-preview flex w-full min-w-0 flex-col gap-[var(--pxd-space-xs)] px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-micro)] leading-snug"
      aria-hidden="true"
    >
      <span class="theme-preset-item truncate">{{ t('settings.theme.previewItem') }}</span>
      <span class="flex items-center justify-between gap-[var(--pxd-space-xs)] tabular-nums">
        <span>+108</span>
        <span class="theme-preset-price px-[var(--pxd-space-xs)]">5 div</span>
      </span>
    </span>
    <span
      class="theme-preset-label w-full flex-1 px-[var(--pxd-space-sm)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] leading-snug"
      >{{ label }}</span
    >
  </button>
</template>

<style scoped>
.theme-preset-card {
  border-color: var(--pxd-o-divider);
  background-color: var(--pxd-o-cell);
  color: var(--pxd-o-text);
}

.theme-preset-card:hover {
  background-color: var(--pxd-o-ctl);
}

.theme-preset-card[aria-pressed='true'] {
  border-color: var(--pxd-o-mark);
  background-color: var(--pxd-o-selected);
  color: var(--pxd-o-tab-fg);
}

/* 與書籤、歷史的「目前這一個」相同：左側一條主色線 */
.theme-preset-card[aria-pressed='true'] .theme-preset-label {
  box-shadow: inset 2px 0 0 var(--pxd-o-mark);
}

/* 稀有度色由 host 依亮暗決定並往下繼承，預覽的亮暗可能與 host 相反，所以在這裡重設（數值同 main.css） */
.theme-preset-preview {
  --pxd-rarity-rare: oklch(0.76 0.13 92);

  background-color: var(--pxd-o-panel);
  color: var(--pxd-o-text);
}

.theme-preset-preview[data-poexd-color-scheme='light'] {
  --pxd-rarity-rare: oklch(0.46 0.11 86);
}

.theme-preset-item {
  color: var(--pxd-rarity-rare);
}

.theme-preset-price {
  background-color: var(--pxd-o-tab);
  color: var(--pxd-o-tab-fg);
}
</style>
