<script setup lang="ts">
/** 「搜尋結果」：價格、詞綴標示、篩選、每筆結果的按鈕與符文試算 */
import { Switch } from '@/components/ui/switch';
import { t } from '@/utils/i18n';
import type { Preferences } from '@/utils/preferences-contract';
import type { PoeVersion } from '@/utils/trade-context';
import PriceConversionCurrencySettings from './PriceConversionCurrencySettings.vue';
import ResultModHighlightSettings from './ResultModHighlightSettings.vue';
import SettingsGroup from './SettingsGroup.vue';
import SettingsRow from './SettingsRow.vue';
import {
  RESULT_TOGGLE_GROUPS,
  filterGroupsForVersion,
  type SettingsToggleRow,
} from './settings-toggle-rows';

const { preferenceState, version } = defineProps<{
  preferenceState: Readonly<Preferences>;
  version: PoeVersion;
}>();
const emit = defineEmits<{ update: [patch: Partial<Preferences>] }>();

const groups = filterGroupsForVersion(RESULT_TOGGLE_GROUPS, version);

const setToggle = (key: SettingsToggleRow['key'], value: boolean | 'indeterminate') => {
  emit('update', { [key]: value === true } as Partial<Preferences>);
};
</script>

<template>
  <SettingsGroup v-for="group in groups" :key="group.id" :title="t(group.titleKey)">
    <template v-for="row in group.rows" :key="row.id">
      <SettingsRow
        :label="t(row.labelKey)"
        :details="row.detailsKey && t(row.detailsKey)"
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
      <PriceConversionCurrencySettings
        v-if="row.key === 'enablePriceComparison' && preferenceState.enablePriceComparison"
        :currency="preferenceState.priceConversionCurrency"
        :version="version"
        @update:currency="emit('update', { priceConversionCurrency: $event })"
      />
      <ResultModHighlightSettings
        v-if="row.key === 'enableResultModHighlight' && preferenceState.enableResultModHighlight"
        :highlight-style="preferenceState.resultModHighlightStyle"
        :highlight-color="preferenceState.resultModHighlightColor"
        @update:highlight-style="emit('update', { resultModHighlightStyle: $event })"
        @update:highlight-color="emit('update', { resultModHighlightColor: $event })"
      />
    </template>
  </SettingsGroup>
</template>
