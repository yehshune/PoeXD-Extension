<script setup lang="ts">
/** 首次使用卡片：只問會影響整個畫面的兩件事，按「完成」或關閉才結束。 */
import { computed, onMounted, onUnmounted, shallowRef } from 'vue';
import { ArrowRight, X } from '@lucide/vue';
import { RadioGroupItem } from 'reka-ui';
import { Button } from '@/components/ui/button';
import { RadioGroup } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { t, type I18nKey } from '@/utils/i18n';
import { detectBrowserLocale, resolvePreferredChineseLocale } from '@/utils/locale-resolution';
import { buildMarketTranslationTogglePatch } from '@/utils/market-translation';
import { shouldOfferMarketTranslation } from '@/utils/onboarding';
import type { DisplayLocalePreference, Preferences } from '@/utils/preferences-contract';
import { getPreferences, type PreferencesModule } from '@/utils/preferences';
import { resolveToggleHotkey } from '@/utils/toggle-hotkey';
import type { PoeVersion } from '@/utils/trade-context';
import { useMarketTranslationNotice } from '../composables/useMarketTranslationNotice';
import FontSizeScaleControl from '../settings/FontSizeScaleControl.vue';

const { version, marketAnswered } = defineProps<{
  version: PoeVersion;
  marketAnswered: boolean;
}>();

const emit = defineEmits<{ answerMarket: []; finish: [] }>();

