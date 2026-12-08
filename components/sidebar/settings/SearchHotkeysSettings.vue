<script setup lang="ts">
import { computed } from 'vue';
import { Switch } from '@/components/ui/switch';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { t } from '@/utils/i18n';
import type { Preferences } from '@/utils/preferences-contract';
import SettingsHotkeyInput from './SettingsHotkeyInput.vue';
import SettingsRow from './SettingsRow.vue';
import SettingsSubgroup from './SettingsSubgroup.vue';
import { SEARCH_TOGGLE_ROWS, type SettingsToggleRow } from './settings-toggle-rows';

const {
  enableHotkeys,
  hotkeyFocus,
  hotkeyClear,
  enableSearchTilde,
  enableFilterTilde,
  preferenceState,
} = defineProps<{
  enableHotkeys: boolean;
  hotkeyFocus: string;
  hotkeyClear: string;
  enableSearchTilde: boolean;
  enableFilterTilde: boolean;
  preferenceState: Readonly<Preferences>;
}>();

const emit = defineEmits<{
  update: [patch: Partial<Preferences>];
}>();

const smartSearchEnabled = computed({
  get: () => enableSearchTilde || enableFilterTilde,
  set: (enabled: boolean) => {
    emit('update', { enableSearchTilde: enabled, enableFilterTilde: enabled });
  },
});

const handleHotkeyChange = (key: 'hotkeyFocus' | 'hotkeyClear', value: string) => {
  const otherKey: 'hotkeyFocus' | 'hotkeyClear' =
    key === 'hotkeyFocus' ? 'hotkeyClear' : 'hotkeyFocus';
  const otherValue = key === 'hotkeyFocus' ? hotkeyClear : hotkeyFocus;
  if (value && otherValue === value) {
    emit('update', { [key]: value, [otherKey]: '' });
    dispatchPoeEvent('poexd-toast', {
      message: t('settings.hotkeys.conflictCleared', {
        key: value,
        cleared: t(
          otherKey === 'hotkeyFocus'
            ? 'settings.hotkeys.focusLabel'
            : 'settings.hotkeys.clearLabel',
        ),
      }),
    });
    return;
  }
  emit('update', { [key]: value });
};

const setToggle = (key: SettingsToggleRow['key'], value: boolean | 'indeterminate') => {
  emit('update', { [key]: value === true } as Partial<Preferences>);
};
</script>

<template>
  <SettingsRow :label="t('settings.hotkeys.enable')" control-id="enable-hotkeys">
    <Switch
      id="enable-hotkeys"
      :model-value="enableHotkeys"
      @update:model-value="emit('update', { enableHotkeys: $event === true })"
    />
  </SettingsRow>
  <template v-if="enableHotkeys">
    <SettingsSubgroup
      data-settings-group="hotkeys-bindings"
      class="flex flex-col gap-[var(--pxd-space-sm)] pl-[var(--pxd-space-md)]"
    >
      <SettingsRow
        :label="t('settings.hotkeys.focusLabel')"
        :keywords="[t('settings.hotkeys.enable')]"
      >
        <SettingsHotkeyInput
          :model-value="hotkeyFocus"
          :aria-label="t('settings.hotkeys.focusLabel')"
          @update:model-value="handleHotkeyChange('hotkeyFocus', $event)"
        />
      </SettingsRow>
      <SettingsRow
        :label="t('settings.hotkeys.clearLabel')"
        :keywords="[t('settings.hotkeys.enable')]"
      >
        <SettingsHotkeyInput
          :model-value="hotkeyClear"
          :aria-label="t('settings.hotkeys.clearLabel')"
          @update:model-value="handleHotkeyChange('hotkeyClear', $event)"
        />
      </SettingsRow>
    </SettingsSubgroup>
  </template>

  <SettingsRow
    :label="t('settings.smartSearch.label')"
    :details="t('settings.smartSearch.tooltip')"
    :keywords="['~', t('settings.smartSearch.keywords')]"
    control-id="enable-smart-search"
    guide-target="search-input"
  >
    <Switch id="enable-smart-search" v-model="smartSearchEnabled" />
  </SettingsRow>

  <SettingsRow
    v-for="row in SEARCH_TOGGLE_ROWS"
    :key="row.id"
    :label="t(row.labelKey)"
    :details="t(row.detailsKey)"
    :keywords="row.keywordsKey ? [t(row.keywordsKey)] : []"
    :guide-target="row.guideTarget"
    :guide-disabled="!preferenceState[row.key]"
    :control-id="row.id"
  >
    <template #default="{ describedBy }">
      <Switch
        :id="row.id"
        :model-value="preferenceState[row.key]"
        :aria-describedby="describedBy"
        @update:model-value="setToggle(row.key, $event)"
      />
    </template>
  </SettingsRow>
</template>
