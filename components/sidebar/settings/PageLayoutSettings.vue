<script setup lang="ts">
/** 「頁面版面」：官方頁面怎麼使用橫向空間，以及標頭、背景與網頁標題 */
import { Switch } from '@/components/ui/switch';
import { getFeatureSwitch } from '@/utils/feature-switches';
import { t } from '@/utils/i18n';
import type { Preferences } from '@/utils/preferences-contract';
import PageWidthSettings from './PageWidthSettings.vue';
import SettingsGroup from './SettingsGroup.vue';
import SettingsRow from './SettingsRow.vue';

const { preferenceState } = defineProps<{ preferenceState: Readonly<Preferences> }>();
const emit = defineEmits<{ update: [patch: Partial<Preferences>] }>();

const autoHideHeaderSwitch = getFeatureSwitch('enable-auto-hide-official-header');
</script>

<template>
  <SettingsGroup :title="t('settings.group.wideScreen')">
    <PageWidthSettings
      :two-column-enabled="preferenceState.enableTwoColumnLayout"
      :two-column-max-width="preferenceState.twoColumnMaxWidth"
      @update:two-column-enabled="emit('update', { enableTwoColumnLayout: $event })"
      @update:two-column-max-width="emit('update', { twoColumnMaxWidth: $event })"
    />
  </SettingsGroup>

  <SettingsGroup :title="t('settings.group.pageAppearance')">
    <SettingsRow
      :label="t(autoHideHeaderSwitch.labelKey)"
      :details="t('settings.autoHideOfficialHeader.tooltip')"
      :keywords="[t('settings.autoHideOfficialHeader.keywords')]"
      :control-id="autoHideHeaderSwitch.id"
    >
      <template #default="{ describedBy }">
        <Switch
          :id="autoHideHeaderSwitch.id"
          :model-value="preferenceState.enableAutoHideOfficialHeader"
          :aria-describedby="describedBy"
          @update:model-value="emit('update', { enableAutoHideOfficialHeader: $event === true })"
        />
      </template>
    </SettingsRow>

    <SettingsRow
      :label="t('settings.pureBackground.label')"
      :details="t('settings.pureBackground.tooltip')"
      :keywords="[t('popup.module.enablePureBackground.description')]"
      control-id="enable-pure-background"
    >
      <template #default="{ describedBy }">
        <Switch
          id="enable-pure-background"
          :model-value="preferenceState.enablePureBackground"
          :aria-describedby="describedBy"
          @update:model-value="emit('update', { enablePureBackground: $event === true })"
        />
      </template>
    </SettingsRow>

    <SettingsRow
      :label="t('settings.autoTitle.label')"
      :details="t('settings.autoTitle.tooltip')"
      :keywords="[t('popup.module.enableAutoTitle.description')]"
      control-id="enable-auto-title"
    >
      <template #default="{ describedBy }">
        <Switch
          id="enable-auto-title"
          :model-value="preferenceState.enableAutoTitle"
          :aria-describedby="describedBy"
          @update:model-value="emit('update', { enableAutoTitle: $event === true })"
        />
      </template>
    </SettingsRow>
  </SettingsGroup>
</template>