/** 語言名稱用各自的寫法，看不懂目前介面語言的人也認得出來；其他詞綴語系到設定頁調整 */
const LOCALE_CHOICES: readonly { value: DisplayLocalePreference; label?: string }[] = [
  { value: 'auto' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en', label: 'English' },
];

const PINNING_CHOICES: readonly {
  value: 'pinned' | 'floating';
  label: I18nKey;
  description: I18nKey;
}[] = [
  {
    value: 'pinned',
    label: 'onboarding.welcome.pinning.pinned',
    description: 'onboarding.welcome.pinning.pinnedDescription',
  },
  {
    value: 'floating',
    label: 'onboarding.welcome.pinning.floating',
    description: 'onboarding.welcome.pinning.floatingDescription',
  },
];

const preferences = shallowRef<PreferencesModule | null>(null);
const snapshot = shallowRef<Readonly<Preferences> | null>(null);
const notice = useMarketTranslationNotice(snapshot);
const browserLocale = detectBrowserLocale();

const displayLocale = computed(() => snapshot.value?.displayLocale ?? 'auto');
const localeLabel = computed(
  () =>
    LOCALE_CHOICES.find(({ value }) => value === displayLocale.value)?.label ??
    t(`settings.displayLocale.option.${displayLocale.value}`),
);
const pinning = computed(() => (snapshot.value?.sidebarPinned === false ? 'floating' : 'pinned'));
const hotkey = computed(() => resolveToggleHotkey(snapshot.value));

const isTranslated = computed(() => snapshot.value?.marketTranslation === true);
const offersTranslation = computed(
  () =>
    snapshot.value !== null &&
    shouldOfferMarketTranslation({
      hostname: window.location.hostname,
      pathname: window.location.pathname,
      displayLocale: displayLocale.value,
      browserLocale,
    }),
);
const asksTranslation = computed(
  () => offersTranslation.value && !marketAnswered && !isTranslated.value,
);
const marketStatus = computed(() => {
  if (notice.value === 'applying') return t('onboarding.welcome.market.applying');
  if (notice.value === 'reload') return t('common.reloadToApply');
  return t(
    isTranslated.value ? 'onboarding.welcome.market.translated' : 'onboarding.welcome.market.kept',
  );
});
const exampleTranslated = computed(() =>
  t(
    'onboarding.welcome.market.exampleTranslated',
    undefined,
    displayLocale.value === 'zh-TW' || displayLocale.value === 'zh-CN'
      ? displayLocale.value
      : resolvePreferredChineseLocale(),
  ),
);

let stopPreferences: (() => void) | undefined;
let disposed = false;
onMounted(async () => {
  const outcome = await getPreferences(version);
  if (disposed) return;
  if (!outcome.ok) {
    console.error('[PoeXD Welcome] 無法讀取偏好設定:', outcome.error);
    return;
  }
  preferences.value = outcome.value;
  stopPreferences = outcome.value.subscribe((next) => {
    snapshot.value = next;
  });
});
onUnmounted(() => {
  disposed = true;
  stopPreferences?.();
});

const updatePreference = async (patch: Partial<Preferences>): Promise<boolean> => {
  const outcome = await preferences.value?.update(patch);
  if (outcome?.ok) return true;
  console.error('[PoeXD Welcome] 無法儲存設定:', outcome?.error);
  return false;
};

const setTranslation = async (enabled: boolean) => {
  const saved = await updatePreference(
    buildMarketTranslationTogglePatch(enabled, displayLocale.value, { browserLocale }),
  );
  if (saved) emit('answerMarket');
};
const reloadPage = () => window.location.reload();

const SECTION_CLASS =
  'flex flex-col gap-[var(--pxd-space-md)] border-t border-border p-[var(--pxd-space-lg)]';
const QUESTION_CLASS = 'm-0 text-[length:var(--pxd-font-body)] font-medium text-foreground';
const HINT_CLASS = 'm-0 text-[length:var(--pxd-font-caption)] leading-[1.45] text-muted-foreground';
</script>

<template>
  <section
    v-if="snapshot"
    data-onboarding-welcome
    :aria-label="t('onboarding.welcome.title')"
    class="flex flex-col rounded-md border border-border bg-card text-[length:var(--pxd-font-secondary)]"
  >
    <header
      class="flex items-start gap-[var(--pxd-space-xs)] py-[var(--pxd-space-sm)] pr-[var(--pxd-space-sm)] pl-[var(--pxd-space-lg)]"
    >
      <!-- 介面放大後一列放不下時換行，關閉鈕固定在右上角 -->
      <div class="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-[var(--pxd-space-xs)]">
        <span
          class="mr-auto flex min-h-[var(--control-height-sm)] items-center whitespace-nowrap text-foreground"
          aria-hidden="true"
          >{{ t('settings.displayLocale.label') }}</span
        >
        <Select
          :model-value="displayLocale"
          @update:model-value="
            (value) => void updatePreference({ displayLocale: value as DisplayLocalePreference })
          "
        >
          <SelectTrigger
            size="sm"
            class="w-auto gap-[var(--pxd-space-xs)] border-transparent bg-transparent text-muted-foreground shadow-none"
            :aria-label="t('settings.displayLocale.label')"
            data-welcome-locale
          >
            <SelectValue>{{ localeLabel }}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="choice in LOCALE_CHOICES" :key="choice.value" :value="choice.value">
              {{ choice.label ?? t('settings.displayLocale.option.auto') }}
            </SelectItem>
          </SelectContent>
        </Select>
        <FontSizeScaleControl
          :scale="snapshot.fontSizeScale"
          hide-reset
          @update:scale="(value) => void updatePreference({ fontSizeScale: value })"
        />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        :title="t('common.close')"
        :aria-label="t('common.close')"
        data-welcome-action="close"
        @click="emit('finish')"
      >
        <X />
      </Button>
    </header>

    <div v-if="asksTranslation" data-welcome-market="question" :class="SECTION_CLASS">
      <h3 :class="QUESTION_CLASS">{{ t('onboarding.welcome.market.question') }}</h3>
      <p :class="HINT_CLASS">{{ t('onboarding.welcome.market.description') }}</p>
      <p :class="[HINT_CLASS, 'flex flex-wrap items-center gap-[var(--pxd-space-sm)]']">
        <span>{{ t('onboarding.welcome.market.exampleOriginal') }}</span>
        <ArrowRight class="size-[var(--control-icon-sm)]" aria-hidden="true" />
        <span class="text-foreground">{{ exampleTranslated }}</span>
      </p>
      <div class="flex gap-[var(--pxd-space-sm)]">
        <Button
          type="button"
          size="sm"
          data-welcome-action="translate"
          @click="void setTranslation(true)"
        >
          {{ t('onboarding.welcome.market.translate') }}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-welcome-action="keep-english"
          @click="emit('answerMarket')"
        >
          {{ t('onboarding.welcome.market.keep') }}
        </Button>
      </div>
    </div>
    <!-- 改成非中文介面後頁面仍是漢化的樣子，重新整理的提示要留著 -->
    <div
      v-else-if="offersTranslation || notice !== 'none'"
      data-welcome-market="answered"
      :data-welcome-market-notice="notice"
      class="flex min-h-[var(--control-height-default)] items-center justify-between gap-[var(--pxd-space-sm)] border-t border-border px-[var(--pxd-space-lg)] py-[var(--pxd-space-sm)]"
    >
      <span role="status" class="text-muted-foreground">{{ marketStatus }}</span>
      <Button
        v-if="notice === 'reload'"
        type="button"
        variant="outline"
        size="sm"
        data-welcome-action="reload"
        @click="reloadPage"
      >
        {{ t('common.reload') }}
      </Button>
      <Button
        v-else-if="notice === 'none'"
        type="button"
        variant="ghost"
        size="sm"
        data-welcome-action="toggle-translation"
        @click="void setTranslation(!isTranslated)"
      >
        {{
          t(
            isTranslated
              ? 'onboarding.welcome.market.restore'
              : 'onboarding.welcome.market.translate',
          )
        }}
      </Button>
    </div>

    <div :class="SECTION_CLASS">
      <h3 id="pxd-welcome-pinning" :class="QUESTION_CLASS">
        {{ t('onboarding.welcome.pinning.question') }}
      </h3>
      <RadioGroup
        :model-value="pinning"
        aria-labelledby="pxd-welcome-pinning"
        class="grid-cols-2 gap-[var(--pxd-space-sm)]"
        @update:model-value="
          (value) => void updatePreference({ sidebarPinned: value === 'pinned' })
        "
      >
        <RadioGroupItem
          v-for="choice in PINNING_CHOICES"
          :key="choice.value"
          :value="choice.value"
          :data-welcome-pinning="choice.value"
          class="flex cursor-pointer flex-col items-start gap-[2px] rounded-sm border p-[var(--pxd-space-md)] text-left font-[inherit] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          :class="
            pinning === choice.value
              ? 'border-primary bg-accent text-primary'
              : 'border-border bg-background text-muted-foreground hover:border-foreground/50'
          "
        >
          <svg
            viewBox="0 0 96 44"
            class="mb-[var(--pxd-space-sm)] h-[44px] w-full"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
          >
            <template v-if="choice.value === 'pinned'">
              <rect x="1" y="1" width="30" height="42" fill="currentColor" fill-opacity="0.35" />
              <rect x="35" y="1" width="60" height="42" />
              <path d="M42 11h46M42 21h46M42 31h28" />
            </template>
            <template v-else>
              <rect x="1" y="1" width="94" height="42" />
              <path d="M38 11h50M38 21h50M38 31h30" />
              <rect
                x="1"
                y="1"
                width="30"
                height="42"
                fill="currentColor"
                fill-opacity="0.35"
                stroke-dasharray="3 2"
              />
            </template>
          </svg>
          <span class="font-medium text-foreground">{{ t(choice.label) }}</span>
          <span class="text-[length:var(--pxd-font-caption)] text-muted-foreground">
            {{ t(choice.description) }}
          </span>
        </RadioGroupItem>
      </RadioGroup>
    </div>

    <footer
      class="flex items-center justify-between gap-[var(--pxd-space-md)] border-t border-border px-[var(--pxd-space-lg)] py-[var(--pxd-space-md)]"
    >
      <p :class="HINT_CLASS" data-welcome-hint>
        {{
          hotkey
            ? t('onboarding.welcome.hint', { key: hotkey })
            : t('onboarding.welcome.hintWithoutHotkey')
        }}
      </p>
      <Button
        type="button"
        size="sm"
        class="shrink-0"
        :variant="asksTranslation ? 'outline' : 'default'"
        data-welcome-action="done"
        @click="emit('finish')"
      >
        {{ t('onboarding.welcome.done') }}
      </Button>
    </footer>
  </section>
</template>
