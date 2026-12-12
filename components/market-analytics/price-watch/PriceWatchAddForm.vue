<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/utils/i18n';
import type { PriceWatchTarget } from '@/utils/market-analytics/price-watch';
import { sourceLabel } from '../format';

/** 貼上官方市集搜尋網址建立追蹤；網址即時解析，看得到要凍結的是哪個伺服器與聯盟 */
const { parseUrl } = defineProps<{
  parseUrl: (url: string) => PriceWatchTarget | undefined;
}>();
const emit = defineEmits<{
  submit: [target: PriceWatchTarget, label: string];
  cancel: [];
}>();

const url = shallowRef('');
const label = shallowRef('');
const target = computed(() => (url.value.trim() ? parseUrl(url.value) : undefined));
const invalid = computed(() => url.value.trim() !== '' && !target.value);

const onSubmit = () => {
  if (target.value) emit('submit', target.value, label.value);
};
</script>

<template>
  <form
    class="flex flex-col gap-[var(--pxd-space-sm)] border-b border-border bg-muted/30 px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    data-ma-pw-add-form
    @submit.prevent="onSubmit"
  >
    <label class="flex flex-col gap-[var(--pxd-space-xs)]">
      <span class="font-medium">{{ t('marketAnalytics.priceWatch.add.url') }}</span>
      <Input
        v-model="url"
        size="sm"
        placeholder="https://www.pathofexile.com/trade/search/…"
        data-ma-pw-add-url
      />
    </label>
    <p
      v-if="invalid"
      class="m-0 text-[length:var(--pxd-font-caption)] text-destructive"
      data-ma-pw-add-invalid
    >
      {{ t('marketAnalytics.priceWatch.invalidUrl') }}
    </p>
    <p
      v-else-if="target"
      class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground"
      data-ma-pw-add-target
    >
      {{
        t('marketAnalytics.priceWatch.meta', { source: sourceLabel(target), league: target.league })
      }}
    </p>
    <label class="flex flex-col gap-[var(--pxd-space-xs)]">
      <span class="font-medium">{{ t('marketAnalytics.priceWatch.add.label') }}</span>
      <Input
        v-model="label"
        size="sm"
        maxlength="120"
        :placeholder="t('marketAnalytics.priceWatch.add.labelPlaceholder')"
        data-ma-pw-add-label
      />
    </label>
    <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
      {{ t('marketAnalytics.priceWatch.add.hint') }}
    </p>
    <div class="flex gap-[var(--pxd-space-sm)]">
      <Button type="submit" size="sm" :disabled="!target" data-ma-pw-add-submit>
        {{ t('marketAnalytics.priceWatch.add.submit') }}
      </Button>
      <Button type="button" variant="outline" size="sm" @click="emit('cancel')">
        {{ t('marketAnalytics.priceWatch.add.cancel') }}
      </Button>
    </div>
  </form>
</template>
