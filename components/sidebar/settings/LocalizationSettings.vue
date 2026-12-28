<script setup lang="ts">
/** 「語言與資料」：介面語言、市集漢化與遊戲資料更新 */
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { t } from '@/utils/i18n';
import {
  buildMarketTranslationTogglePatch,
  type MarketTranslationNotice,
} from '@/utils/market-translation';
import type { DisplayLocalePreference, Preferences } from '@/utils/preferences-contract';
import type { PoeVersion } from '@/utils/trade-context';
import DataUpdateSettings from './DataUpdateSettings.vue';
import MarketTranslationSettings from './MarketTranslationSettings.vue';
import SettingsGroup from './SettingsGroup.vue';
import SettingsRow from './SettingsRow.vue';
import { DISPLAY_LOCALE_LABELS, DISPLAY_LOCALE_OPTIONS } from './settings-ui-metadata';

const { preferenceState } = defineProps<{
  preferenceState: Readonly<Preferences>;
  version: PoeVersion;
  hydrated: boolean;
  notice: MarketTranslationNotice;
}>();

const emit = defineEmits<{
  update: [patch: Partial<Preferences>];
  reload: [];
}>();
</script>

<template>
  <SettingsGroup :title="t('settings.group.language')">
    <SettingsRow
      :label="t('settings.displayLocale.label')"
      :details="t('settings.displayLocale.tooltip')"
    >
      <Select
        :model-value="preferenceState.displayLocale"
        data-test="display-locale"
        @update:model-value="emit('update', { displayLocale: $event as DisplayLocalePreference })"
      >
        <SelectTrigger size="default" class="w-[140px] shrink-0">
          <SelectValue>{{ DISPLAY_LOCALE_LABELS[preferenceState.displayLocale] }}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="opt in DISPLAY_LOCALE_OPTIONS" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </SelectItem>
        </SelectContent>
      </Select>
    </SettingsRow>
  </SettingsGroup>

  <SettingsGroup :title="t('settings.group.marketTranslation')">
    <MarketTranslationSettings
      :version="version"
      :display-locale="preferenceState.displayLocale"
      :market-translation="preferenceState.marketTranslation"
      :market-translation-bilingual="preferenceState.marketTranslationBilingual"
      :market-translation-result-bilingual="preferenceState.marketTranslationResultBilingual"
      :market-translation-pobbin="preferenceState.marketTranslationPobbin"
      :notice="notice"
      @update:market-translation="
        emit('update', buildMarketTranslationTogglePatch($event, preferenceState.displayLocale))
      "
      @update:market-translation-bilingual="emit('update', { marketTranslationBilingual: $event })"
      @update:market-translation-result-bilingual="
        emit('update', { marketTranslationResultBilingual: $event })
      "
      @update:market-translation-pobbin="emit('update', { marketTranslationPobbin: $event })"
      @reload="emit('reload')"
    />
  </SettingsGroup>

  <SettingsGroup :title="t('settings.group.gameData')">
    <DataUpdateSettings
      :enabled="preferenceState.enableDataUpdate"
      :hydrated="hydrated"
      :game-version="version"
      @reload="emit('reload')"
      @update:enabled="emit('update', { enableDataUpdate: $event })"
    />
  </SettingsGroup>
</template>
