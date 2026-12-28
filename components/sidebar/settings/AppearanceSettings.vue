<script setup lang="ts">
/** 「側邊欄外觀」：配色、大小與側邊欄的位置 */
import { computed } from 'vue';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { clampFontSizeScale } from '@/utils/appearance-preferences';
import { t } from '@/utils/i18n';
import type { Preferences } from '@/utils/preferences-contract';
import FontSizeScaleControl from './FontSizeScaleControl.vue';
import SettingsGroup from './SettingsGroup.vue';
import SettingsRow from './SettingsRow.vue';
import ThemeCustomColorsSettings from './ThemeCustomColorsSettings.vue';
import { SIDEBAR_POSITION_OPTIONS } from './settings-ui-metadata';

const COMPACT_DENSITY_SCALE = 0.8;

const { preferenceState } = defineProps<{ preferenceState: Readonly<Preferences> }>();
const emit = defineEmits<{
  update: [patch: Partial<Preferences>];
  /** 只更新畫面、還不儲存（例如正在拖曳選色） */
  preview: [patch: Partial<Pick<Preferences, 'theme' | 'themeCustomOverrides'>>];
}>();

const isCompactDensity = computed({
  get: () => preferenceState.densityScale === COMPACT_DENSITY_SCALE,
  set: (checked: boolean) => emit('update', { densityScale: checked ? COMPACT_DENSITY_SCALE : 1 }),
});

const handleSidebarPositionChange = (value: unknown) => {
  const position = Array.isArray(value) ? value[0] : value;
  if (position === 'left' || position === 'right') emit('update', { sidebarPosition: position });
};
</script>

<template>
  <SettingsGroup :title="t('settings.group.colorsAndSize')">
    <ThemeCustomColorsSettings
      :theme="preferenceState.theme"
      :theme-custom-overrides="preferenceState.themeCustomOverrides"
      @sync-local-theme="emit('preview', $event)"
      @update-preferences="emit('update', $event)"
    />

    <SettingsRow :label="t('settings.fontSize.label')">
      <FontSizeScaleControl
        :scale="preferenceState.fontSizeScale"
        @update:scale="emit('update', { fontSizeScale: clampFontSizeScale($event) })"
      />
    </SettingsRow>

    <SettingsRow :label="t('settings.density.compactLabel')" control-id="density-compact">
      <Switch id="density-compact" v-model="isCompactDensity" />
    </SettingsRow>
  </SettingsGroup>

  <SettingsGroup :title="t('settings.group.position')">
    <SettingsRow :label="t('settings.sidebarPosition.label')">
      <ToggleGroup
        type="single"
        variant="outline"
        :model-value="preferenceState.sidebarPosition"
        class="w-[140px] shrink-0"
        @update:model-value="handleSidebarPositionChange"
      >
        <ToggleGroupItem
          v-for="opt in SIDEBAR_POSITION_OPTIONS"
          :key="opt.value"
          :value="opt.value"
          :aria-label="opt.label"
          size="sm"
          class="flex-1"
        >
          {{ opt.label }}
        </ToggleGroupItem>
      </ToggleGroup>
    </SettingsRow>

    <SettingsRow
      :label="t('settings.sidebarPinned.label')"
      :details="t('settings.sidebarPinned.tooltip')"
      :keywords="[t('settings.sidebarPinned.keywords')]"
      control-id="sidebar-pinned"
    >
      <template #default="{ describedBy }">
        <Switch
          id="sidebar-pinned"
          :model-value="preferenceState.sidebarPinned"
          :aria-describedby="describedBy"
          @update:model-value="emit('update', { sidebarPinned: $event === true })"
        />
      </template>
    </SettingsRow>
  </SettingsGroup>
</template>
