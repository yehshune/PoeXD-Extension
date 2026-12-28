<script setup lang="ts">
import { computed } from 'vue';
import { Switch } from '@/components/ui/switch';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { getFeatureSwitch } from '@/utils/feature-switches';
import { t } from '@/utils/i18n';
import type { HotkeyPreferenceKey, Preferences } from '@/utils/preferences-contract';
import SettingsGroup from './SettingsGroup.vue';
import SettingsHotkeyInput from './SettingsHotkeyInput.vue';
import SettingsRow from './SettingsRow.vue';
import SettingsSubgroup from './SettingsSubgroup.vue';
import { SEARCH_TOGGLE_ROWS, type SettingsToggleRow } from './settings-toggle-rows';

const { preferenceState } = defineProps<{ preferenceState: Readonly<Preferences> }>();

const emit = defineEmits<{
  update: [patch: Partial<Preferences>];
}>();

const hotkeysSwitch = getFeatureSwitch('enable-hotkeys');
const smartSearchSwitch = getFeatureSwitch('enable-smart-search');

const smartSearchEnabled = computed({
  get: () => preferenceState.enableSearchTilde || preferenceState.enableFilterTilde,
  set: (enabled: boolean) => {
    emit('update', { enableSearchTilde: enabled, enableFilterTilde: enabled });
  },
});

const HOTKEY_LABEL_KEYS = {
  hotkeyFocus: 'settings.hotkeys.focusLabel',
  hotkeyClear: 'settings.hotkeys.clearLabel',
  hotkeyToggleSidebar: 'settings.hotkeys.toggleSidebarLabel',
} as const satisfies Record<HotkeyPreferenceKey, string>;

/** 同一組按鍵只能綁一個動作：新設定的按鍵和其他快捷鍵重複時，清除另一個並提示 */
const handleHotkeyChange = (key: HotkeyPreferenceKey, value: string) => {
  const conflict = (Object.keys(HOTKEY_LABEL_KEYS) as HotkeyPreferenceKey[]).find(
    (other) => other !== key && value && preferenceState[other] === value,
  );
  if (!conflict) {
    emit('update', { [key]: value });
    return;
  }
  emit('update', { [key]: value, [conflict]: '' });
  dispatchPoeEvent('poexd-toast', {
    message: t('settings.hotkeys.conflictCleared', {
      key: value,
      cleared: t(HOTKEY_LABEL_KEYS[conflict]),
    }),
  });
};

const setToggle = (key: SettingsToggleRow['key'], value: boolean | 'indeterminate') => {
  emit('update', { [key]: value === true } as Partial<Preferences>);
};
</script>

<template>
  <SettingsGroup :title="t('settings.group.searchForm')">
    <SettingsRow
      :label="t(smartSearchSwitch.labelKey)"
      :details="t('settings.smartSearch.tooltip')"
      :keywords="['~', t('settings.smartSearch.keywords')]"
      :control-id="smartSearchSwitch.id"
    >
      <Switch :id="smartSearchSwitch.id" v-model="smartSearchEnabled" />
    </SettingsRow>

    <SettingsRow
      v-for="row in SEARCH_TOGGLE_ROWS"
      :key="row.id"
      :label="t(row.labelKey)"
      :details="row.detailsKey && t(row.detailsKey)"
      :keywords="row.keywordsKey ? [t(row.keywordsKey)] : []"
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
  </SettingsGroup>

  <SettingsGroup :title="t('settings.group.hotkeys')">
    <SettingsRow :label="t(hotkeysSwitch.labelKey)" :control-id="hotkeysSwitch.id">
      <Switch
        :id="hotkeysSwitch.id"
        :model-value="preferenceState.enableHotkeys"
        @update:model-value="emit('update', { enableHotkeys: $event === true })"
      />
    </SettingsRow>
    <template v-if="preferenceState.enableHotkeys">
      <SettingsSubgroup
        data-settings-group="hotkeys-bindings"
        class="flex flex-col gap-[var(--pxd-space-sm)] pl-[var(--pxd-space-md)]"
      >
        <SettingsRow
          :label="t('settings.hotkeys.focusLabel')"
          :keywords="[t(hotkeysSwitch.labelKey)]"
        >
          <SettingsHotkeyInput
            :model-value="preferenceState.hotkeyFocus"
            :aria-label="t('settings.hotkeys.focusLabel')"
            @update:model-value="handleHotkeyChange('hotkeyFocus', $event)"
          />
        </SettingsRow>
        <SettingsRow
          :label="t('settings.hotkeys.clearLabel')"
          :keywords="[t(hotkeysSwitch.labelKey)]"
        >
          <SettingsHotkeyInput
            :model-value="preferenceState.hotkeyClear"
            :aria-label="t('settings.hotkeys.clearLabel')"
            @update:model-value="handleHotkeyChange('hotkeyClear', $event)"
          />
        </SettingsRow>
        <SettingsRow
          :label="t('settings.hotkeys.toggleSidebarLabel')"
          :keywords="[t(hotkeysSwitch.labelKey)]"
        >
          <SettingsHotkeyInput
            :model-value="preferenceState.hotkeyToggleSidebar"
            :aria-label="t('settings.hotkeys.toggleSidebarLabel')"
            @update:model-value="handleHotkeyChange('hotkeyToggleSidebar', $event)"
          />
        </SettingsRow>
      </SettingsSubgroup>
    </template>
  </SettingsGroup>
</template>
